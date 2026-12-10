"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError, isActionError } from "@/lib/action-error";
import { assertId } from "@/lib/authz";
import { isSystemAdmin } from "@/lib/permissions";
import { rollbackBatch } from "@/lib/import/engine";
import { PrismaImportStore } from "@/lib/import/prisma-store";
import { CustomerImportError, confirmReference, previewReference, type PreviewResult } from "@/lib/import/customer-import";
import { PrismaCustomerImportStore } from "@/lib/import/customer-import-db";
import { CUSTOMER_IMPORT_MAX_BYTES } from "@/lib/import/customer-import-model";
import { CUSTOMER_IMPORT_KIND, customerImportHref, type CustomerBatchView, type Issue } from "@/lib/import/customer-import-view";
import { loadCustomerBatches } from "@/lib/import/customer-import-queries";

// Cài đặt CRM → Nhập khách (OGS-92 DATA-04): nhập khách từ SALES Sheet tab "Customer & Deal Reference", chế độ chỉ khách.
// Quyền: CHỈ Admin (isSystemAdmin) — kiểm ĐẦU TIÊN ở MỌI action (xem trước, nhập, hoàn tác, danh sách lô), trước khi đọc file / DB.
// Người không phải Admin gọi thẳng → ActionError, không ghi gì. Route tải báo cáo tự kiểm riêng (api/spaces/[spaceId]/customer-import).
// Bấm Nhập: máy chủ đọc lại file, kiểm lại toàn bộ, so với kết quả xem trước, ghi trong 1 transaction.
// Hoàn tác: luật OGS-70 (engine.ts rollbackBatch): hồ sơ đã bị sửa / có dữ liệu khác trỏ tới → dừng, liệt kê, không xoá gì.

const NOT_ADMIN = "Chỉ Admin được dùng mục Nhập khách";

async function requireAdminCrmSpace(spaceId: unknown) {
  const session = await requireAuth();
  if (!isSystemAdmin(session)) throw new ActionError(NOT_ADMIN);
  const id = assertId(spaceId, "Space");
  const space = await db.space.findUnique({ where: { id }, select: { id: true, type: true } });
  if (!space || space.type !== "CRM") throw new ActionError("Chỉ space CRM mới có mục Nhập khách");
  return { session, spaceId: space.id };
}

type Upload = { ok: true; fileName: string; buf: Uint8Array } | { ok: false; error: Issue };

async function readUpload(formData: FormData): Promise<Upload> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: { key: "step1.needFile" } };
  // Giới hạn 2 MB kiểm ở máy chủ trước khi đọc nội dung (parseReferenceFile kiểm lại theo số byte thật).
  if (file.size > CUSTOMER_IMPORT_MAX_BYTES) return { ok: false, error: { key: "file.tooBig", vars: { max: 2 } } };
  return { ok: true, fileName: file.name.slice(0, 255), buf: new Uint8Array(await file.arrayBuffer()) };
}

/** Bước xem trước — chỉ đọc, không ghi gì vào DB. Lỗi file (quá 2 MB / 500 dòng, thiếu tab / cột…) → { ok: false, error }. */
export async function previewCustomerImport(spaceId: string, formData: FormData): Promise<PreviewResult> {
  const ctx = await requireAdminCrmSpace(spaceId);
  const up = await readUpload(formData);
  if (!up.ok) return up;
  return previewReference(new PrismaCustomerImportStore(db), { spaceId: ctx.spaceId, fileName: up.fileName, buf: up.buf });
}

export type ConfirmResult = { ok: true; code: string; created: number } | { ok: false; error: Issue };

