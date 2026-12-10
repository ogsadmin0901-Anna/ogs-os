// ImportStore trong bộ nhớ (OGS-70) — DB giả cho test tự động của công cụ import: cùng luật với prisma-store.ts ở mức nghiệp vụ
// (transaction huỷ khi lỗi, liên kết dòng nguồn, dấu nội dung bản ghi, chặn hoàn tác khi bản ghi bị sửa / bị dữ liệu ngoài lô trỏ tới,
// bộ đếm mã chỉ tăng). KHÔNG dùng cho dữ liệu thật.

import { formatCode } from "@/lib/crm/codes";
import { formatBatchCode, nextBatchSeq } from "@/lib/import/import-model";
import {
  ENTITY_LABEL,
  ROLLBACK_ORDER,
  type BatchRow,
  type ContractInput,
  type CrmSpaceRef,
  type CustomerInput,
  type DealInput,
  type EmployeeInput,
  type ImportStore,
  type ImportTx,
  type NewRecord,
  type RollbackBlocker,
  type RollbackOutcome,
  type StagePhase,
} from "@/lib/import/store";
import type { BatchStatus, BatchSummary, EntityType, SourceKey } from "@/lib/import/types";

type Row = Record<string, unknown> & { id: string };

export interface MemoryRecord extends NewRecord {
  id: string;
  batchId: string;
  importedAt: Date;
  rowHash: string | null;
  rolledBackAt: Date | null;
}

export interface MemoryData {
  spaces: { id: string; key: string; name: string; type: string; dealTypeId: string | null }[];
  stages: { id: string; spaceId: string; name: string; phase: StagePhase }[];
  members: { spaceId: string; id: string; username: string; email: string | null; name: string }[];
  departments: { id: string; name: string }[];
  jobTitles: { id: string; name: string }[];
  customers: Map<string, Row>;
  /** Đầu mối của khách (OGS-92) — trường customerId. */
  customerContacts: Map<string, Row>;
  deals: Map<string, Row>;
  employees: Map<string, Row>;
  contracts: Map<string, Row>;
  /** Dự án + liên kết khách–dự án (OGS-112) — liên kết lưu theo id dự án (trường customerId). */
  projects: Map<string, Row>;
  projectCustomers: Map<string, Row>;
  /** "spaceId:CUS" → số đã cấp gần nhất. */
  counters: Map<string, number>;
  /** Dữ liệu NGOÀI lô trỏ vào bản ghi (vd bình luận vào khách, việc gắn deal) — test thêm để thử chặn hoàn tác. */
  refs: { table: string; rowId: string; targetType: EntityType; targetId: string }[];
  records: MemoryRecord[];
}

const TABLE: Record<EntityType, "customers" | "customerContacts" | "deals" | "employees" | "contracts" | "projects" | "projectCustomers"> = {
  CUSTOMER: "customers",
  CUSTOMER_CONTACT: "customerContacts",
  DEAL: "deals",
  EMPLOYEE: "employees",
  EMPLOYEE_CONTRACT: "contracts",
  PROJECT: "projects",
  PROJECT_CUSTOMER: "projectCustomers",
};

/** Dấu nội dung 1 bản ghi (khoá sắp xếp). */
export function rowHash(row: Row): string {
  return JSON.stringify(Object.keys(row).sort().map((k) => [k, row[k] instanceof Date ? (row[k] as Date).toISOString() : row[k]]));
}

export function emptyMemoryData(): MemoryData {
  return {
    spaces: [], stages: [], members: [], departments: [], jobTitles: [],
    customers: new Map(), customerContacts: new Map(), deals: new Map(), employees: new Map(), contracts: new Map(),
    projects: new Map(), projectCustomers: new Map(),
    counters: new Map(), refs: [], records: [],
  };
}

function clone(d: MemoryData): MemoryData {
  const m = (x: Map<string, Row>) => new Map([...x].map(([k, v]) => [k, { ...v }]));
  return {
    ...d,
    customers: m(d.customers), customerContacts: m(d.customerContacts), deals: m(d.deals), employees: m(d.employees), contracts: m(d.contracts),
    projects: m(d.projects), projectCustomers: m(d.projectCustomers),
    counters: new Map(d.counters), refs: [...d.refs], records: d.records.map((r) => ({ ...r })),
  };
}

export interface MemoryStoreOptions {
  /** Ném lỗi khi tạo bản ghi loại `entityType` thứ `after + 1` (giả lập lỗi giữa chừng). */
  failOn?: { entityType: EntityType; after: number };
}

export class MemoryImportStore implements ImportStore {
  data: MemoryData;
  batches: BatchRow[] = [];
  private seq = 0;
  constructor(data: MemoryData = emptyMemoryData(), private options: MemoryStoreOptions = {}) {
    this.data = data;
  }

  id(prefix: string): string {
    return `${prefix}${++this.seq}`;
  }

