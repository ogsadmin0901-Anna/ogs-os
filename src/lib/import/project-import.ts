// Luồng màn Nhập dự án (OGS-112): xem trước (chỉ đọc) → bấm Nhập (1 transaction). Không đụng DB trực tiếp — mọi thao tác qua
// ProjectImportStore: project-import-db.ts (Prisma) · bộ nhớ trong test (project-import.test.ts).
// Bấm Nhập KHÔNG tin kết quả xem trước của trình duyệt: máy chủ đọc lại file, so mã băm file, khoá bộ đếm PRJ + luồng nhập của space,
// đọc lại OS, phân loại lại rồi so với mã kết quả lúc xem trước — khác → không ghi gì. Còn dòng Lỗi → không ghi gì.
// Ghi: lô → dự án (mã = Project_ID, trạng thái mặc định, ngày trống) + liên kết khách–dự án → liên kết dòng nguồn (hoàn tác theo lô) →
// đọc lại đối soát (khác kế hoạch → huỷ cả lô) → bộ đếm PRJ = max(hiện tại, số lớn nhất vừa nhập) → chốt lô.
// Hoàn tác: luật OGS-70 (engine.ts rollbackBatch) — xem src/actions/project-import.ts.

import { createHash } from "node:crypto";
import {
  maxProjectNumber,
  parseProjectFile,
  planProjects,
  projectEntryView,
  projectPlanSignature,
  reconcileProjects,
  type NewProjectData,
  type ProjectImportContext,
} from "@/lib/import/project-import-model";
import {
  PROJECT_IMPORT_KIND,
  REFERENCE_SHEET_NAME,
  type Issue,
  type ProjectEntry,
  type ProjectImportSummary,
  type ProjectTotals,
} from "@/lib/import/project-import-view";
import type { EntityType } from "@/lib/import/types";

/** ImportRecord.source / sheet của luồng nhập dự án: mỗi space đích 1 bộ liên kết (index duy nhất source, sheet, sourceKey, entityType). */
export const PROJECT_RECORD_SOURCE = "SALES";
export const projectRecordSheet = (spaceId: string) => `${REFERENCE_SHEET_NAME} · PRJ · ${spaceId}`;

/** Lỗi nghiệp vụ có mã câu (dịch ở màn hình). Ném trong transaction → huỷ hết. */
export class ProjectImportError extends Error {
  constructor(public issue: Issue) {
    super(issue.key);
    this.name = "ProjectImportError";
  }
}

export interface NewProjectBatchInput {
  spaceId: string;
  fileName: string;
  fileHash: string;
  confirmedById: string;
  confirmedByName: string;
  now: Date;
}

export interface ProjectImportTx {
  /** Khoá luồng nhập dự án của space + dòng bộ đếm PRJ (dự án tạo tay cùng lúc phải chờ) tới hết transaction rồi đọc OS. */
  lockAndReadContext(spaceId: string, crmSpaceId: string): Promise<ProjectImportContext>;
  createBatch(input: NewProjectBatchInput): Promise<{ id: string; code: string }>;
  /** Liên kết cũ chưa hết hiệu lực của các mã này (dự án đã bị xoá tay) → đánh dấu hết hiệu lực, để nhập lại được. */
  retireDeadRecords(spaceId: string, codes: readonly string[], now: Date): Promise<void>;
  /** Tạo dự án (mã = Project_ID) + liên kết khách–dự án. Trả id dự án. */
  createProject(input: { spaceId: string; createdById: string } & NewProjectData): Promise<string>;
  addRecords(batchId: string, spaceId: string, records: readonly { code: string; entityType: EntityType; entityId: string }[]): Promise<void>;
  /** Chụp dấu nội dung (md5) các bản ghi lô vừa tạo — hoàn tác so lại (luật OGS-70). */
  sealRecords(batchId: string): Promise<void>;
  /** Đọc lại dự án vừa tạo (đối soát). */
  readBack(projectIds: readonly string[]): Promise<{ projectCode: string | null; serviceCategoryId: string | null; ownerId: string | null; customerIds: string[] }[]>;
  /** Bộ đếm PRJ = max(hiện tại, value) — không bao giờ hạ. Trả giá trị sau khi đẩy. */
  raiseProjectCounter(spaceId: string, value: number): Promise<number>;
  finishBatch(batchId: string, summary: ProjectImportSummary, now: Date): Promise<void>;
}

export interface ProjectImportStore {
  /** Đọc OS, KHÔNG ghi gì (bước xem trước). */
  readContext(spaceId: string, crmSpaceId: string): Promise<ProjectImportContext>;
  transaction<T>(fn: (tx: ProjectImportTx) => Promise<T>): Promise<T>;
}

export const sha256 = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex");

