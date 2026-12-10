import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHANGED,
  CustomerImportError,
  confirmReference,
  previewReference,
  type NewBatchInput,
  type ReferenceStore,
  type ReferenceTx,
} from "@/lib/import/customer-import";
import type { ReferenceContext } from "@/lib/import/customer-import-model";
import { ERROR_LINES, referenceXlsx, SAMPLE_LINES } from "@/lib/import/customer-import-fixtures";
import type { CustomerImportSummary } from "@/lib/import/customer-import-view";
import type { EntityType } from "@/lib/import/types";

// OGS-92 — luồng màn Nhập khách trên kho giả trong bộ nhớ: xem trước không ghi gì · bấm Nhập ghi 1 transaction (chế độ chỉ khách:
// không deal / project) · lỗi giữa chừng → không ghi gì kể cả bộ đếm · file / OS đổi giữa 2 bước → "Kết quả đã thay đổi".

interface State {
  customers: { id: string; code: string | null; name: string; ownerId: string | null; leadSourceId: string | null }[];
  contacts: { id: string; customerId: string; fullName: string }[];
  batches: { id: string; code: string; input: NewBatchInput; summary: CustomerImportSummary | null }[];
  records: { batchId: string; code: string; entityType: EntityType; entityId: string }[];
  counter: number;
  deals: number;
  projects: number;
}

const copy = (s: State): State => JSON.parse(JSON.stringify(s));

class MemoryReferenceStore implements ReferenceStore {
  writes = 0;
  /** Ném lỗi ở lần tạo khách thứ n (giả lỗi giữa transaction). */
  failAtCustomer: number | null = null;
  constructor(public state: State, private base: Omit<ReferenceContext, "customers">) {}

  async readContext(): Promise<ReferenceContext> {
    return { ...this.base, customers: this.state.customers.map(({ id, code, name }) => ({ id, code, name })) };
  }

  async transaction<T>(fn: (tx: ReferenceTx) => Promise<T>): Promise<T> {
    const draft = copy(this.state);
    let n = 0;
    const tx: ReferenceTx = {
      lockAndReadContext: async () => ({ ...this.base, customers: draft.customers.map(({ id, code, name }) => ({ id, code, name })) }),
      createBatch: async (input) => {
        const b = { id: `b${draft.batches.length + 1}`, code: `IMP-20261210-${String(draft.batches.length + 1).padStart(2, "0")}`, input, summary: null };
        draft.batches.push(b);
        return { id: b.id, code: b.code };
      },
      retireDeadRecords: async () => {},
      createCustomer: async (d) => {
        n++;
        if (this.failAtCustomer === n) throw new Error("DB lỗi giả");
        const id = `c${draft.customers.length + 1}`;
        draft.customers.push({ id, code: d.code, name: d.name, ownerId: d.ownerId, leadSourceId: d.leadSourceId });
        return id;
      },
      createPrimaryContact: async (customerId, fullName) => {
        const id = `ct${draft.contacts.length + 1}`;
        draft.contacts.push({ id, customerId, fullName });
        return id;
      },
      addRecords: async (batchId, _spaceId, recs) => { for (const r of recs) draft.records.push({ batchId, ...r }); },
      sealRecords: async () => {},
      raiseCustomerCounter: async (_spaceId, value) => { draft.counter = Math.max(draft.counter, value); },
      finishBatch: async (batchId, summary) => { draft.batches.find((b) => b.id === batchId)!.summary = summary; },
    };
    const out = await fn(tx); // ném lỗi → bỏ bản nháp (giống rollback của prisma.$transaction)
    this.state = draft;
    this.writes++;
    return out;
  }
}

const base: Omit<ReferenceContext, "customers"> = {
  users: [{ id: "u-trang", username: "trang.nguyen", name: "Nguyễn Thu Trang", isMember: true }],
  industries: [],
  leadSources: ["PMAX", "Giới thiệu", "Chủ động tiếp cận"].map((name, i) => ({ id: `src-${i}`, name, active: true })),
};

const emptyState = (): State => ({ customers: [], contacts: [], batches: [], records: [], counter: 0, deals: 1, projects: 0 });

const now = new Date("2026-12-10T03:00:00Z");

async function previewThenConfirm(store: MemoryReferenceStore, buf: Uint8Array, previewBuf: Uint8Array = buf) {
  const p = await previewReference(store, { spaceId: "s1", fileName: "SALES.xlsx", buf: previewBuf });
  assert.ok(p.ok, JSON.stringify(p));
  return confirmReference(store, {
    spaceId: "s1", fileName: "SALES.xlsx", buf, expectedFileHash: p.preview.fileHash, expectedPlanHash: p.preview.planHash,
    confirmedById: "u-admin", confirmedByName: "Admin", now,
  });
}

test("AC2: xem trước không ghi gì vào kho", async () => {
  const store = new MemoryReferenceStore(emptyState(), base);
  const before = copy(store.state);
  const p = await previewReference(store, { spaceId: "s1", fileName: "SALES.xlsx", buf: referenceXlsx(SAMPLE_LINES) });
  assert.ok(p.ok);
  assert.deepEqual(p.preview.totals, { rows: 21, customers: 16, create: 16, skip: 0, error: 0 });
  assert.equal(store.writes, 0);
  assert.deepEqual(store.state, before);
});