  /** Như nextCustomerCode (crm/codes.ts): bộ đếm chưa có → số CUS lớn nhất + 1; có → +1; số đã có khách dùng → bỏ qua. */
  nextCustomerCode(spaceId: string): string {
    const key = `${spaceId}:CUS`;
    for (;;) {
      let value = this.data.counters.get(key);
      if (value === undefined) {
        value = 0;
        for (const c of this.data.customers.values()) {
          const m = c.spaceId === spaceId ? /^CUS(\d+)$/.exec(String(c.code ?? "")) : null;
          if (m) value = Math.max(value, Number(m[1]));
        }
      }
      value += 1;
      this.data.counters.set(key, value);
      const code = formatCode("CUS", value);
      if (![...this.data.customers.values()].some((c) => c.spaceId === spaceId && c.code === code)) return code;
    }
  }

  async resolveCrmSpace(ref: string | null): Promise<CrmSpaceRef | string> {
    const crm = this.data.spaces.filter((s) => s.type === "CRM");
    const space = ref ? crm.find((s) => s.id === ref || s.key.toLowerCase() === ref.toLowerCase()) : crm.length === 1 ? crm[0] : undefined;
    if (!space) return ref ? `không có space CRM "${ref}"` : `cần --crm-space (có ${crm.length} space CRM)`;
    if (!space.dealTypeId) return `space ${space.key} chưa có loại work item "Deal"`;
    return { spaceId: space.id, label: `${space.key} – ${space.name}`, dealTypeId: space.dealTypeId };
  }

  async createBatch(input: { sources: readonly SourceKey[]; createdBy: string; now: Date }): Promise<BatchRow> {
    const code = formatBatchCode(input.now, nextBatchSeq(this.batches.map((b) => b.code), input.now));
    const batch: BatchRow = {
      id: this.id("batch"), code, sources: [...input.sources], status: "RUNNING", startedAt: input.now,
      finishedAt: null, rolledBackAt: null, createdBy: input.createdBy, summary: null,
    };
    this.batches.push(batch);
    return { ...batch };
  }