export interface ProjectPreview {
  fileName: string;
  crmSpaceId: string;
  crmSpaceLabel: string;
  /** Mã băm file — gửi lại khi bấm Nhập. */
  fileHash: string;
  /** Mã băm kết quả xem trước — gửi lại khi bấm Nhập để máy chủ so. */
  planHash: string;
  totals: ProjectTotals;
  entries: ProjectEntry[];
}

export type ProjectPreviewResult = { ok: true; preview: ProjectPreview } | { ok: false; error: Issue };

/** Bước xem trước: đọc file + đọc OS. KHÔNG ghi gì. */
export async function previewProjects(
  store: ProjectImportStore,
  input: { spaceId: string; crmSpaceId: string; fileName: string; buf: Uint8Array },
): Promise<ProjectPreviewResult> {
  const read = parseProjectFile(input.fileName, input.buf);
  if (read.error) return { ok: false, error: read.error };
  const ctx = await store.readContext(input.spaceId, input.crmSpaceId);
  const plan = planProjects(read.rows, ctx);
  return {
    ok: true,
    preview: {
      fileName: input.fileName,
      crmSpaceId: ctx.crmSpace.id,
      crmSpaceLabel: ctx.crmSpace.label,
      fileHash: sha256(input.buf),
      planHash: sha256(projectPlanSignature(plan, ctx.crmSpace.id)),
      totals: plan.totals,
      entries: plan.entries.map(projectEntryView),
    },
  };
}

export interface ProjectConfirmInput {
  spaceId: string;
  crmSpaceId: string;
  fileName: string;
  buf: Uint8Array;
  /** Mã băm file + kết quả lúc xem trước (trình duyệt gửi lại). */
  expectedFileHash: string;
  expectedPlanHash: string;
  confirmedById: string;
  confirmedByName: string;
  now: Date;
}

export interface ProjectConfirmOutcome {
  code: string;
  created: number;
  reconcile: { expected: number; matched: number };
  counterAfter: number;
}

export const CHANGED: Issue = { key: "step2.changed" };

/**
 * Bước bấm Nhập — 1 transaction. Lỗi bất kỳ chỗ nào (dòng Lỗi, kết quả đổi, đối soát lệch, lỗi DB) → transaction huỷ: không dự án, không
 * liên kết, không lô, bộ đếm không đổi.
 */
export async function confirmProjects(store: ProjectImportStore, input: ProjectConfirmInput): Promise<ProjectConfirmOutcome> {
  const read = parseProjectFile(input.fileName, input.buf);
  if (read.error) throw new ProjectImportError(read.error);
  const fileHash = sha256(input.buf);
  if (fileHash !== input.expectedFileHash) throw new ProjectImportError(CHANGED);
  const { spaceId, now } = input;

  return store.transaction(async (tx) => {
    const ctx = await tx.lockAndReadContext(spaceId, input.crmSpaceId);
    const plan = planProjects(read.rows, ctx);
    if (sha256(projectPlanSignature(plan, ctx.crmSpace.id)) !== input.expectedPlanHash) throw new ProjectImportError(CHANGED);
    if (plan.totals.error > 0) throw new ProjectImportError({ key: "step2.blocked" });
    const created = plan.entries.map((e) => e.data).filter((d): d is NewProjectData => !!d);
    if (!created.length || created.length !== plan.entries.length) throw new ProjectImportError({ key: "step2.nothingToImport" });

    const batch = await tx.createBatch({ spaceId, fileName: input.fileName, fileHash, confirmedById: input.confirmedById, confirmedByName: input.confirmedByName, now });
    await tx.retireDeadRecords(spaceId, created.map((d) => d.projectCode), now);
    const records: { code: string; entityType: EntityType; entityId: string }[] = [];
    const ids: string[] = [];
    for (const d of created) {
      const id = await tx.createProject({ spaceId, createdById: input.confirmedById, ...d });
      ids.push(id);
      records.push({ code: d.projectCode, entityType: "PROJECT", entityId: id });
      records.push({ code: d.projectCode, entityType: "PROJECT_CUSTOMER", entityId: id });
    }
    await tx.addRecords(batch.id, spaceId, records);
    await tx.sealRecords(batch.id);

    const reconcile = { expected: created.length, matched: reconcileProjects(created, await tx.readBack(ids)) };
    if (reconcile.matched !== reconcile.expected) throw new ProjectImportError({ key: "step2.reconcileFailed", vars: reconcile });

    const counterAfter = await tx.raiseProjectCounter(spaceId, maxProjectNumber(created.map((d) => d.projectCode)));
    const entries = plan.entries.map(projectEntryView);
    await tx.finishBatch(batch.id, { kind: PROJECT_IMPORT_KIND, crmSpace: ctx.crmSpace, totals: plan.totals, reconcile, counterAfter, entries }, now);
    return { code: batch.code, created: created.length, reconcile, counterAfter };
  });
}