/** Bước bấm Nhập — formData: file + fileHash + planHash (của lúc xem trước). Kết quả khác → không ghi gì, báo xem trước lại. */
export async function confirmCustomerImport(spaceId: string, formData: FormData): Promise<ConfirmResult> {
  const ctx = await requireAdminCrmSpace(spaceId);
  const up = await readUpload(formData);
  if (!up.ok) return up;
  const fileHash = formData.get("fileHash");
  const planHash = formData.get("planHash");
  if (typeof fileHash !== "string" || typeof planHash !== "string") return { ok: false, error: { key: "step2.changed" } };
  const user = await db.user.findUnique({ where: { id: ctx.session.user.id }, select: { name: true, username: true } });
  try {
    const r = await confirmReference(new PrismaCustomerImportStore(db), {
      spaceId: ctx.spaceId,
      fileName: up.fileName,
      buf: up.buf,
      expectedFileHash: fileHash,
      expectedPlanHash: planHash,
      confirmedById: ctx.session.user.id,
      confirmedByName: user?.name || user?.username || ctx.session.user.id,
      now: new Date(),
    });
    revalidatePath(customerImportHref(ctx.spaceId));
    revalidatePath(`/spaces/${ctx.spaceId}/customers`);
    return { ok: true, ...r };
  } catch (err) {
    if (err instanceof CustomerImportError) return { ok: false, error: err.issue };
    throw err;
  }
}

export interface UndoBlocker {
  code: string;
  entityType: string;
  kind: "edited" | "referenced";
  detail: string;
}

export type UndoResult =
  | { ok: true; code: string; deleted: number }
  | { ok: false; error: Issue; blockers: UndoBlocker[] };

/** Hoàn tác cả lô (luật OGS-70) — ghi người / lúc hoàn tác. Có hồ sơ vướng → dừng, trả danh sách, không xoá gì. */
export async function undoCustomerImport(spaceId: string, code: string): Promise<UndoResult> {
  const ctx = await requireAdminCrmSpace(spaceId);
  if (typeof code !== "string" || code.length > 30) return { ok: false, error: { key: "history.notFound", vars: { code: String(code).slice(0, 30) } }, blockers: [] };
  const batch = await db.importBatch.findFirst({ where: { code, kind: CUSTOMER_IMPORT_KIND, spaceId: ctx.spaceId }, select: { status: true } });
  if (!batch) return { ok: false, error: { key: "history.notFound", vars: { code } }, blockers: [] };
  if (batch.status === "ROLLED_BACK") return { ok: false, error: { key: "history.alreadyUndone", vars: { code } }, blockers: [] };
  let r;
  try {
    r = await rollbackBatch(new PrismaImportStore(db), code, new Date(), ctx.session.user.id);
  } catch (err) {
    // 2 người bấm cùng lúc: lệnh sau chờ khoá rồi thấy lô đã hoàn tác.
    if (!isActionError(err) && err instanceof Error && err.message === "Lô đã hoàn tác") {
      return { ok: false, error: { key: "history.alreadyUndone", vars: { code } }, blockers: [] };
    }
    throw err;
  }
  if (!r.ok) {
    const blockers = r.blockers.map((b): UndoBlocker => {
      const edited = /bị sửa/.test(b.reason);
      return { code: b.sourceKey, entityType: b.entityType, kind: edited ? "edited" : "referenced", detail: edited ? "" : b.reason.replace(/^.*trỏ tới:\s*/, "") };
    });
    return { ok: false, error: { key: blockers.length ? "history.undoBlocked" : "common.error", vars: { code, count: new Set(blockers.map((b) => b.code)).size } }, blockers };
  }
  revalidatePath(customerImportHref(ctx.spaceId));
  revalidatePath(`/spaces/${ctx.spaceId}/customers`);
  return { ok: true, code, deleted: r.deleted.CUSTOMER ?? 0 };
}

/** Lịch sử lô Nhập khách của space (mới nhất trước). */
export async function listCustomerImportBatches(spaceId: string): Promise<CustomerBatchView[]> {
  const ctx = await requireAdminCrmSpace(spaceId);
  return loadCustomerBatches(ctx.spaceId);
}
