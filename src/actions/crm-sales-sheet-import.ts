"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertId } from "@/lib/authz";
import { isSystemAdmin } from "@/lib/permissions";
import { confirmReference, parseReferenceFile, previewReference, type ReferencePreview } from "@/lib/import/sales-reference";
import { PrismaReferenceStore } from "@/lib/import/sales-reference-db";
import { REFERENCE_BATCH_KIND, type ReferenceBatchSummary, type ReferenceBatchView, type ReferenceTotals } from "@/lib/import/sales-reference-view";

// Nhập khách CRM từ SALES Sheet (OGS-91 DATA-03) — tab "Customer & Deal Reference", Customer_ID thành Mã KH chính thức.
// Quyền: CHỈ Admin hệ thống (isSystemAdmin), kiểm ở MỌI action (xem trước, xác nhận, xem / tải đối soát). Space phải là space CRM.
// Xác nhận: máy chủ đọc lại file và tính lại toàn bộ (không tin bảng xem trước của trình duyệt), ghi trong 1 transaction.
// Chạy trên dữ liệu thật (spec G1). Lệnh import:legacy của OGS-70 vẫn giữ luật chặn DB thật — không liên quan luồng này.

const MAX_FILE_BYTES = 4 * 1024 * 1024;
const NOT_ADMIN = "Chỉ Admin hệ thống được nhập khách từ SALES Sheet";

async function requireAdminCrmSpace(spaceId: unknown) {
  const session = await requireAuth();
  if (!isSystemAdmin(session)) throw new ActionError(NOT_ADMIN);
  const id = assertId(spaceId, "Space");
  const space = await db.space.findUnique({ where: { id }, select: { id: true, type: true } });
  if (!space || space.type !== "CRM") throw new ActionError("Chỉ nhập được vào space CRM");
  return { session, spaceId: space.id };
}

async function readUpload(formData: FormData): Promise<{ fileName: string; buf: Buffer }> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) throw new ActionError("Chưa chọn file");
  if (file.size > MAX_FILE_BYTES) throw new ActionError("File quá lớn (tối đa 4 MB)");
  return { fileName: file.name, buf: Buffer.from(await file.arrayBuffer()) };
}

/** Bước xem trước — chỉ đọc, không ghi gì vào DB. */
export async function previewSalesSheetImport(spaceId: string, formData: FormData): Promise<ReferencePreview> {
  const ctx = await requireAdminCrmSpace(spaceId);
  const { fileName, buf } = await readUpload(formData);
  const rows = parseReferenceFile(fileName, buf);
  return previewReference(new PrismaReferenceStore(db), { spaceId: ctx.spaceId, fileName, rows });
}

/** Bước xác nhận — đọc lại file, tính lại, ghi khách "Tạo mới" trong 1 transaction. Trả bảng đối soát của lô. */
export async function confirmSalesSheetImport(spaceId: string, formData: FormData): Promise<ReferenceBatchView> {
  const ctx = await requireAdminCrmSpace(spaceId);
  const { fileName, buf } = await readUpload(formData);
  const rows = parseReferenceFile(fileName, buf);
  const user = await db.user.findUnique({ where: { id: ctx.session.user.id }, select: { name: true, username: true } });
  const batch = await confirmReference(new PrismaReferenceStore(db), {
    spaceId: ctx.spaceId,
    fileName,
    rows,
    createdBy: user?.name || user?.username || ctx.session.user.id,
    createdById: ctx.session.user.id,
    now: new Date(),
  });
  revalidatePath(`/spaces/${ctx.spaceId}`);
  return batch;
}

export interface ReferenceBatchListItem {
  code: string;
  createdBy: string;
  finishedAt: string | null;
  fileName: string;
  totals: ReferenceTotals;
}

const batchWhere = (spaceId: string) => ({
  AND: [
    { summary: { path: ["kind"], equals: REFERENCE_BATCH_KIND } },
    { summary: { path: ["spaceId"], equals: spaceId } },
  ],
});

/** Các lô đã nhập từ SALES Sheet vào space (mới nhất trước). */
export async function listSalesSheetBatches(spaceId: string): Promise<ReferenceBatchListItem[]> {
  const ctx = await requireAdminCrmSpace(spaceId);
  const rows = await db.importBatch.findMany({
    where: batchWhere(ctx.spaceId),
    select: { code: true, createdBy: true, finishedAt: true, summary: true },
    orderBy: { startedAt: "desc" },
    take: 50,
  });
  return rows.map((b) => {
    const s = b.summary as unknown as ReferenceBatchSummary;
    return { code: b.code, createdBy: b.createdBy, finishedAt: b.finishedAt?.toISOString() ?? null, fileName: s.fileName, totals: s.totals };
  });
}

/** Bảng đối soát của 1 lô (xem lại / tải Excel). Không có → null. */
export async function getSalesSheetBatch(spaceId: string, code: string): Promise<ReferenceBatchView | null> {
  const ctx = await requireAdminCrmSpace(spaceId);
  if (typeof code !== "string" || code.length > 30) return null;
  const b = await db.importBatch.findFirst({
    where: { code, ...batchWhere(ctx.spaceId) },
    select: { code: true, createdBy: true, startedAt: true, finishedAt: true, summary: true },
  });
  if (!b) return null;
  const s = b.summary as unknown as ReferenceBatchSummary;
  return { ...s, code: b.code, createdBy: b.createdBy, startedAt: b.startedAt.toISOString(), finishedAt: b.finishedAt?.toISOString() ?? null };
}
