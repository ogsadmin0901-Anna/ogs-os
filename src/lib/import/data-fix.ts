// Khung chuyển dữ liệu cũ sang V6.3 có duyệt (OGS-182): xem trước (chỉ đọc) → file Excel đối chiếu → Anna duyệt ngoài hệ thống → áp
// đúng file đã duyệt trong 1 lô (cả lô hoặc không dòng nào) + audit_log → hoàn tác theo lô. Dùng lại lô / liên kết của khung import
// (import_batch kind DATA_FIX_V63, import_record 1 dòng / ô đã đổi, mã lô IMP-YYYYMMDD-NNN). Không đụng DB trực tiếp — mọi thao tác
// qua DataFixStore (Prisma: data-fix-db.ts; test: bộ nhớ trong data-fix.test.ts).

import {
  AUDIT_APPLY,
  AUDIT_ROLLBACK,
  DATA_FIX_KIND,
  auditPayload,
  buildReviewSheets,
  cellKey,
  changedRows,
  findMismatches,
  groupByField,
  proposalRows,
  shrunkTables,
  type CurrentValue,
  type DataFixChange,
  type DataFixSummary,
  type Mismatch,
  type PreviewConversion,
  type ProposalRow,
  type ReviewRow,
  type TableCount,
} from "@/lib/import/data-fix-model";
import type { DataFixConversion, FieldSpec } from "@/lib/import/data-fix-conversions";
import type { Table } from "@/lib/import/table-reader";

export interface ProposalSqlRow {
  id: string;
  code: string | null;
  old: string | null;
  new: string | null;
  note: string | null;
}

/** Đọc trong transaction CHỈ ĐỌC (Postgres từ chối mọi lệnh ghi). */
export interface DataFixReader {
  hasColumn(table: string, column: string): Promise<boolean>;
  /** Chạy câu đề xuất; beforePush = DB chưa có cột → chạy `proposalSqlBeforePush`. */
  propose(conv: DataFixConversion, beforePush?: boolean): Promise<ProposalSqlRow[]>;
}

export interface DataFixBatch {
  id: string;
  code: string;
  kind: string | null;
  status: string;
  summary: DataFixSummary | null;
}

/** Thao tác trong 1 transaction ghi — lỗi / throw → Postgres huỷ hết. */
export interface DataFixTx {
  /** Khoá cả lượt chuyển dữ liệu (2 lệnh áp / hoàn tác cùng lúc → lệnh sau chờ). */
  lockRun(): Promise<void>;
  /** Khoá (FOR UPDATE) rồi đọc giá trị hiện tại (dạng chữ) + mã của các dòng `ids`. Dòng không còn → không có trong Map. */
  lockValues(field: FieldSpec, ids: readonly string[]): Promise<Map<string, CurrentValue>>;
  setValue(field: FieldSpec, id: string, value: string | null): Promise<void>;
  countRows(table: string): Promise<number>;
  /** Tạo lô "Xong" (cấp mã IMP-…, summary lưu kèm mã lô). */
  createBatch(input: { now: Date; runBy: string; fileName: string; fileHash: string; approvedAt: Date; summary: Omit<DataFixSummary, "code"> }): Promise<{ id: string; code: string }>;
  addRecords(batchId: string, records: readonly { sheet: string; sourceKey: string; entityId: string }[]): Promise<void>;
  /** Khoá lô rồi đọc lại trạng thái. */
  lockBatch(batchId: string): Promise<string | null>;
  markRolledBack(batchId: string, now: Date, summary: DataFixSummary): Promise<void>;
  audit(entry: { action: string; entityId: string; after: unknown }): Promise<void>;
}

export interface DataFixStore {
  readOnly<T>(fn: (r: DataFixReader) => Promise<T>): Promise<T>;
  transaction<T>(fn: (tx: DataFixTx) => Promise<T>): Promise<T>;
  findBatch(code: string): Promise<DataFixBatch | null>;
}

// ---------- Xem trước ----------

export interface PreviewResult {
  /** Dòng của mục áp (sheet "Đối chiếu"). */
  rows: ProposalRow[];
  /** Dòng của mục chỉ xem trước — file SQL tự chạy khi phát hành sẽ đổi (sheet "Chỉ xem trước"). */
  previewOnlyRows: ProposalRow[];
  sheets: Map<string, Table>;
  conversions: PreviewConversion[];
}

/**
 * Xem trước: chỉ đọc. Lần chuyển mà cột chưa có trong DB (US chưa gộp / chưa db push): có `proposalSqlBeforePush` thì dùng (giá trị cũ =
 * giá trị db push điền), không có thì bỏ qua, ghi lý do.
 */
