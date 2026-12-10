// Luồng nhập khách CRM từ SALES Sheet (OGS-91 DATA-03): xem trước (chỉ đọc) → xác nhận (1 transaction). Không đụng DB trực tiếp —
// mọi thao tác qua ReferenceStore: sales-reference-db.ts (Prisma, DB thật) · bộ nhớ trong test (sales-reference.test.ts).
// Bước xác nhận KHÔNG dùng kết quả xem trước từ trình duyệt: đọc lại file, đọc lại OS trong transaction (có khoá), phân loại lại.

import { ActionError } from "@/lib/action-error";
import { readXlsx } from "@/lib/import/table-reader";
import {
  entryView,
  maxCustomerNumber,
  missingAutoSources,
  planReference,
  readReferenceSheet,
  type NewCustomerData,
  type ReferenceContext,
  type ReferencePlan,
  type ReferenceRow,
} from "@/lib/import/sales-reference-model";
import {
  REFERENCE_BATCH_KIND,
  REFERENCE_SHEET_NAME,
  totalsOf,
  type ReferenceBatchSummary,
  type ReferenceBatchView,
  type ReferenceEntry,
  type ReferenceTotals,
} from "@/lib/import/sales-reference-view";

/** ImportRecord.source của luồng này (cùng nguồn SALES với OGS-70, khác sheet). */
export const REFERENCE_RECORD_SOURCE = "SALES";

/** ImportRecord.sheet: tab nguồn + space (mỗi space CRM 1 bộ liên kết — index duy nhất (source, sheet, sourceKey, entityType)). */
export const referenceRecordSheet = (spaceId: string) => `${REFERENCE_SHEET_NAME} · ${spaceId}`;

export interface ReferenceTx {
  /** Khoá (tên khách + luồng nhập của space) tới hết transaction rồi đọc OS. */
  lockAndReadContext(spaceId: string): Promise<ReferenceContext>;
  /** Thêm nguồn lead còn thiếu (theo tên) vào danh mục của space; trả tên đã thêm. */
  addLeadSources(spaceId: string, names: readonly string[]): Promise<string[]>;
  createBatch(input: { createdBy: string; now: Date }): Promise<{ id: string; code: string }>;
  /** Liên kết cũ (chưa hết hiệu lực) của các mã này mà khách đã bị xoá → đánh dấu hết hiệu lực, để nhập lại được. */
  retireDeadRecords(spaceId: string, codes: readonly string[], now: Date): Promise<void>;
  createCustomer(input: { spaceId: string; createdById: string } & NewCustomerData): Promise<string>;
  createPrimaryContact(customerId: string, fullName: string): Promise<void>;
  addRecords(batchId: string, spaceId: string, records: readonly { code: string; customerId: string }[]): Promise<void>;
  /** Chụp dấu nội dung (md5) các khách lô vừa tạo — như OGS-70. */
  sealRecords(batchId: string): Promise<void>;
  /** Bộ đếm CUS = max(hiện tại, value) — không bao giờ hạ. */
  raiseCustomerCounter(spaceId: string, value: number): Promise<void>;
  finishBatch(batchId: string, summary: ReferenceBatchSummary, now: Date): Promise<void>;
}

export interface ReferenceStore {
  /** Đọc OS, KHÔNG ghi gì (bước xem trước). */
  readContext(spaceId: string): Promise<ReferenceContext>;
  transaction<T>(fn: (tx: ReferenceTx) => Promise<T>): Promise<T>;
}

/** File tải lên → dòng của tab "Customer & Deal Reference". Lỗi file → ActionError (câu báo rõ lý do). */
export function parseReferenceFile(fileName: string, buf: Buffer): ReferenceRow[] {
  if (!/\.xlsx$/i.test(fileName)) throw new ActionError("Cần file Excel .xlsx (tải SALES Sheet về dạng Microsoft Excel)");
  let sheets;
  try {
    sheets = readXlsx(buf);
  } catch {
    throw new ActionError("Không đọc được file — file hỏng hoặc không phải Excel .xlsx");
  }
  const read = readReferenceSheet(sheets);
  if (read.error !== null) throw new ActionError(read.error);
  return read.rows;
}

