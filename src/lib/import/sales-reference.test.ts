import { test } from "node:test";
import assert from "node:assert/strict";
import { ActionError } from "@/lib/action-error";
import { formatCode } from "@/lib/crm/codes";
import type { ReferenceContext, NewCustomerData } from "@/lib/import/sales-reference-model";
import {
  confirmReference,
  NOTHING_TO_IMPORT,
  parseReferenceFile,
  previewReference,
  type ReferenceStore,
  type ReferenceTx,
} from "@/lib/import/sales-reference";
import { ERROR_LINES, REFERENCE_HEADER, referenceXlsx, SAMPLE_LINES } from "@/lib/import/sales-reference-fixtures";
import { reconcileSheets, type ReferenceBatchSummary } from "@/lib/import/sales-reference-view";

// Luồng xem trước / xác nhận trên DB GIẢ trong bộ nhớ (cùng luật với sales-reference-db.ts ở mức nghiệp vụ: transaction huỷ khi lỗi,
// mã khách duy nhất trong space, bộ đếm CUS chỉ tăng).

const SPACE = "space-crm";

interface Customer extends Omit<NewCustomerData, "leadSourceToAdd" | "contactName"> { id: string; spaceId: string; legacyCode: string | null; createdById: string | null }
interface Db {
  customers: Customer[];
  contacts: { customerId: string; fullName: string; isPrimary: boolean }[];
  users: ReferenceContext["users"];
  industries: ReferenceContext["industries"];
  leadSources: ReferenceContext["leadSources"];
  counter: number | null;
  batches: { id: string; code: string; status: string; summary: ReferenceBatchSummary | null }[];
  records: { batchId: string; sourceKey: string; entityId: string; rolledBackAt: Date | null }[];
}

function fakeDb(): Db {
  return {
    customers: [],
    contacts: [],
    users: [
      { id: "u-lan", username: "lan.nguyen", name: "Nguyễn Lan", isMember: true },
      { id: "u-minh", username: "minh.tran", name: "Trần Minh", isMember: true },
      { id: "u-ngoai", username: "ngoai.space", name: "Người Ngoài", isMember: false },
    ],
    industries: ["Beauty & Personal Care", "Fashion", "Food & Beverages", "Home & Living", "Mom & Baby", "Electronics", "Home Appliances",
      "Sports & Outdoor", "Pet Care", "Toys & Hobbies", "Books & Stationery", "Jewelry & Accessories", "Shoes & Bags", "Home Improvement"]
      .map((name, i) => ({ id: `ind-${i}`, name, active: true })),
    leadSources: ["PMAX", "Facebook Ads", "Website", "Khác"].map((name, i) => ({ id: `src-${i}`, name, active: true })),
    counter: null,
    batches: [],
    records: [],
  };
}

class MemoryReferenceStore implements ReferenceStore {
  writes = 0;
  failAfterCustomers: number | null = null;
  constructor(public db: Db) {}

  async readContext(): Promise<ReferenceContext> {
    return ctxOf(this.db);
  }

  async transaction<T>(fn: (tx: ReferenceTx) => Promise<T>): Promise<T> {
    const draft: Db = structuredClone(this.db);
    const result = await fn(new MemoryTx(draft, this));
    this.db = draft;
    return result;
  }

  /** Như nextCustomerCode (src/lib/crm/codes.ts): bộ đếm + 1 (chưa có → số CUS lớn nhất + 1), bỏ số đã có khách dùng. */
  createManualCustomer(name: string): string {
    for (;;) {
      if (this.db.counter === null) {
        const max = Math.max(0, ...this.db.customers.map((c) => (/^CUS\d+$/.test(c.code) ? Number(c.code.slice(3)) : 0)));
        this.db.counter = max + 1;
      } else this.db.counter++;
      const code = formatCode("CUS", this.db.counter);
      if (this.db.customers.some((c) => c.code === code)) continue;
      this.db.customers.push({ id: `manual-${code}`, spaceId: SPACE, code, name, industryId: null, ownerId: null, leadSourceId: null, legacyCode: null, createdById: "u-admin" });
      return code;
    }
  }
}

const ctxOf = (db: Db): ReferenceContext => ({
  customers: db.customers.map((c) => ({ id: c.id, code: c.code, name: c.name })),
  users: db.users,
  industries: db.industries,
  leadSources: db.leadSources,
});

