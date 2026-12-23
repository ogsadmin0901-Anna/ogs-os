"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireDataHubCeo, requireDataHubView } from "@/lib/data-hub/data-hub-access";
import { CUSTOMER_IMPORT_MAX_BYTES } from "@/lib/import/customer-import-model";
import { sha256 } from "@/lib/import/customer-import";
import {
  cancelBatch,
  confirmBatch,
  createPendingBatch,
  FirstImportError,
  isDoneUniqueViolation,
  undoBatch,
} from "@/lib/import/first-import-db";
import type { FirstImportIssue, FirstImportTotals, UndoBlockerView } from "@/lib/import/first-import-view";

// Hệ thống → Nhập dữ liệu lần đầu (OGS-206), loại Khách hàng. Quyền kiểm ĐẦU TIÊN ở mọi action, trước khi đọc file / DB:
//  - Tải file + xem trước, huỷ lô Chờ: người có datahub.view (requireDataHubView — bot / MCP bị chặn hẳn).
//  - Xác nhận nhập, hoàn tác lô: CHỈ CEO (datahub.ceo.manage — requireDataHubCeo; người khác gọi thẳng → lỗi "Chỉ CEO…", không ghi gì).
// Lỗi nghiệp vụ trả về mã câu (messages components.dataHub.import.error.*) để màn hình hiện theo ngôn ngữ người dùng.

const PAGE = "/data-hub";

export type FirstImportResult<T> = ({ ok: true } & T) | { ok: false; error: FirstImportIssue };

async function userName(id: string): Promise<string> {
  const u = await db.user.findUnique({ where: { id }, select: { name: true, username: true } });
  return u?.name || u?.username || id;
}

function asIssue(err: unknown): FirstImportIssue {
  if (err instanceof FirstImportError) return err.issue;
  if (isDoneUniqueViolation(err)) return { key: "alreadyImportedShort" };
  throw err;
}

/** Tải file Khách hàng → đọc, xem trước, tạo lô Chờ xác nhận. formData: file (.xlsx / .csv, ≤ 2 MB). */
export async function uploadFirstImport(formData: FormData): Promise<FirstImportResult<{ code: string; totals: FirstImportTotals }>> {
  const { session } = await requireDataHubView();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: { key: "needFile" } };
  if (file.size > CUSTOMER_IMPORT_MAX_BYTES) return { ok: false, error: { key: "fileTooBig", vars: { max: 2 } } };
  const buf = new Uint8Array(await file.arrayBuffer());
  try {
    const r = await createPendingBatch({
      fileName: file.name.slice(0, 255),
      buf,
      fileHash: sha256(buf),
      userId: session.user.id,
      userName: await userName(session.user.id),
      now: new Date(),
    });
    revalidatePath(PAGE);
    return { ok: true, ...r };
  } catch (err) {
    return { ok: false, error: asIssue(err) };
  }
}

/** CEO xác nhận lô Chờ → nhập dòng hợp lệ (1 transaction). */
export async function confirmFirstImport(code: string): Promise<FirstImportResult<{ created: number; skipped: number }>> {
  const { session } = await requireDataHubCeo();
  if (typeof code !== "string" || code.length > 30) return { ok: false, error: { key: "notFound", vars: { code: String(code).slice(0, 30) } } };
  try {
    const r = await confirmBatch(code, { id: session.user.id, now: new Date() });
    revalidatePath(PAGE);
    return { ok: true, ...r };
  } catch (err) {
    return { ok: false, error: asIssue(err) };
  }
}

/** Huỷ lô Chờ xác nhận. */
export async function cancelFirstImport(code: string): Promise<FirstImportResult<object>> {
  const { session } = await requireDataHubView();
  if (typeof code !== "string" || code.length > 30) return { ok: false, error: { key: "notFound", vars: { code: String(code).slice(0, 30) } } };
  try {
    await cancelBatch(code, { id: session.user.id, now: new Date() });
    revalidatePath(PAGE);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: asIssue(err) };
  }
}

export type UndoFirstImportResult = { ok: true; deleted: number } | { ok: false; error: FirstImportIssue; blockers: UndoBlockerView[] };

/** CEO hoàn tác lô Đã nhập — xoá khách do lô tạo. Khách đã có dữ liệu gắn / đã bị sửa → chặn, liệt kê. */
export async function undoFirstImport(code: string): Promise<UndoFirstImportResult> {
  const { session } = await requireDataHubCeo();
  if (typeof code !== "string" || code.length > 30) return { ok: false, error: { key: "notFound", vars: { code: String(code).slice(0, 30) } }, blockers: [] };
  const r = await undoBatch(code, { id: session.user.id, now: new Date() });
  if (!r.ok) return { ok: false, error: r.issue, blockers: r.blockers };
  revalidatePath(PAGE);
  return r;
}