export interface ReferencePreview {
  fileName: string;
  totals: ReferenceTotals;
  entries: ReferenceEntry[];
  /** Nguồn lead sẽ thêm vào danh mục lúc xác nhận. */
  sourcesToAdd: string[];
}

const previewOf = (fileName: string, plan: ReferencePlan): ReferencePreview => ({
  fileName,
  totals: plan.totals,
  entries: plan.entries.map(entryView),
  sourcesToAdd: plan.sourcesToAdd,
});

/** Bước xem trước: chỉ đọc. */
export async function previewReference(store: ReferenceStore, input: { spaceId: string; fileName: string; rows: readonly ReferenceRow[] }): Promise<ReferencePreview> {
  const ctx = await store.readContext(input.spaceId);
  return previewOf(input.fileName, planReference(input.rows, ctx));
}

export const NOTHING_TO_IMPORT = "Không có khách nào “Tạo mới” để nhập — không ghi gì. Hãy xem trước lại.";

/**
 * Bước xác nhận — 1 transaction: thêm nguồn mặc định còn thiếu → phân loại lại → tạo lô → tạo khách "Tạo mới" (mã = Customer_ID)
 * + đầu mối chính → liên kết dòng nguồn ↔ khách → bộ đếm CUS = max(mã đã nhập, hiện tại) → chốt lô. Lỗi giữa chừng → không còn gì.
 */
export async function confirmReference(
  store: ReferenceStore,
  input: { spaceId: string; fileName: string; rows: readonly ReferenceRow[]; createdBy: string; createdById: string; now: Date },
): Promise<ReferenceBatchView> {
  const { spaceId, now } = input;
  return store.transaction(async (tx) => {
    let ctx = await tx.lockAndReadContext(spaceId);
    let plan = planReference(input.rows, ctx);
    if (!plan.entries.some((e) => e.status === "NEW")) throw new ActionError(NOTHING_TO_IMPORT);

    // "Giới thiệu", "Chủ động tiếp cận": thêm vào Nguồn lead nếu chưa có, rồi phân loại lại để khách nhận đúng nguồn.
    const missing = missingAutoSources(ctx.leadSources);
    const added = missing.length ? await tx.addLeadSources(spaceId, missing) : [];
    if (added.length) {
      ctx = await tx.lockAndReadContext(spaceId);
      plan = planReference(input.rows, ctx);
    }

    const batch = await tx.createBatch({ createdBy: input.createdBy, now });
    const created = plan.entries.filter((e) => e.status === "NEW" && e.data);
    await tx.retireDeadRecords(spaceId, created.map((e) => e.data!.code), now);
    const records: { code: string; customerId: string }[] = [];
    for (const e of created) {
      const d = e.data!;
      const customerId = await tx.createCustomer({ spaceId, createdById: input.createdById, ...d });
      if (d.contactName) await tx.createPrimaryContact(customerId, d.contactName);
      records.push({ code: d.code, customerId });
    }
    await tx.addRecords(batch.id, spaceId, records);
    await tx.sealRecords(batch.id);
    const max = maxCustomerNumber(records.map((r) => r.code));
    if (max > 0) await tx.raiseCustomerCounter(spaceId, max);

    const entries = plan.entries.map((e) => entryView(e.status === "NEW" ? { ...e, status: "IMPORTED" } : e));
    const summary: ReferenceBatchSummary = {
      kind: REFERENCE_BATCH_KIND,
      spaceId,
      fileName: input.fileName.slice(0, 200),
      createdById: input.createdById,
      totals: totalsOf(input.rows.length, entries),
      entries,
      addedLeadSources: added,
    };
    await tx.finishBatch(batch.id, summary, now);
    return { ...summary, code: batch.code, createdBy: input.createdBy, startedAt: now.toISOString(), finishedAt: now.toISOString() };
  });
}