class MemoryTx implements ReferenceTx {
  constructor(private db: Db, private store: MemoryReferenceStore) {}
  private w() { this.store.writes++; }
  async lockAndReadContext() { return ctxOf(this.db); }
  async addLeadSources(_spaceId: string, names: readonly string[]) {
    this.w();
    for (const name of names) this.db.leadSources.push({ id: `src-new-${name}`, name, active: true });
    return [...names];
  }
  async createBatch() {
    this.w();
    const b = { id: `batch-${this.db.batches.length + 1}`, code: `IMP-20261210-${String(this.db.batches.length + 1).padStart(3, "0")}`, status: "RUNNING", summary: null };
    this.db.batches.push(b);
    return b;
  }
  async retireDeadRecords(_spaceId: string, codes: readonly string[], now: Date) {
    for (const r of this.db.records) {
      if (codes.includes(r.sourceKey) && !r.rolledBackAt && !this.db.customers.some((c) => c.id === r.entityId)) r.rolledBackAt = now;
    }
  }
  async createCustomer(input: Parameters<ReferenceTx["createCustomer"]>[0]) {
    this.w();
    if (this.store.failAfterCustomers !== null && this.db.customers.length >= this.store.failAfterCustomers) throw new Error("lỗi giả giữa chừng");
    if (this.db.customers.some((c) => c.code === input.code)) throw new Error(`unique (spaceId, code) ${input.code}`);
    const id = `cus-${input.code}`;
    this.db.customers.push({
      id, spaceId: input.spaceId, code: input.code, name: input.name, industryId: input.industryId, ownerId: input.ownerId,
      leadSourceId: input.leadSourceId, legacyCode: null, createdById: input.createdById,
    });
    return id;
  }
  async createPrimaryContact(customerId: string, fullName: string) { this.w(); this.db.contacts.push({ customerId, fullName, isPrimary: true }); }
  async addRecords(batchId: string, _spaceId: string, records: readonly { code: string; customerId: string }[]) {
    this.w();
    for (const r of records) {
      if (this.db.records.some((x) => x.sourceKey === r.code && !x.rolledBackAt)) throw new Error(`import_record_active_uq ${r.code}`);
      this.db.records.push({ batchId, sourceKey: r.code, entityId: r.customerId, rolledBackAt: null });
    }
  }
  async sealRecords() {}
  async raiseCustomerCounter(_spaceId: string, value: number) { this.w(); this.db.counter = Math.max(this.db.counter ?? 0, value); }
  async finishBatch(batchId: string, summary: ReferenceBatchSummary) {
    const b = this.db.batches.find((x) => x.id === batchId)!;
    b.status = "DONE";
    b.summary = summary;
  }
}

const sampleRows = () => parseReferenceFile("SALES.xlsx", referenceXlsx(SAMPLE_LINES));
const errorRows = () => parseReferenceFile("SALES.xlsx", referenceXlsx(ERROR_LINES));
const confirm = (store: MemoryReferenceStore, rows = sampleRows()) =>
  confirmReference(store, { spaceId: SPACE, fileName: "SALES.xlsx", rows, createdBy: "Admin", createdById: "u-admin", now: new Date("2026-12-10T03:00:00Z") });
const SAMPLE_CODES = Array.from({ length: 16 }, (_, i) => formatCode("CUS", i + 1));

test("AC1: xem trước không ghi gì (không khách, lô, nguồn, bộ đếm mới)", async () => {
  const store = new MemoryReferenceStore(fakeDb());
  const before = structuredClone(store.db);
  const p = await previewReference(store, { spaceId: SPACE, fileName: "SALES.xlsx", rows: sampleRows() });
  assert.equal(store.writes, 0);
  assert.deepEqual(store.db, before);
  assert.deepEqual({ rows: p.totals.rows, customers: p.totals.customers, created: p.totals.created, already: p.totals.already, conflict: p.totals.conflict },
    { rows: 21, customers: 16, created: 16, already: 0, conflict: 0 });
  assert.deepEqual(p.sourcesToAdd, ["Giới thiệu", "Chủ động tiếp cận"]);
  assert.deepEqual(p.entries.map((e) => e.status), Array(16).fill("NEW"));
});

