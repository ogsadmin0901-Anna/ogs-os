// Luồng màn Nhập khách (OGS-92, dựa trên OGS-91): xem trước (chỉ đọc) → bấm Nhập (1 transaction). Không đụng DB trực tiếp —
// mọi thao tác qua ReferenceStore: customer-import-db.ts (Prisma) · bộ nhớ trong test (customer-import.test.ts).
// Liên kết dòng nguồn ↔ khách dùng chung khoá với luồng OGS-91 (sales-reference.ts) → khách nhập ở màn nào thì màn kia cũng thấy "đã có".
// Bấm Nhập KHÔNG tin kết quả xem trước của trình duyệt: máy chủ đọc lại file, so mã băm file, đọc lại OS trong transaction (có khoá),
// phân loại lại rồi so với mã kết quả lúc xem trước — khác → không ghi gì, báo "Kết quả đã thay đổi, hãy xem trước lại".
// Hoàn tác: luật OGS-70 (engine.ts rollbackBatch) — xem src/actions/crm-customer-import.ts.

import { createHash } from "node:crypto";
import {
  entryView,
  maxCustomerNumber,
  parseReferenceFile,
  planReference,
  planSignature,
  type NewCustomerData,
  type ReferenceContext,
} from "@/lib/import/customer-import-model";
import { REFERENCE_RECORD_SOURCE, referenceRecordSheet } from "@/lib/import/sales-reference";
import {
  CUSTOMER_IMPORT_KIND,
  totalsOf,
  type CustomerImportSummary,
  type Issue,
  type ReferenceEntry,
  type ReferenceTotals,
} from "@/lib/import/customer-import-view";
import type { EntityType } from "@/lib/import/types";

export { REFERENCE_RECORD_SOURCE, referenceRecordSheet };

/** Lỗi nghiệp vụ có mã câu (dịch ở màn hình). Ném trong transaction → huỷ hết. */
export class CustomerImportError extends Error {
  constructor(public issue: Issue) {
    super(issue.key);
    this.name = "CustomerImportError";
  }
}

export interface NewBatchInput {
  spaceId: string;
  fileName: string;
  fileHash: string;
  confirmedById: string;
  confirmedByName: string;
  now: Date;
}

export interface ReferenceTx {
  /** Khoá (tên khách + luồng nhập của space) tới hết transaction rồi đọc OS. */
  lockAndReadContext(spaceId: string): Promise<ReferenceContext>;
  createBatch(input: NewBatchInput): Promise<{ id: string; code: string }>;
  /** Liên kết cũ chưa hết hiệu lực của các mã này (khách đã bị xoá tay) → đánh dấu hết hiệu lực, để nhập lại được. */
  retireDeadRecords(spaceId: string, codes: readonly string[], now: Date): Promise<void>;
  createCustomer(input: { spaceId: string; createdById: string } & NewCustomerData): Promise<string>;
  /** Đầu mối chính (chỉ tên) — trả id. */
  createPrimaryContact(customerId: string, fullName: string): Promise<string>;
  addRecords(batchId: string, spaceId: string, records: readonly { code: string; entityType: EntityType; entityId: string }[]): Promise<void>;
  /** Chụp dấu nội dung (md5) các bản ghi lô vừa tạo — hoàn tác so lại (luật OGS-70). */
  sealRecords(batchId: string): Promise<void>;
  /** Bộ đếm CUS = max(hiện tại, value) — không bao giờ hạ. */
  raiseCustomerCounter(spaceId: string, value: number): Promise<void>;
  finishBatch(batchId: string, summary: CustomerImportSummary, now: Date): Promise<void>;
}

export interface ReferenceStore {
  /** Đọc OS, KHÔNG ghi gì (bước xem trước). */
  readContext(spaceId: string): Promise<ReferenceContext>;
  transaction<T>(fn: (tx: ReferenceTx) => Promise<T>): Promise<T>;
}

export const sha256 = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex");

export interface ReferencePreview {
  fileName: string;
  /** Mã băm file — gửi lại khi bấm Nhập. */
  fileHash: string;
  /** Mã băm kết quả xem trước — gửi lại khi bấm Nhập để máy chủ so. */
  planHash: string;
  totals: ReferenceTotals;
  entries: ReferenceEntry[];
}