export async function previewDataFix(store: DataFixStore, conversions: readonly DataFixConversion[], meta: { at: Date; db: string }): Promise<PreviewResult> {
  const { rows, previewOnlyRows, done } = await store.readOnly(async (r) => {
    const rows: ProposalRow[] = [];
    const previewOnlyRows: ProposalRow[] = [];
    const done: PreviewConversion[] = [];
    for (const conv of conversions) {
      const beforePush = !(await r.hasColumn(conv.field.table, conv.field.column));
      if (beforePush && !conv.proposalSqlBeforePush) {
        done.push({ conv, rows: 0, skipped: `Bỏ qua: DB chưa có cột ${conv.field.table}.${conv.field.column} (chưa phát hành ${conv.ticket})` });
        continue;
      }
      const list = proposalRows(conv, await r.propose(conv, beforePush));
      (conv.previewOnly ? previewOnlyRows : rows).push(...list);
      done.push({ conv, rows: list.length, skipped: null, beforePush });
    }
    return { rows, previewOnlyRows, done };
  });
  return { rows, previewOnlyRows, conversions: done, sheets: buildReviewSheets(rows, { ...meta, conversions: done }, previewOnlyRows) };
}

// ---------- Áp ----------

/** Dừng cả lô (transaction huỷ) kèm danh sách dòng lệch. */
class DataFixAbort extends Error {
  constructor(readonly mismatches: Mismatch[], message: string) {
    super(message);
  }
}

export interface ApplyInput {
  rows: readonly ReviewRow[];
  approvedBy: string;
  approvedAt: Date;
  runBy: string;
  fileName: string;
  fileHash: string;
  now?: Date;
}

export type ApplyResult =
  | { ok: false; error: string; mismatches: Mismatch[] }
  | { ok: true; batch: { id: string; code: string }; summary: DataFixSummary };

const tablesOf = (rows: readonly { table: string }[]) => [...new Set(rows.map((r) => r.table))].sort();

async function countAll(tx: DataFixTx, tables: readonly string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const t of tables) out.set(t, await tx.countRows(t));
  return out;
}

/**
 * Áp file đã duyệt trong 1 transaction: khoá các dòng, so giá trị cũ với DB (lệch / mất dòng nào → dừng, không ghi gì), ghi giá trị mới
 * cho dòng thật sự đổi, kiểm số dòng các bảng không giảm, tạo lô + liên kết, ghi audit_log (người duyệt, giờ duyệt, mã lô, số dòng).
 */
export async function applyDataFix(store: DataFixStore, input: ApplyInput): Promise<ApplyResult> {
  const now = input.now ?? new Date();
  try {
    return await store.transaction(async (tx) => {
      await tx.lockRun();
      const current = new Map<string, CurrentValue>();
      for (const [field, list] of groupByField(input.rows)) {
        const values = await tx.lockValues(field, list.map((r) => r.id));
        for (const r of list) {
          const v = values.get(r.id);
          if (v) current.set(cellKey(r), v);
        }
      }
      const mismatches = findMismatches(input.rows, current);
      if (mismatches.length) throw new DataFixAbort(mismatches, `${mismatches.length} dòng có giá trị cũ không còn khớp DB — dừng cả lô, không áp dòng nào`);

      const tables = tablesOf(input.rows);
      const before = await countAll(tx, tables);
      const changed = changedRows(input.rows);
      for (const [field, list] of groupByField(changed)) {
        for (const r of list) await tx.setValue(field, r.id, r.newValue);
      }
      const after = await countAll(tx, tables);
      const tableCounts: TableCount[] = tables.map((t) => ({ table: t, before: before.get(t) ?? 0, after: after.get(t) ?? 0 }));
      const shrunk = shrunkTables(tableCounts);
      if (shrunk.length) throw new DataFixAbort([], `Số dòng giảm ở ${shrunk.map((s) => `${s.table} (${s.before} → ${s.after})`).join(", ")} — huỷ cả lô`);

      const changes: DataFixChange[] = changed.map((r) => ({ table: r.table, column: r.column, id: r.id, code: r.code ?? current.get(cellKey(r))?.code ?? null, old: r.oldValue, new: r.newValue }));
      const base: Omit<DataFixSummary, "code"> = {
        kind: DATA_FIX_KIND,
        approvedBy: input.approvedBy,
        approvedAt: input.approvedAt.toISOString(),
        runBy: input.runBy,
        fileName: input.fileName,
        fileSha256: input.fileHash,
        appliedAt: now.toISOString(),
        changes,
        unchanged: input.rows.length - changed.length,
        tableCounts,
      };
      const batch = await tx.createBatch({ now, runBy: input.runBy, fileName: input.fileName, fileHash: input.fileHash, approvedAt: input.approvedAt, summary: base });
      const summary: DataFixSummary = { ...base, code: batch.code };
      await tx.addRecords(
        batch.id,
        changes.map((c) => ({ sheet: `${c.table}.${c.column}`, sourceKey: `${c.id}@${batch.code}`, entityId: c.id })),
      );
      await tx.audit({ action: AUDIT_APPLY, entityId: batch.id, after: auditPayload(summary) });
      return { ok: true as const, batch, summary };
    });
  } catch (err) {
    if (err instanceof DataFixAbort) return { ok: false, error: err.message, mismatches: err.mismatches };
    throw err;
  }
}