test("AC2 + AC8: bộ mẫu 21 dòng → 16 khách đúng CUS001–CUS016, Mã cũ trống, nguồn / ngành / phụ trách theo luật", async () => {
  const store = new MemoryReferenceStore(fakeDb());
  const batch = await confirm(store);
  const db = store.db;
  assert.deepEqual(db.customers.map((c) => c.code), SAMPLE_CODES);
  assert.ok(db.customers.every((c) => c.legacyCode === null));
  assert.equal(db.counter, 16);
  assert.deepEqual(batch.totals, { rows: 21, customers: 16, created: 16, already: 0, conflict: 0, warnings: 2 });
  assert.deepEqual(batch.entries.map((e) => [e.sourceCode, e.osCode, e.status]), SAMPLE_CODES.map((c) => [c, c, "IMPORTED"]));
  assert.deepEqual(batch.entries.map((e) => e.rowNumbers.length), [2, 1, 2, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 1, 1, 2]);
  // Nguồn: "Đối tác PMAX" → PMAX; "Giới thiệu" / "Chủ động tiếp cận" được thêm vào danh mục.
  const src = (name: string) => db.leadSources.find((s) => s.name === name)?.id;
  assert.deepEqual(batch.addedLeadSources, ["Giới thiệu", "Chủ động tiếp cận"]);
  assert.ok(src("Giới thiệu") && src("Chủ động tiếp cận"));
  const byCode = (code: string) => db.customers.find((c) => c.code === code)!;
  assert.equal(byCode("CUS001").leadSourceId, src("PMAX"));
  assert.equal(byCode("CUS002").leadSourceId, src("Giới thiệu"));
  assert.equal(byCode("CUS003").leadSourceId, src("Chủ động tiếp cận"));
  assert.equal(byCode("CUS005").leadSourceId, null);
  // Phụ trách theo username / tên; không khớp → trống + cảnh báo. Ngành không khớp → trống + cảnh báo.
  assert.equal(byCode("CUS001").ownerId, "u-lan");
  assert.equal(byCode("CUS002").ownerId, "u-minh");
  assert.equal(byCode("CUS007").ownerId, null);
  assert.match(batch.entries[6].warnings.join(), /Phụ trách “Người Lạ” không khớp/);
  assert.equal(byCode("CUS008").industryId, null);
  assert.match(batch.entries[7].warnings.join(), /Ngành “Ngành lạ” không có trong danh mục/);
  assert.equal(byCode("CUS001").industryId, db.industries.find((i) => i.name === "Fashion")!.id);
  // Đầu mối KH → 1 đầu mối chính, chỉ có tên (khách không ghi đầu mối → không tạo).
  assert.equal(db.contacts.length, 15);
  assert.deepEqual(db.contacts[0], { customerId: byCode("CUS001").id, fullName: "Chị Hoa", isPrimary: true });
  // Lô + liên kết dòng nguồn.
  assert.equal(db.batches.length, 1);
  assert.equal(db.batches[0].status, "DONE");
  assert.equal(db.records.length, 16);
});

test("AC3: nhập lại cùng file → 0 bản ghi mới, cả 16 khách Đã có, bỏ qua; xác nhận bị từ chối, không ghi gì", async () => {
  const store = new MemoryReferenceStore(fakeDb());
  await confirm(store);
  const before = structuredClone(store.db);
  const p = await previewReference(store, { spaceId: SPACE, fileName: "SALES.xlsx", rows: sampleRows() });
  assert.deepEqual(p.entries.map((e) => e.status), Array(16).fill("ALREADY"));
  assert.equal(p.totals.already, 16);
  assert.deepEqual(p.sourcesToAdd, []);
  await assert.rejects(confirm(store), (err) => err instanceof ActionError && err.message === NOTHING_TO_IMPORT);
  assert.deepEqual(store.db, before);
});

test("AC4: bộ đếm ≥ 4 và CUS004 từng cấp rồi xoá → vẫn nhập CUS004, khách tạo tay tiếp theo nhận CUS017", async () => {
  const store = new MemoryReferenceStore(fakeDb());
  for (const name of ["Thử 1", "Thử 2", "Thử 3", "Couple TX"]) store.createManualCustomer(name);
  assert.equal(store.db.customers[3].code, "CUS004");
  store.db.customers = []; // xoá hết hồ sơ thử — bộ đếm vẫn 4
  assert.equal(store.db.counter, 4);
  await confirm(store);
  assert.ok(store.db.customers.some((c) => c.code === "CUS004" && c.name === "Mỹ Phẩm Lá Sen"));
  assert.equal(store.db.counter, 16);
  assert.equal(store.createManualCustomer("Khách mới"), "CUS017");
});

