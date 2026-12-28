import { test } from "node:test";
import assert from "node:assert/strict";
import type { MyWorkEntry, MyWorkItemEntry, MyWorkSubtaskEntry } from "./my-work-types";
import { blockNamesCustomer } from "./my-work-group-model";
import {
  DEFAULT_V3_PREFS,
  buildV3,
  buildV3Blocks,
  collapseSubtasks,
  isNoDateEntry,
  isV3WaitingEntry,
  matchesV3Search,
  parseV3Prefs,
  v3DayOf,
  v3BrandCell,
  v3RowCount,
  v3StateFromParams,
  writeV3Params,
} from "./my-work-v3-model";
import { planRange } from "./my-work-plan-model";
import { normalizeSearch } from "./my-work-space-model";

// 19/12/2026 10:00 giờ VN (thứ Bảy).
const NOW = new Date("2026-12-19T03:00:00.000Z");
const TODAY = "2026-12-19";
const NO_FILTERS = { priorities: [], workspace: null } as const;

let seq = 0;
function e(over: Partial<MyWorkItemEntry> = {}): MyWorkEntry {
  seq += 1;
  return {
    kind: "item",
    id: `t${seq}`,
    key: `OGS-${seq}`,
    title: `Việc ${seq}`,
    status: "TODO",
    priority: "MEDIUM",
    space: { id: "s1", key: "OGS", name: "OGS" },
    sprint: null,
    deadline: TODAY,
    deadlineTime: null,
    deadlineFromParent: false,
    startDate: null,
    estimate: null,
    spentMinutes: 0,
    upcomingMinutes: 0,
    remainingMinutes: null,
    overrunMinutes: 0,
    nextBlock: null,
    workItemId: `t${seq}`,
    project: null,
    customer: null,
    brand: null,
    assignee: null,
    workspace: "ai_os",
    type: null,
    epic: null,
    checklist: { done: 0, total: 0 },
    ...over,
  } as MyWorkEntry;
}

const ANNA = { id: "uAnna", name: "Anna" };
const BINH = { id: "uBinh", name: "Bình" };

test("Đang chờ = chưa đóng và (Bị chặn HOẶC có Đang chờ) — AC3", () => {
  assert.equal(isV3WaitingEntry(e({ status: "BLOCKED" })), true);
  assert.equal(isV3WaitingEntry(e({ waiting: { userId: null, name: "Khách", what: "Duyệt", followUpDate: null } })), true);
  assert.equal(isV3WaitingEntry(e({ status: "DONE", waiting: { userId: null, name: "Khách", what: "Duyệt", followUpDate: null } })), false);
  assert.equal(isV3WaitingEntry(e({ status: "IN_PROGRESS" })), false);
});

test("Chưa có ngày = chưa đóng, không Ngày làm, không Deadline (Q3)", () => {
  assert.equal(isNoDateEntry(e({ deadline: null })), true);
  assert.equal(isNoDateEntry(e({ deadline: null, startDate: "2026-12-30" })), false);
  assert.equal(isNoDateEntry(e({ deadline: "2026-12-30" })), false);
  assert.equal(isNoDateEntry(e({ deadline: null, status: "DONE" })), false);
});

test("Kỳ: thêm việc chưa xong có Ngày làm trong kỳ; Deadline gốc giữ nguyên — AC4", () => {
  const week = planRange("week", TODAY);
  const planned = e({ deadline: "2027-01-20", startDate: "2026-12-20" });
  assert.equal(v3DayOf(planned, week, "week", TODAY), "2026-12-20");
  assert.equal(planned.deadline, "2027-01-20");
  // Ngày làm cũ (chưa chạy lần dời hôm nay) → coi như hôm nay.
  const old = e({ deadline: null, startDate: "2026-12-01" });
  assert.equal(v3DayOf(old, planRange("day", TODAY), "day", TODAY), TODAY);
  // Việc đã xong không xét Ngày làm.
  assert.equal(v3DayOf(e({ status: "DONE", deadline: "2027-01-20", startDate: TODAY, closedAt: "2026-11-01T03:00:00.000Z" }), week, "week", TODAY), null);
});

test("4 thẻ: Chưa xong / Quá hạn / Đang chờ / Hoàn thành không cộng thành tổng; bỏ Hủy + lưu trữ; tiến độ", () => {
  const entries = [
    e({ status: "TODO", deadline: "2026-12-18" }), // quá hạn (ngày hôm nay vẫn kéo về)
    e({ status: "BLOCKED" }), // đang chờ
    e({ status: "IN_PROGRESS", waiting: { userId: null, name: "A", what: "B", followUpDate: null } }), // đang chờ
    e({ status: "DONE", closedAt: "2026-12-19T02:00:00.000Z" }),
    e({ status: "CANCELLED" }),
    e({ status: "TODO", archived: true }),
    e({ status: "TODO", deadline: null }), // Chưa có ngày
  ];
  const r = buildV3(entries, { view: "day", anchor: TODAY, now: NOW, filters: NO_FILTERS, card: "open" });
  assert.deepEqual(r.counts, { open: 4, overdue: 1, waiting: 2, done: 1 });
  assert.equal(r.dated.length, 4);
  assert.equal(r.noDate.length, 1);
  assert.deepEqual(r.progress, { done: 1, total: 5, percent: 20 });
});

