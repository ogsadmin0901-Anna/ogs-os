import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHANGED,
  confirmProjects,
  previewProjects,
  ProjectImportError,
  type ProjectImportStore,
  type ProjectImportTx,
} from "@/lib/import/project-import";
import type { ProjectImportContext } from "@/lib/import/project-import-model";
import { PROJECT_ERROR_LINES, referenceXlsx, SAMPLE_LINES, SAMPLE_SERVICES, sampleCustomers } from "@/lib/import/project-import-fixtures";
import { nextCodeText, type ProjectImportSummary } from "@/lib/import/project-import-view";
import type { EntityType } from "@/lib/import/types";

// OGS-112 — luồng màn Nhập dự án trên kho giả trong bộ nhớ (dữ liệu GIẢ): xem trước không ghi gì · có Lỗi → không ghi gì · bấm Nhập
// ghi 1 transaction (dự án + liên kết khách, không khách / deal mới) · đối soát 21/21 · bộ đếm PRJ · nhập lại bị chặn · lỗi giữa chừng
// không để lại gì. Kiểm trên Postgres thật: project-import.db.test.ts.

interface Project { id: string; projectCode: string; name: string; isInternal: boolean; ownerId: string | null; serviceCategoryId: string | null; customerIds: string[] }

interface State {
  projects: Project[];
  customers: { id: string; code: string; name: string }[];
  batches: { id: string; code: string; summary: ProjectImportSummary | null }[];
  records: { batchId: string; code: string; entityType: EntityType; entityId: string }[];
  counter: number;
}

const copy = (s: State): State => JSON.parse(JSON.stringify(s));
const CRM = { id: "crm1", label: "CRM – Khách hàng" };

function initialState(projects: Project[] = []): State {
  return {
    projects,
    customers: sampleCustomers().map((c, i) => ({ id: `c${i + 1}`, ...c })),
    batches: [],
    records: [],
    counter: projects.length,
  };
}

class MemoryProjectStore implements ProjectImportStore {
  /** Ném lỗi ở lần tạo dự án thứ n (giả lỗi giữa transaction). */
  failAt: number | null = null;
  /** Đọc lại trả sai dịch vụ (giả DB ghi lệch). */
  corruptReadBack = false;
  users: ProjectImportContext["users"] = [{ id: "u-tt", username: "trang.nguyen", name: "Nguyễn Thu Trang", isMember: true }];
  constructor(public state: State) {}

  private ctxOf(s: State): ProjectImportContext {
    return {
      crmSpace: CRM,
      projects: s.projects.map(({ id, projectCode, name, isInternal }) => ({ id, projectCode, name, isInternal })),
      customers: s.customers.map((c) => ({ ...c })),
      services: SAMPLE_SERVICES.map((name, i) => ({ id: `s${i + 1}`, name, active: true })),
      users: this.users,
    };
  }

  async readContext(): Promise<ProjectImportContext> {
    return this.ctxOf(this.state);
  }

  async transaction<T>(fn: (tx: ProjectImportTx) => Promise<T>): Promise<T> {
    const d = copy(this.state);
    let n = 0;
    const tx: ProjectImportTx = {
      lockAndReadContext: async () => this.ctxOf(d),
      createBatch: async () => {
        const b = { id: `b${d.batches.length + 1}`, code: `IMP-20261210-00${d.batches.length + 1}`, summary: null };
        d.batches.push(b);
        return { id: b.id, code: b.code };
      },
      retireDeadRecords: async () => {},
      createProject: async (p) => {
        n++;
        if (this.failAt === n) throw new Error("DB lỗi giả");
        if (d.projects.some((x) => x.projectCode === p.projectCode)) throw new Error("trùng mã (unique)");
        const id = `p-new-${n}`;
        d.projects.push({ id, projectCode: p.projectCode, name: p.name, isInternal: false, ownerId: p.ownerId, serviceCategoryId: p.serviceCategoryId, customerIds: [p.customerId] });
        return id;
      },
      addRecords: async (batchId, _spaceId, recs) => { for (const r of recs) d.records.push({ batchId, ...r }); },
      sealRecords: async () => {},
      readBack: async (ids) =>
        d.projects.filter((p) => ids.includes(p.id)).map((p) => ({
          projectCode: p.projectCode, ownerId: p.ownerId, customerIds: p.customerIds,
          serviceCategoryId: this.corruptReadBack ? "s-sai" : p.serviceCategoryId,
        })),
      raiseProjectCounter: async (_spaceId, value) => (d.counter = Math.max(d.counter, value)),
      finishBatch: async (batchId, summary) => { d.batches.find((b) => b.id === batchId)!.summary = summary; },
    };
    const out = await fn(tx);
    this.state = d; // commit
    return out;
  }
}