// ---------- Hoàn tác ----------

export interface RollbackInput {
  code: string;
  approvedBy: string;
  runBy: string;
  now?: Date;
}

export type DataFixRollbackResult =
  | { ok: false; error: string; mismatches: Mismatch[] }
  | { ok: true; code: string; restored: number; alreadyGone: number };

/**
 * Hoàn tác lô chuyển dữ liệu: đưa mọi ô về giá trị cũ — cả lô hoặc không ô nào. Ô đã bị sửa tiếp sau khi áp (giá trị hiện tại ≠ giá trị
 * lô đã ghi) → dừng, liệt kê. Dòng đã bị xoá → bỏ qua (đếm). Ghi audit_log.
 */
export async function rollbackDataFix(store: DataFixStore, input: RollbackInput): Promise<DataFixRollbackResult> {
  const now = input.now ?? new Date();
  const batch = await store.findBatch(input.code.trim());
  if (!batch) return { ok: false, error: `Không có lô ${input.code}`, mismatches: [] };
  if (batch.kind !== DATA_FIX_KIND || !batch.summary) {
    return { ok: false, error: `Lô ${batch.code} không phải lô chuyển dữ liệu V6.3 — hoàn tác bằng npm run import:rollback`, mismatches: [] };
  }
  if (batch.status === "ROLLED_BACK") return { ok: false, error: `Lô ${batch.code} đã hoàn tác`, mismatches: [] };
  const summary = batch.summary;
  try {
    return await store.transaction(async (tx) => {
      await tx.lockRun();
      if ((await tx.lockBatch(batch.id)) === "ROLLED_BACK") throw new DataFixAbort([], `Lô ${batch.code} đã hoàn tác`);
      const rows = summary.changes.map((c, i) => ({ ...c, rowNumber: i + 1 }));
      const current = new Map<string, CurrentValue>();
      for (const [field, list] of groupByField(rows)) {
        const values = await tx.lockValues(field, list.map((r) => r.id));
        for (const r of list) {
          const v = values.get(r.id);
          if (v) current.set(cellKey(r), v);
        }
      }
      const mismatches: Mismatch[] = [];
      let alreadyGone = 0;
      const restore: typeof rows = [];
      for (const r of rows) {
        const c = current.get(cellKey(r));
        if (!c) { alreadyGone++; continue; }
        if (c.value !== r.new) {
          mismatches.push({ rowNumber: r.rowNumber, table: r.table, id: r.id, code: r.code, reason: `Đã bị sửa sau khi áp: lô ghi ${r.new ?? "(trống)"}, DB hiện ${c.value ?? "(trống)"}` });
          continue;
        }
        restore.push(r);
      }
      if (mismatches.length) throw new DataFixAbort(mismatches, `Không hoàn tác lô ${batch.code}: ${mismatches.length} ô đã bị sửa sau khi áp — không đổi gì`);
      const tables = tablesOf(rows);
      const before = await countAll(tx, tables);
      for (const [field, list] of groupByField(restore)) {
        for (const r of list) await tx.setValue(field, r.id, r.old);
      }
      const after = await countAll(tx, tables);
      const shrunk = shrunkTables(tables.map((t) => ({ table: t, before: before.get(t) ?? 0, after: after.get(t) ?? 0 })));
      if (shrunk.length) throw new DataFixAbort([], `Số dòng giảm khi hoàn tác — huỷ`);
      const next: DataFixSummary = {
        ...summary,
        rolledBack: { at: now.toISOString(), approvedBy: input.approvedBy, runBy: input.runBy, restored: restore.length, alreadyGone },
      };
      await tx.markRolledBack(batch.id, now, next);
      await tx.audit({
        action: AUDIT_ROLLBACK,
        entityId: batch.id,
        after: { batchCode: batch.code, approvedBy: input.approvedBy, runBy: input.runBy, rolledBackAt: now.toISOString(), restored: restore.length, alreadyGone },
      });
      return { ok: true as const, code: batch.code, restored: restore.length, alreadyGone };
    });
  } catch (err) {
    if (err instanceof DataFixAbort) return { ok: false, error: err.message, mismatches: err.mismatches };
    throw err;
  }
}