test("AC3: bấm Nhập tạo 16 khách mã = mã file, đầu mối, 1 lô có người / lúc / tên file; bộ đếm = 16; không deal / project mới", async () => {
  const store = new MemoryReferenceStore(emptyState(), base);
  const r = await previewThenConfirm(store, referenceXlsx(SAMPLE_LINES));
  assert.deepEqual(r, { code: "IMP-20261210-01", created: 16 });
  const s = store.state;
  assert.deepEqual(s.customers.map((c) => c.code), Array.from({ length: 16 }, (_, i) => `CUS${String(i + 1).padStart(3, "0")}`));
  assert.ok(s.customers.every((c) => c.ownerId === "u-trang"));
  assert.equal(s.customers.find((c) => c.code === "CUS001")!.leadSourceId, "src-1");
  assert.equal(s.customers.find((c) => c.code === "CUS002")!.leadSourceId, "src-2");
  assert.equal(s.customers.find((c) => c.code === "CUS016")!.leadSourceId, "src-0");
  const gu = s.customers.find((c) => c.name === "Cafe Gu Ngon")!;
  assert.equal(s.contacts.find((c) => c.customerId === gu.id)!.fullName, "PMAX");
  assert.equal(s.counter, 16); // khách tạo tay tiếp theo nhận CUS017
  assert.equal(s.deals, 1);
  assert.equal(s.projects, 0);
  assert.equal(s.batches.length, 1);
  assert.deepEqual(
    { by: s.batches[0].input.confirmedById, at: s.batches[0].input.now, file: s.batches[0].input.fileName },
    { by: "u-admin", at: now, file: "SALES.xlsx" },
  );
  assert.equal(s.batches[0].summary!.entries.length, 16);
  assert.ok(s.records.every((x) => x.entityType === "CUSTOMER" || x.entityType === "CUSTOMER_CONTACT"));
  assert.equal(s.records.filter((x) => x.entityType === "CUSTOMER").length, 16);
});

test("AC5: lỗi giữa transaction → không khách, không lô, bộ đếm không đổi", async () => {
  const store = new MemoryReferenceStore({ ...emptyState(), counter: 0 }, base);
  store.failAtCustomer = 9;
  const before = copy(store.state);
  await assert.rejects(previewThenConfirm(store, referenceXlsx(SAMPLE_LINES)), /DB lỗi giả/);
  assert.deepEqual(store.state, before);
  assert.equal(store.state.counter, 0);
});

test("File đổi giữa xem trước và bấm Nhập → 'Kết quả đã thay đổi', không ghi gì", async () => {
  const store = new MemoryReferenceStore(emptyState(), base);
  const changed = SAMPLE_LINES.map((l) => [...l] as typeof l);
  changed[0][2] = "Couple TX Mới";
  await assert.rejects(
    previewThenConfirm(store, referenceXlsx(changed), referenceXlsx(SAMPLE_LINES)),
    (e: unknown) => e instanceof CustomerImportError && e.issue.key === CHANGED.key,
  );
  assert.equal(store.state.customers.length, 0);
  assert.equal(store.state.batches.length, 0);
});

test("Dữ liệu OS đổi giữa 2 bước (có người tạo khách trùng) → 'Kết quả đã thay đổi', không ghi gì", async () => {
  const store = new MemoryReferenceStore(emptyState(), base);
  const buf = referenceXlsx(SAMPLE_LINES);
  const p = await previewReference(store, { spaceId: "s1", fileName: "SALES.xlsx", buf });
  assert.ok(p.ok);
  store.state.customers.push({ id: "tay", code: "CUS001", name: "Khách tạo tay", ownerId: null, leadSourceId: null });
  await assert.rejects(
    confirmReference(store, {
      spaceId: "s1", fileName: "SALES.xlsx", buf, expectedFileHash: p.preview.fileHash, expectedPlanHash: p.preview.planHash,
      confirmedById: "u-admin", confirmedByName: "Admin", now,
    }),
    (e: unknown) => e instanceof CustomerImportError && e.issue.key === CHANGED.key,
  );
  assert.equal(store.state.customers.length, 1);
  assert.equal(store.state.batches.length, 0);
});

test("AC4: còn dòng Lỗi → máy chủ từ chối Nhập dù trình duyệt gửi đúng mã xem trước", async () => {
  const store = new MemoryReferenceStore(emptyState(), base);
  await assert.rejects(
    previewThenConfirm(store, referenceXlsx(ERROR_LINES)),
    (e: unknown) => e instanceof CustomerImportError && e.issue.key === "step2.blocked",
  );
  assert.equal(store.state.customers.length, 0);
  assert.equal(store.state.batches.length, 0);
});

test("Nhập lại cùng file sau khi đã nhập → mọi khách Bỏ qua (trùng mã), không có gì để nhập", async () => {
  const store = new MemoryReferenceStore(emptyState(), base);
  await previewThenConfirm(store, referenceXlsx(SAMPLE_LINES));
  const p = await previewReference(store, { spaceId: "s1", fileName: "SALES.xlsx", buf: referenceXlsx(SAMPLE_LINES) });
  assert.ok(p.ok);
  assert.equal(p.preview.totals.skip, 16);
  await assert.rejects(
    previewThenConfirm(store, referenceXlsx(SAMPLE_LINES)),
    (e: unknown) => e instanceof CustomerImportError && e.issue.key === "step2.nothingToImport",
  );
  assert.equal(store.state.customers.length, 16);
});