test("AC4: bộ đếm = 20 → nhập xong không hạ bộ đếm, khách tiếp theo nhận CUS021", async () => {
  const db = fakeDb();
  db.counter = 20;
  const store = new MemoryReferenceStore(db);
  await confirm(store);
  assert.equal(store.db.counter, 20);
  assert.equal(store.createManualCustomer("Khách mới"), "CUS021");
});

test("AC4: Couple TX (CUS004) chưa xoá → CUS004 Xung đột, hồ sơ OS giữ nguyên, các khách khác vẫn nhập", async () => {
  const store = new MemoryReferenceStore(fakeDb());
  for (const name of ["Thử 1", "Thử 2", "Thử 3", "Couple TX"]) store.createManualCustomer(name);
  store.db.customers = store.db.customers.filter((c) => c.code === "CUS004");
  const batch = await confirm(store);
  const cus1 = batch.entries.find((e) => e.sourceCode === "CUS001")!;
  const cus4 = batch.entries.find((e) => e.sourceCode === "CUS004")!;
  assert.equal(cus4.status, "CONFLICT");
  assert.match(cus4.reasons.join(), /Mã CUS004 đã có trên OS với tên khác: CUS004 – Couple TX/);
  // Couple TX trên Sheet là CUS001 → tên đã có trên OS với mã khác.
  assert.equal(cus1.status, "CONFLICT");
  assert.match(cus1.reasons.join(), /Tên đã có trên OS với mã khác: CUS004 – Couple TX/);
  assert.equal(store.db.customers.find((c) => c.code === "CUS004")!.name, "Couple TX");
  assert.equal(batch.totals.created, 14);
});

test("AC5: bộ lỗi cài sẵn → Xung đột có lý do, hồ sơ OS không bị sửa; chỉ khách hợp lệ được nhập", async () => {
  const db = fakeDb();
  db.customers.push(
    { id: "os-107", spaceId: SPACE, code: "CUS107", name: "Tên Cũ Trên OS", industryId: null, ownerId: null, leadSourceId: null, legacyCode: null, createdById: null },
    { id: "os-old", spaceId: SPACE, code: "CUS050", name: "Bida Có Sẵn", industryId: null, ownerId: null, leadSourceId: null, legacyCode: null, createdById: null },
  );
  db.counter = 50;
  const store = new MemoryReferenceStore(db);
  const osBefore = structuredClone(db.customers);
  const p = await previewReference(store, { spaceId: SPACE, fileName: "SALES.xlsx", rows: errorRows() });
  const reason = (code: string) => {
    const e = p.entries.find((x) => x.sourceCode === code)!;
    assert.equal(e.status, "CONFLICT", code);
    return e.reasons.join(" | ");
  };
  assert.match(reason("CUS101"), /Cùng mã nhưng khác tên trong file: dòng 2 “Khách Một”, dòng 3 “Khách Một Khác”/);
  assert.match(reason("CUS102"), /Cùng tên với mã khác trong file: CUS103 \(dòng 5\)/);
  assert.match(reason("CUS103"), /Cùng tên với mã khác trong file: CUS102 \(dòng 4\)/);
  assert.match(reason("CUS104"), /lệch Ngành: dòng 6 “Fashion”, dòng 7 “Electronics”/);
  assert.match(reason("CUS105"), /lệch Phụ trách/);
  assert.match(reason("CUS106"), /lệch Đầu mối KH/);
  assert.match(reason("CUS107"), /Mã CUS107 đã có trên OS với tên khác: CUS107 – Tên Cũ Trên OS/);
  assert.match(reason("CUS108"), /Tên đã có trên OS với mã khác: CUS050 – Bida Có Sẵn/);
  assert.match(reason("KH0009"), /^Mã không hợp lệ/);
  assert.match(reason(""), /^Mã không hợp lệ \(trống\)/);
  assert.equal(p.entries.find((e) => e.sourceCode === "CUS109")!.status, "NEW");
  assert.deepEqual({ rows: p.totals.rows, customers: p.totals.customers, created: p.totals.created, conflict: p.totals.conflict },
    { rows: 15, customers: 11, created: 1, conflict: 10 });

  const batch = await confirm(store, errorRows());
  assert.deepEqual(batch.entries.filter((e) => e.status === "IMPORTED").map((e) => e.sourceCode), ["CUS109"]);
  assert.deepEqual(store.db.customers.slice(0, 2), osBefore);
  assert.equal(store.db.customers.length, 3);
  assert.equal(store.db.counter, 109);
});