export type PreviewResult = { ok: true; preview: ReferencePreview } | { ok: false; error: Issue };

/** Bước xem trước: đọc file + đọc OS. KHÔNG ghi gì. */
export async function previewReference(store: ReferenceStore, input: { spaceId: string; fileName: string; buf: Uint8Array }): Promise<PreviewResult> {
  const read = parseReferenceFile(input.fileName, input.buf);
  if (read.error) return { ok: false, error: read.error };
  const plan = planReference(read.rows, await store.readContext(input.spaceId));
  return {
    ok: true,
    preview: {
      fileName: input.fileName,
      fileHash: sha256(input.buf),
      planHash: sha256(planSignature(plan)),
      totals: plan.totals,
      entries: plan.entries.map(entryView),
    },
  };
}

export interface ConfirmInput {
  spaceId: string;
  fileName: string;
  buf: Uint8Array;
  /** Mã băm file + kết quả lúc xem trước (trình duyệt gửi lại). */
  expectedFileHash: string;
  expectedPlanHash: string;
  confirmedById: string;
  confirmedByName: string;
  now: Date;
}

export interface ConfirmOutcome {
  code: string;
  created: number;
}

export const CHANGED: Issue = { key: "step2.changed" };

/**
 * Bước bấm Nhập — 1 transaction: đọc lại file → so mã băm → khoá + đọc lại OS → phân loại lại → so kết quả xem trước → tạo lô →
 * tạo khách "Tạo" (mã = Customer_ID) + đầu mối chính → liên kết dòng nguồn ↔ bản ghi → bộ đếm CUS → chốt lô.
 * Lỗi bất kỳ chỗ nào → transaction huỷ: không khách, không lô, bộ đếm không đổi.
 */
export async function confirmReference(store: ReferenceStore, input: ConfirmInput): Promise<ConfirmOutcome> {
  const read = parseReferenceFile(input.fileName, input.buf);
  if (read.error) throw new CustomerImportError(read.error);
  const fileHash = sha256(input.buf);
  // File đổi giữa lúc xem trước và lúc bấm Nhập → cùng câu với "dữ liệu OS đổi" (spec mục 9).
  if (fileHash !== input.expectedFileHash) throw new CustomerImportError(CHANGED);
  const { spaceId, now } = input;

  return store.transaction(async (tx) => {
    const plan = planReference(read.rows, await tx.lockAndReadContext(spaceId));
    if (sha256(planSignature(plan)) !== input.expectedPlanHash) throw new CustomerImportError(CHANGED);
    if (plan.totals.error > 0) throw new CustomerImportError({ key: "step2.blocked" });
    const created = plan.entries.filter((e) => e.action === "CREATE" && e.data);
    if (!created.length) throw new CustomerImportError({ key: "step2.nothingToImport" });

    const batch = await tx.createBatch({ spaceId, fileName: input.fileName, fileHash, confirmedById: input.confirmedById, confirmedByName: input.confirmedByName, now });
    await tx.retireDeadRecords(spaceId, created.map((e) => e.data!.code), now);
    const records: { code: string; entityType: EntityType; entityId: string }[] = [];
    for (const e of created) {
      const d = e.data!;
      const customerId = await tx.createCustomer({ spaceId, createdById: input.confirmedById, ...d });
      records.push({ code: d.code, entityType: "CUSTOMER", entityId: customerId });
      if (d.contactName) records.push({ code: d.code, entityType: "CUSTOMER_CONTACT", entityId: await tx.createPrimaryContact(customerId, d.contactName) });
    }
    await tx.addRecords(batch.id, spaceId, records);
    await tx.sealRecords(batch.id);
    const max = maxCustomerNumber(created.map((e) => e.data!.code));
    if (max > 0) await tx.raiseCustomerCounter(spaceId, max);

    const entries = plan.entries.map(entryView);
    await tx.finishBatch(batch.id, { kind: CUSTOMER_IMPORT_KIND, totals: totalsOf(plan.totals.rows, entries), entries }, now);
    return { code: batch.code, created: created.length };
  });
}