test("Tìm không dấu theo tên, mã, Nhãn hàng, Khách, Dự án", () => {
  const x = e({ title: "Gửi báo giá", key: "TASK-0368", brand: { id: "b", name: "Bibo Kids" }, customer: { id: "c", name: "Công ty Đông Á" }, project: { id: "p", name: "Ra mắt Tết" } });
  for (const q of ["bao gia", "task-0368", "bibo", "dong a", "TET"]) assert.equal(matchesV3Search(x, normalizeSearch(q)), true, q);
  assert.equal(matchesV3Search(x, normalizeSearch("khong co")), false);
});

test("Khối theo PIC: người xem đầu, lọc theo thẻ, khối không còn dòng bỏ; Chưa có ngày luôn cuối", () => {
  const entries = [
    e({ assignee: BINH, status: "DONE", closedAt: "2026-12-19T02:00:00.000Z" }),
    e({ assignee: BINH }),
    e({ assignee: ANNA }),
    e({ assignee: ANNA, status: "DONE", closedAt: "2026-12-19T02:00:00.000Z" }),
    e({ assignee: BINH, deadline: null }),
  ];
  const r = buildV3(entries, { view: "day", anchor: TODAY, now: NOW, filters: NO_FILTERS, card: "open" });
  const blocks = buildV3Blocks(r, "pic", { viewerId: "uAnna", now: NOW });
  assert.deepEqual(blocks.map((b) => b.key), ["pic:uAnna", "pic:uBinh", "noDate"]);
  assert.equal(blocks[0].rows.length, 1);
  assert.equal(blocks[0].done, 1);
  assert.equal(blocks[0].total, 2);
  assert.equal(v3RowCount(blocks), 3);
  // Thẻ Hoàn thành: khối Chưa có ngày không có dòng → bỏ.
  const done = buildV3Blocks({ ...r, card: "done" }, "pic", { viewerId: "uAnna", now: NOW });
  assert.deepEqual(done.map((b) => b.key), ["pic:uAnna", "pic:uBinh"]);
  // Mọi việc: việc đã đóng xuống cuối khối.
  const all = buildV3Blocks({ ...r, card: "all" }, "pic", { viewerId: null, now: NOW });
  const binh = all.find((b) => b.key === "pic:uBinh");
  assert.equal(binh?.rows.at(-1)?.status, "DONE");
});

test("Không nhóm: 1 khối 'all' + khối Chưa có ngày", () => {
  const r = buildV3([e(), e({ deadline: null })], { view: "day", anchor: TODAY, now: NOW, filters: NO_FILTERS, card: "open" });
  assert.deepEqual(buildV3Blocks(r, "none", { viewerId: null, now: NOW }).map((b) => b.kind), ["all", "noDate"]);
});

test("Lưu lựa chọn: URL ?card=&mode= (mặc định không ghi) + trình duyệt", () => {
  assert.deepEqual(parseV3Prefs(null), DEFAULT_V3_PREFS);
  assert.deepEqual(parseV3Prefs({ card: "waiting", mode: "calendar" }), { card: "waiting", mode: "calendar" });
  assert.deepEqual(parseV3Prefs({ card: "x", mode: "kanbanx" }), DEFAULT_V3_PREFS);
  const written = writeV3Params(new URLSearchParams("view=tasks"), { card: "all", mode: "calendar" });
  assert.equal(written.get("card"), "all");
  assert.equal(written.get("mode"), "calendar");
  assert.deepEqual(v3StateFromParams((n) => written.get(n)), { card: "all", mode: "calendar" });
  const back = writeV3Params(written, DEFAULT_V3_PREFS);
  assert.equal(back.has("card"), false);
  assert.equal(back.has("mode"), false);
  assert.equal(back.get("view"), "tasks");
});

// ---------- OGS-345 ----------

const ACME = { id: "cAcme", name: "Công ty Acme", code: "ACME" };
const client = (over: Partial<MyWorkItemEntry> = {}) => e({ workspace: "client", customer: ACME, ...over });
function sub(parent: MyWorkEntry, over: Partial<MyWorkSubtaskEntry> = {}): MyWorkEntry {
  const base = e() as unknown as Record<string, unknown>;
  delete base.type;
  delete base.epic;
  delete base.checklist;
  return {
    ...base,
    kind: "subtask",
    workspace: parent.workspace,
    customer: parent.customer,
    workItemId: parent.id,
    parent: { id: parent.id, key: parent.key, title: parent.title },
    ...over,
  } as MyWorkEntry;
}