test("Lỗi giữa chừng → huỷ cả transaction: không khách, lô, nguồn, bộ đếm nào mới", async () => {
  const store = new MemoryReferenceStore(fakeDb());
  store.failAfterCustomers = 5;
  const before = structuredClone(store.db);
  await assert.rejects(confirm(store), /lỗi giả giữa chừng/);
  assert.deepEqual(store.db, before);
});

test("Khách đã nhập rồi bị xoá tay → nhập lại được (liên kết cũ hết hiệu lực), không trùng liên kết", async () => {
  const store = new MemoryReferenceStore(fakeDb());
  await confirm(store);
  store.db.customers = store.db.customers.filter((c) => c.code !== "CUS002");
  const batch = await confirm(store);
  assert.deepEqual(batch.entries.filter((e) => e.status === "IMPORTED").map((e) => e.sourceCode), ["CUS002"]);
  assert.equal(store.db.records.filter((r) => r.sourceKey === "CUS002" && !r.rolledBackAt).length, 1);
  assert.equal(store.db.records.filter((r) => r.sourceKey === "CUS002" && r.rolledBackAt).length, 1);
});

test("Phụ trách khớp người dùng nhưng chưa là thành viên space → để trống + cảnh báo", async () => {
  const store = new MemoryReferenceStore(fakeDb());
  const lines = SAMPLE_LINES.slice(0, 1).map((l) => [...l] as typeof l);
  lines[0][5] = "Người Ngoài";
  const p = await previewReference(store, { spaceId: SPACE, fileName: "x.xlsx", rows: parseReferenceFile("x.xlsx", referenceXlsx(lines)) });
  assert.equal(p.entries[0].status, "NEW");
  assert.match(p.entries[0].warnings.join(), /chưa là thành viên space CRM — để trống/);
});

test("File sai: không phải .xlsx, file hỏng, thiếu tab, thiếu cột bắt buộc → báo rõ lý do", () => {
  const msg = (fn: () => unknown) => { try { fn(); return ""; } catch (e) { assert.ok(e instanceof ActionError); return e.message; } };
  assert.match(msg(() => parseReferenceFile("SALES.csv", Buffer.from("a,b"))), /Cần file Excel \.xlsx/);
  assert.match(msg(() => parseReferenceFile("SALES.xlsx", Buffer.from("không phải excel"))), /Không đọc được file|Không thấy tab/);
  assert.match(msg(() => parseReferenceFile("SALES.xlsx", referenceXlsx(SAMPLE_LINES, { sheetName: "Khách" }))), /Không thấy tab “Customer & Deal Reference”.*“Khách”/);
  const noName = REFERENCE_HEADER.map((h) => (h === "Tên khách hàng" ? "Tên dự án" : h));
  assert.match(msg(() => parseReferenceFile("SALES.xlsx", referenceXlsx(SAMPLE_LINES, { header: noName }))), /thiếu cột bắt buộc: “Tên khách hàng”/);
  assert.deepEqual(parseReferenceFile("SALES.xlsx", referenceXlsx([])), []);
});

test("Báo cáo Excel đối soát: Tổng quan + Đối soát (Mã nguồn ↔ Mã OS, số dòng gộp, kết quả, lý do)", async () => {
  const store = new MemoryReferenceStore(fakeDb());
  const batch = await confirm(store);
  const [overview, detail] = reconcileSheets(batch);
  assert.equal(overview.name, "Tổng quan");
  assert.deepEqual(overview.rows.find((r) => r[0] === "Đã nhập"), ["Đã nhập", 16]);
  assert.deepEqual(detail.rows[0], ["Mã nguồn", "Mã OS", "Tên", "Số dòng gộp", "Dòng trên Sheet", "Kết quả", "Lý do", "Cảnh báo"]);
  assert.deepEqual(detail.rows[1].slice(0, 6), ["CUS001", "CUS001", "Couple TX", 2, "2, 3", "Đã nhập"]);
  assert.equal(detail.rows.length, 17);
});