const SPACE = "space-ogs";
const file = referenceXlsx(SAMPLE_LINES);

async function previewOf(store: MemoryProjectStore, buf: Uint8Array = file) {
  const r = await previewProjects(store, { spaceId: SPACE, crmSpaceId: CRM.id, fileName: "SALES.xlsx", buf });
  assert.ok(r.ok);
  return r.preview;
}

async function confirm(store: MemoryProjectStore, buf: Uint8Array = file) {
  const p = await previewOf(store, buf);
  return confirmProjects(store, {
    spaceId: SPACE, crmSpaceId: CRM.id, fileName: "SALES.xlsx", buf, expectedFileHash: p.fileHash, expectedPlanHash: p.planHash,
    confirmedById: "admin", confirmedByName: "Admin", now: new Date("2026-12-10T03:00:00Z"),
  });
}

async function rejects(p: Promise<unknown>, key: string) {
  await assert.rejects(p, (err: unknown) => err instanceof ProjectImportError && err.issue.key === key);
}

const INTERNAL: Project = { id: "p-int", projectCode: "PRJ001", name: "OGS AI OS", isInternal: true, ownerId: null, serviceCategoryId: null, customerIds: [] };

test("AC1: space đích đã có PRJ001 → xem trước báo xung đột PRJ001, bấm Nhập bị chặn, không ghi gì", async () => {
  const store = new MemoryProjectStore(initialState([INTERNAL]));
  const before = copy(store.state);
  const p = await previewOf(store);
  assert.equal(p.totals.error, 1);
  assert.equal(p.entries[0].projectCode, "PRJ001");
  assert.equal(p.entries[0].reasons[0].key, "project.codeExistsInternal");
  assert.deepEqual(store.state, before, "xem trước không ghi gì");
  await rejects(confirm(store), "step2.blocked");
  assert.deepEqual(store.state, before, "bấm Nhập khi có lỗi không ghi gì");
});

test("AC2 + AC3: mẫu không xung đột → 21 dự án PRJ001–PRJ021, đúng khách / dịch vụ / PIC, đối soát 21/21, bộ đếm 21 → kế tiếp PRJ022", async () => {
  const other: Project = { id: "p-cu", projectCode: "PRJ900", name: "Dự án cũ", isInternal: false, ownerId: null, serviceCategoryId: null, customerIds: [] };
  const store = new MemoryProjectStore(initialState([other]));
  store.state.counter = 5; // bộ đếm thấp hơn số lớn nhất sẽ nhập
  const customersBefore = copy(store.state).customers;
  const r = await confirm(store);
  assert.equal(r.created, 21);
  assert.deepEqual(r.reconcile, { expected: 21, matched: 21 });
  assert.equal(r.counterAfter, 21);
  assert.equal(nextCodeText(store.state.counter), "PRJ022");

  const created = store.state.projects.filter((p) => p.id.startsWith("p-new"));
  assert.deepEqual(created.map((p) => p.projectCode), SAMPLE_LINES.map((l) => l[1]));
  const custByCode = new Map(store.state.customers.map((c) => [c.code, c.id]));
  for (const [i, p] of created.entries()) {
    const l = SAMPLE_LINES[i];
    assert.deepEqual(p.customerIds, [custByCode.get(l[0])]);
    assert.equal(p.serviceCategoryId, `s${SAMPLE_SERVICES.indexOf(l[4] as (typeof SAMPLE_SERVICES)[number]) + 1}`);
    assert.equal(p.ownerId, "u-tt");
    assert.equal(p.name, `${l[2]} – ${l[4]}`);
  }
  // Bản ghi cũ còn nguyên, không sinh khách mới.
  assert.deepEqual(store.state.projects.find((p) => p.id === "p-cu"), other);
  assert.deepEqual(store.state.customers, customersBefore);
  // Liên kết hoàn tác: mỗi dự án 2 dòng (dự án + liên kết khách–dự án).
  assert.equal(store.state.records.length, 42);
  assert.deepEqual([...new Set(store.state.records.map((x) => x.entityType))].sort(), ["PROJECT", "PROJECT_CUSTOMER"]);
  const summary = store.state.batches[0].summary!;
  assert.equal(summary.kind, "PROJECTS_SALES");
  assert.deepEqual(summary.reconcile, { expected: 21, matched: 21 });
  assert.equal(summary.entries.length, 21);
  assert.deepEqual(summary.crmSpace, CRM);
});