test("OGS-345 AC1: ô Brand = Nhãn · Khách; chỉ khách / chỉ nhãn / không có gì; khối mang tên khách không lặp khách (AC2)", () => {
  const brand = { id: "b", name: "Bibo Kids" };
  assert.deepEqual(v3BrandCell({ brand, customer: ACME }, false), { brand: "Bibo Kids", customer: "Công ty Acme", label: "Bibo Kids · Công ty Acme" });
  assert.equal(v3BrandCell({ brand: null, customer: ACME }, false).label, "Công ty Acme");
  assert.equal(v3BrandCell({ brand, customer: null }, false).label, "Bibo Kids");
  assert.equal(v3BrandCell({ brand: null, customer: null }, false).label, null);
  assert.equal(v3BrandCell({ brand, customer: ACME }, true).label, "Bibo Kids");
  assert.equal(v3BrandCell({ brand: null, customer: ACME }, true).label, null);
});

test("OGS-345 AC2: khối nào đã mang tên khách", () => {
  assert.equal(blockNamesCustomer({ kind: "customer", customer: ACME }), true);
  assert.equal(blockNamesCustomer({ kind: "space", customer: ACME }), true); // điện thoại: Khối của 1 khách
  assert.equal(blockNamesCustomer({ kind: "space", customer: null }), false); // khối Khách hàng chung (V3)
  assert.equal(blockNamesCustomer({ kind: "noCustomer", customer: null }), false);
  assert.equal(blockNamesCustomer({ kind: "person", customer: null }), false);
  const r = buildV3([client(), client({ customer: { id: "cB", name: "Bê" } })], { view: "day", anchor: TODAY, now: NOW, filters: NO_FILTERS, card: "open" });
  const byClient = buildV3Blocks(r, "client", { viewerId: null, now: NOW });
  assert.equal(byClient.every((b) => b.hideCustomer), true);
  assert.equal(buildV3Blocks(r, "space", { viewerId: null, now: NOW }).every((b) => !b.hideCustomer), true);
});

test("OGS-345 AC3: việc cha + 3 việc con cùng trong khối Khách hàng → 1 dòng, số khối = 1", () => {
  const parent = client({ title: "Báo giá Acme" });
  const entries = [parent, sub(parent), sub(parent), sub(parent)];
  const r = buildV3(entries, { view: "day", anchor: TODAY, now: NOW, filters: NO_FILTERS, card: "open" });
  const blocks = buildV3Blocks(r, "space", { viewerId: null, now: NOW });
  const clientBlock = blocks.find((b) => b.key === "space:client");
  assert.ok(clientBlock);
  assert.deepEqual(clientBlock.rows, [parent]);
  assert.equal(clientBlock.total, 1);
  assert.equal(clientBlock.parentNote, true);
  assert.equal(v3RowCount(blocks), 1);
  // 4 thẻ số không đổi (vẫn đếm cả việc con).
  assert.equal(r.counts.open, 4);
  // Nhóm khác (PIC) không gom.
  assert.equal(v3RowCount(buildV3Blocks(r, "pic", { viewerId: null, now: NOW })), 4);
});

test("OGS-345 AC4: việc con lẻ (việc cha không trong khối) vẫn hiện và được tính", () => {
  const parentElsewhere = e({ workspace: "ai_os", title: "Việc cha OS" }); // khối OS
  const parentNoDate = client({ deadline: null, title: "Việc cha chưa có ngày" }); // khối Chưa có ngày
  const lone1 = sub(parentElsewhere, { workspace: "client", customer: ACME });
  const lone2 = sub(parentNoDate);
  const other = client();
  const r = buildV3([parentElsewhere, parentNoDate, lone1, lone2, other], { view: "day", anchor: TODAY, now: NOW, filters: NO_FILTERS, card: "open" });
  const blocks = buildV3Blocks(r, "space", { viewerId: null, now: NOW });
  const clientBlock = blocks.find((b) => b.key === "space:client");
  assert.equal(clientBlock?.rows.length, 3);
  assert.equal(clientBlock?.rows.filter((x) => x.kind === "subtask").length, 2);
  assert.equal(blocks.find((b) => b.key === "space:ai_os")?.parentNote, false);
  assert.equal(blocks.find((b) => b.key === "noDate")?.parentNote, false);
});

test("OGS-345: việc cha bị thẻ lọc ẩn → việc con hiện lẻ", () => {
  const parent = client({ status: "DONE", closedAt: "2026-12-19T02:00:00.000Z" });
  const child = sub(parent);
  const r = buildV3([parent, child], { view: "day", anchor: TODAY, now: NOW, filters: NO_FILTERS, card: "open" });
  assert.deepEqual(buildV3Blocks(r, "space", { viewerId: null, now: NOW })[0].rows, [child]);
  assert.deepEqual(buildV3Blocks({ ...r, card: "all" }, "space", { viewerId: null, now: NOW })[0].rows, [parent]);
  assert.deepEqual(collapseSubtasks([child, parent]), [parent]);
});