  async updateBatch(id: string, patch: { status: BatchStatus; finishedAt?: Date | null; rolledBackAt?: Date | null; summary?: BatchSummary }): Promise<void> {
    const b = this.batches.find((x) => x.id === id);
    if (!b) throw new Error(`Không có lô ${id}`);
    Object.assign(b, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)));
  }

  async findBatch(code: string): Promise<BatchRow | null> {
    const b = this.batches.find((x) => x.code === code);
    return b ? { ...b } : null;
  }

  async transaction<T>(fn: (tx: ImportTx) => Promise<T>): Promise<T> {
    const before = clone(this.data);
    try {
      return await fn(this.tx());
    } catch (err) {
      this.data = before;
      throw err;
    }
  }

  private created: Partial<Record<EntityType, number>> = {};
  private insert(type: EntityType, row: Row): string {
    const n = (this.created[type] ?? 0) + 1;
    this.created[type] = n;
    const fail = this.options.failOn;
    if (fail && fail.entityType === type && n > fail.after) throw new Error(`Lỗi giả lập khi ghi ${ENTITY_LABEL[type]} thứ ${n}`);
    const now = new Date();
    this.data[TABLE[type]].set(row.id, { ...row, createdAt: now, updatedAt: now });
    return row.id;
  }

  private tx(): ImportTx {
    const d = () => this.data;
    return {
      activeKeys: async (source, sheet, entityType) =>
        new Map(d().records.filter((r) => r.source === source && r.sheet === sheet && r.entityType === entityType && !r.rolledBackAt).map((r) => [r.sourceKey, r.entityId])),
      addRecords: async (batchId, records) => {
        for (const r of records) {
          if (d().records.some((x) => !x.rolledBackAt && x.source === r.source && x.sheet === r.sheet && x.sourceKey === r.sourceKey && x.entityType === r.entityType)) {
            throw new Error(`Trùng liên kết ${r.source}/${r.sheet}/${r.sourceKey}/${r.entityType}`);
          }
          d().records.push({ ...r, id: this.id("rec"), batchId, importedAt: new Date(), rowHash: null, rolledBackAt: null });
        }
      },
      sealRecords: async (batchId, source) => {
        for (const r of d().records) {
          if (r.batchId !== batchId || r.source !== source) continue;
          const row = d()[TABLE[r.entityType]].get(r.entityId);
          r.rowHash = row ? rowHash(row) : null;
        }
      },
      salesContext: async (space) => ({
        stages: d().stages.filter((s) => s.spaceId === space.spaceId).map(({ id, name, phase }) => ({ id, name, phase })),
        members: d().members.filter((m) => m.spaceId === space.spaceId).map(({ id, username, email, name }) => ({ id, username, email, name })),
        customers: [...d().customers.values()].filter((c) => c.spaceId === space.spaceId).map((c) => ({ id: c.id, code: (c.code as string | null) ?? null, name: String(c.name) })),
        dealCodes: [...d().deals.values()].filter((x) => x.spaceId === space.spaceId && x.dealCode).map((x) => String(x.dealCode)),
      }),
      createCustomer: async (input: CustomerInput) => this.insert("CUSTOMER", { id: this.id("cus"), ...input }),
      createDeal: async (input: DealInput) => {
        const { code, ...rest } = input;
        return this.insert("DEAL", { id: this.id("deal"), dealCode: code, ...rest });
      },
      raiseCounter: async (spaceId, key, value) => {
        const k = `${spaceId}:${key}`;
        d().counters.set(k, Math.max(d().counters.get(k) ?? 0, value));
      },
      dealValues: async (ids) => ids.map((id) => d().deals.get(id)).filter((x): x is Row => !!x).map((x) => ({ leadDate: (x.leadDate as string) ?? null, value: (x.value as number | null) ?? null })),
      hrContext: async () => ({
        departments: d().departments.map((x) => ({ ...x })),
        jobTitles: d().jobTitles.map((x) => ({ ...x })),
        employees: [...d().employees.values()].map((e) => ({ code: (e.code as string | null) ?? null, workEmail: (e.workEmail as string | null) ?? null })),
      }),
      createEmployee: async (input: EmployeeInput) => this.insert("EMPLOYEE", { id: this.id("emp"), ...input }),
      createContract: async (input: ContractInput) => this.insert("EMPLOYEE_CONTRACT", { id: this.id("ctr"), ...input }),
    };
  }

  /** Bản ghi (bất kỳ) trỏ tới `targetId` không thuộc lô `inBatch` — giống kiểm khoá ngoại của prisma-store. */
  private outsideRefs(type: EntityType, targetId: string, inBatch: ReadonlySet<string>): string[] {
    const out: string[] = [];
    if (type === "CUSTOMER") {
      const n = [...this.data.deals.values()].filter((x) => x.customerId === targetId && !inBatch.has(x.id)).length;
      if (n) out.push(`deals (${n} dòng)`);
      const c = [...this.data.customerContacts.values()].filter((x) => x.customerId === targetId && !inBatch.has(x.id)).length;
      if (c) out.push(`crm_customer_contact (${c} dòng)`);
    }
    if (type === "PROJECT") {
      // Liên kết khách–dự án lưu theo id dự án: liên kết của lô có cùng id với dự án của lô.
      if (this.data.projectCustomers.has(targetId) && !inBatch.has(targetId)) out.push("crm_customer_project (1 dòng)");
    }
    if (type === "EMPLOYEE") {
      const n = [...this.data.contracts.values()].filter((x) => x.employeeId === targetId && !inBatch.has(x.id)).length;
      if (n) out.push(`contracts (${n} dòng)`);
    }
    const byTable = new Map<string, number>();
    for (const r of this.data.refs) if (r.targetType === type && r.targetId === targetId && !inBatch.has(r.rowId)) byTable.set(r.table, (byTable.get(r.table) ?? 0) + 1);
    for (const [t, n] of byTable) out.push(`${t} (${n} dòng)`);
    return out;
  }

  /** Người bấm Hoàn tác của từng lô (OGS-92) — prisma-store ghi vào import_batch.rolledBackById. */
  rolledBackBy = new Map<string, string | null>();

  async rollback(batchId: string, now: Date, by: string | null = null): Promise<RollbackOutcome> {
    const recs = this.data.records.filter((r) => r.batchId === batchId && !r.rolledBackAt);
    const inBatch = new Set(recs.map((r) => r.entityId));
    const blockers: RollbackBlocker[] = [];
    let alreadyGone = 0;
    for (const r of recs) {
      const row = this.data[TABLE[r.entityType]].get(r.entityId);
      const base = { entityType: r.entityType, entityId: r.entityId, source: r.source, sheet: r.sheet, sourceKey: r.sourceKey };
      if (!row) { alreadyGone++; continue; }
      if (r.rowHash !== rowHash(row)) blockers.push({ ...base, reason: "Đã bị sửa sau khi import" });
      const refs = this.outsideRefs(r.entityType, r.entityId, inBatch);
      if (refs.length) blockers.push({ ...base, reason: `Đang được dữ liệu ngoài lô trỏ tới: ${refs.join(", ")}` });
    }
    if (blockers.length) return { blockers, deleted: {}, alreadyGone: 0 };
    const deleted: Partial<Record<EntityType, number>> = {};
    for (const type of ROLLBACK_ORDER) {
      for (const r of recs) {
        if (r.entityType === type && this.data[TABLE[type]].delete(r.entityId)) deleted[type] = (deleted[type] ?? 0) + 1;
      }
    }
    for (const r of recs) r.rolledBackAt = now;
    await this.updateBatch(batchId, { status: "ROLLED_BACK", rolledBackAt: now });
    this.rolledBackBy.set(batchId, by);
    return { blockers: [], deleted, alreadyGone };
  }
}