test("AC3: bộ đếm đang cao hơn số vừa nhập → giữ nguyên (không hạ)", async () => {
  const store = new MemoryProjectStore(initialState());
  store.state.counter = 40;
  const r = await confirm(store);
  assert.equal(r.counterAfter, 40);
});

test("AC4: nhập lại cùng file → xem trước báo trùng mọi dòng, bấm Nhập bị chặn, không ghi thêm", async () => {
  const store = new MemoryProjectStore(initialState());
  await confirm(store);
  const after = copy(store.state);
  const p = await previewOf(store);
  assert.deepEqual(p.totals, { rows: 21, create: 0, error: 21 });
  await rejects(confirm(store), "step2.blocked");
  assert.deepEqual(store.state, after);
});

test("AC4: file có lỗi ở bất kỳ dòng nào → cả lô không ghi", async () => {
  const store = new MemoryProjectStore(initialState());
  const before = copy(store.state);
  await rejects(confirm(store, referenceXlsx(PROJECT_ERROR_LINES)), "step2.blocked");
  assert.deepEqual(store.state, before);
});

test("AC5: PIC chưa là thành viên space đích → xem trước Lỗi, bấm Nhập bị chặn", async () => {
  const store = new MemoryProjectStore(initialState());
  store.users = [{ ...store.users[0], isMember: false }];
  const p = await previewOf(store);
  assert.equal(p.totals.error, 21);
  await rejects(confirm(store), "step2.blocked");
  assert.equal(store.state.projects.length, 0);
});

test("OS đổi giữa xem trước và bấm Nhập (có người tạo PRJ005) → Kết quả đã thay đổi, không ghi gì", async () => {
  const store = new MemoryProjectStore(initialState());
  const p = await previewOf(store);
  store.state.projects.push({ ...INTERNAL, id: "p-x", projectCode: "PRJ005", isInternal: false });
  const before = copy(store.state);
  await assert.rejects(
    confirmProjects(store, {
      spaceId: SPACE, crmSpaceId: CRM.id, fileName: "SALES.xlsx", buf: file, expectedFileHash: p.fileHash, expectedPlanHash: p.planHash,
      confirmedById: "admin", confirmedByName: "Admin", now: new Date(),
    }),
    (err: unknown) => err instanceof ProjectImportError && err.issue.key === CHANGED.key,
  );
  assert.deepEqual(store.state, before);
});

test("file đổi giữa 2 bước → Kết quả đã thay đổi", async () => {
  const store = new MemoryProjectStore(initialState());
  const p = await previewOf(store);
  const other = referenceXlsx(SAMPLE_LINES.slice(0, 20));
  await rejects(
    confirmProjects(store, {
      spaceId: SPACE, crmSpaceId: CRM.id, fileName: "SALES.xlsx", buf: other, expectedFileHash: p.fileHash, expectedPlanHash: p.planHash,
      confirmedById: "admin", confirmedByName: "Admin", now: new Date(),
    }),
    "step2.changed",
  );
});

test("lỗi giữa transaction (dự án thứ 10) → không dự án, không lô, bộ đếm không đổi", async () => {
  const store = new MemoryProjectStore(initialState());
  store.failAt = 10;
  const before = copy(store.state);
  await assert.rejects(confirm(store), /DB lỗi giả/);
  assert.deepEqual(store.state, before);
});

test("đọc lại sau khi ghi lệch kế hoạch → huỷ cả lô", async () => {
  const store = new MemoryProjectStore(initialState());
  store.corruptReadBack = true;
  const before = copy(store.state);
  await rejects(confirm(store), "step2.reconcileFailed");
  assert.deepEqual(store.state, before);
});
