// DataFixStore trong bộ nhớ — DB giả cho test tự động của lệnh chuyển dữ liệu V6.3 (OGS-182): transaction huỷ khi lỗi, xem trước chỉ
// đọc (ghi trong lúc xem trước → lỗi), khoá / so / ghi như data-fix-db.ts ở mức nghiệp vụ. KHÔNG dùng cho dữ liệu thật.

import { formatBatchCode, nextBatchSeq } from "@/lib/import/import-model";
import { DATA_FIX_KIND, type CurrentValue, type DataFixSummary } from "@/lib/import/data-fix-model";
import type { DataFixConversion, FieldSpec } from "@/lib/import/data-fix-conversions";
import type { DataFixBatch, DataFixReader, DataFixStore, DataFixTx, ProposalSqlRow } from "@/lib/import/data-fix";

export type MemoryRow = Record<string, string | null> & { id: string };

export interface MemoryDataFixData {
  /** Bảng → dòng (cột theo tên Postgres). */
  tables: Record<string, MemoryRow[]>;
  batches: { id: string; code: string; kind: string; status: string; createdBy: string; confirmedAt: Date; fileName: string; fileHash: string; rolledBackAt: Date | null; summary: DataFixSummary }[];
  records: { batchId: string; source: string; entityType: string; sheet: string; sourceKey: string; entityId: string; rolledBackAt: Date | null }[];
  audit: { action: string; entityType: string; entityId: string; actorId: null; after: unknown }[];
  /** Kết quả câu đề xuất của mục chỉ xem trước (theo mã lần chuyển). */
  previewOnly?: Record<string, ProposalSqlRow[]>;
}

const clone = <T>(v: T): T => structuredClone(v);

/**
 * Đề xuất trong bộ nhớ: giá trị mới = giá trị hiện tại (như câu SQL thật của các lần chuyển "gắn nhãn"). Mục chỉ xem trước (câu SQL
 * riêng, vd OGS-180) không mô phỏng được trong bộ nhớ → `previewOnly` của dữ liệu giả (đặt sẵn theo mã lần chuyển), không có thì 0 dòng.
 */
function memoryPropose(data: MemoryDataFixData, conv: DataFixConversion): ProposalSqlRow[] {
  if (conv.previewOnly) return clone(data.previewOnly?.[conv.key] ?? []);
  const f = conv.field;
  return (data.tables[f.table] ?? []).map((r) => ({
    id: r.id,
    code: f.codeColumn ? (r[f.codeColumn] ?? null) : null,
    old: r[f.column] ?? null,
    new: r[f.column] ?? null,
    note: r.note ?? null,
  }));
}

export class MemoryDataFixStore implements DataFixStore {
  /** Số lần đã mở transaction ghi (test kiểm xem trước không mở). */
  writeTransactions = 0;

  constructor(public data: MemoryDataFixData) {}

  async readOnly<T>(fn: (r: DataFixReader) => Promise<T>): Promise<T> {
    const data = this.data;
    const reader: DataFixReader = {
      hasColumn: async (table, column) => (data.tables[table] ?? []).length === 0 ? table in data.tables : column in data.tables[table][0],
      propose: async (conv) => memoryPropose(data, conv),
    };
    return fn(reader);
  }

  async transaction<T>(fn: (tx: DataFixTx) => Promise<T>): Promise<T> {
    this.writeTransactions++;
    const snapshot = clone(this.data);
    try {
      return await fn(this.tx());
    } catch (err) {
      this.data = snapshot;
      throw err;
    }
  }

  async findBatch(code: string): Promise<DataFixBatch | null> {
    const b = this.data.batches.find((x) => x.code === code);
    return b ? { id: b.id, code: b.code, kind: b.kind, status: b.status, summary: clone(b.summary) } : null;
  }

  private tx(): DataFixTx {
    const data = () => this.data;
    const rowsOf = (f: FieldSpec) => data().tables[f.table] ?? [];
    return {
      async lockRun() {},
      async lockValues(field, ids) {
        const out = new Map<string, CurrentValue>();
        for (const r of rowsOf(field)) {
          if (ids.includes(r.id)) out.set(r.id, { code: field.codeColumn ? (r[field.codeColumn] ?? null) : null, value: r[field.column] ?? null });
        }
        return out;
      },
      async setValue(field, id, value) {
        const r = rowsOf(field).find((x) => x.id === id);
        if (!r) throw new Error(`Không ghi được ${field.table}.${field.column} của ${id}`);
        r[field.column] = value;
      },
      async countRows(table) {
        return (data().tables[table] ?? []).length;
      },
      async createBatch(input) {
        const code = formatBatchCode(input.now, nextBatchSeq(data().batches.map((b) => b.code), input.now));
        const id = `b${data().batches.length + 1}`;
        data().batches.push({
          id,
          code,
          kind: DATA_FIX_KIND,
          status: "DONE",
          createdBy: input.runBy,
          confirmedAt: input.approvedAt,
          fileName: input.fileName,
          fileHash: input.fileHash,
          rolledBackAt: null,
          summary: { ...input.summary, code },
        });
        return { id, code };
      },
      async addRecords(batchId, records) {
        for (const r of records) {
          const dup = data().records.some((x) => x.rolledBackAt === null && x.sheet === r.sheet && x.sourceKey === r.sourceKey);
          if (dup) throw new Error("import_record_active_uq");
          data().records.push({ batchId, source: "DATA_FIX", entityType: "FIELD_UPDATE", rolledBackAt: null, ...r });
        }
      },
      async lockBatch(batchId) {
        return data().batches.find((b) => b.id === batchId)?.status ?? null;
      },
      async markRolledBack(batchId, now, summary) {
        for (const r of data().records) if (r.batchId === batchId && r.rolledBackAt === null) r.rolledBackAt = now;
        const b = data().batches.find((x) => x.id === batchId)!;
        b.status = "ROLLED_BACK";
        b.rolledBackAt = now;
        b.summary = summary;
      },
      async audit(entry) {
        data().audit.push({ action: entry.action, entityType: "import_batch", entityId: entry.entityId, actorId: null, after: clone(entry.after) });
      },
    };
  }
}

/** Bộ hóa đơn giả: 4 hóa đơn, đều "REVENUE" (như ngay sau db push). */
export function memoryInvoices(): MemoryDataFixData {
  const inv = (id: string, code: string, note: string): MemoryRow => ({ id, code, revenue_type: "REVENUE", note });
  return {
    tables: {
      fin_invoice: [
        inv("inv1", "INV-2026-001", "CON-001 · 100.000.000 ₫"),
        inv("inv2", "INV-2026-002", "CON-001 · 50.000.000 ₫"),
        inv("inv3", "INV-2026-003", "CON-002 · 200.000.000 ₫"),
        inv("inv4", "INV-2026-004", "CON-003 · 30.000.000 ₫"),
      ],
    },
    batches: [],
    records: [],
    audit: [],
  };
}
