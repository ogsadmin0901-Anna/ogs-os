import { test } from "node:test";
import assert from "node:assert/strict";
import type { MyWorkEntry, MyWorkItemEntry, MyWorkSubtaskEntry } from "./my-work-types";
import { blockNamesCustomer } from "./my-work-group-model";
import {
  DEFAULT_V3_PREFS,
  KANBAN_COLUMNS,
  buildV3,
  buildV3Blocks,
  buildV3Kanban,
  kanbanMenuTargets,
  kanbanMoveCheck,
  kanbanNeedsApproval,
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

test("Chưa có ngày = không Ngày làm, không Deadline; việc đã đóng chỉ ở kỳ chứa ngày đóng (OGS-349)", () => {
  const week = planRange("week", TODAY);
  assert.equal(isNoDateEntry(e({ deadline: null })), true);
  assert.equal(isNoDateEntry(e({ deadline: null, startDate: "2026-12-30" })), false);
  assert.equal(isNoDateEntry(e({ deadline: "2026-12-30" })), false);
  assert.equal(isNoDateEntry(e({ deadline: null, status: "DONE" })), false);
  assert.equal(isNoDateEntry(e({ deadline: null, status: "DONE", closedAt: "2026-12-18T03:00:00.000Z" }), week), true);
  assert.equal(isNoDateEntry(e({ deadline: null, status: "DONE", closedAt: "2026-11-18T03:00:00.000Z" }), week), false);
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

test("OGS-350: chấm lịch nhỏ (tháng) cùng luật với lưới — việc tạo từ ô ngày (Hạn trống) có chấm ở Ngày làm", () => {
  const month = planRange("month", TODAY);
  const fromCell = { status: "TODO" as const, deadline: null, startDate: "2026-12-29", closedAt: null };
  assert.equal(v3DayOf(fromCell, month, "month", TODAY), "2026-12-29");
  // Ngày làm cũ → hôm nay (chỉ khi tháng có hôm nay).
  assert.equal(v3DayOf({ ...fromCell, startDate: "2026-11-02" }, month, "month", TODAY), TODAY);
  assert.equal(v3DayOf({ ...fromCell, startDate: "2026-11-02" }, planRange("month", "2027-02-01"), "month", TODAY), null);
  // Có Hạn trong tháng → ngày Hạn (như cũ).
  assert.equal(v3DayOf({ ...fromCell, deadline: "2026-12-30" }, month, "month", TODAY), "2026-12-30");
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
  // OGS-349: khối Chưa có ngày không cộng vào 4 thẻ / tiến độ.
  assert.deepEqual(r.counts, { open: 3, overdue: 1, waiting: 2, done: 1 });
  assert.equal(r.dated.length, 4);
  assert.equal(r.noDate.length, 1);
  assert.deepEqual(r.progress, { done: 1, total: 4, percent: 25 });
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
  // OGS-376: đầu khối đếm việc xong theo dòng đang hiện — thẻ "Chưa xong" ẩn việc xong → 0.
  assert.equal(blocks[0].shownDone, 0);
  assert.equal(v3RowCount(blocks), 3);
  // Thẻ Hoàn thành: khối Chưa có ngày không có dòng → bỏ.
  const done = buildV3Blocks({ ...r, card: "done" }, "pic", { viewerId: "uAnna", now: NOW });
  assert.deepEqual(done.map((b) => b.key), ["pic:uAnna", "pic:uBinh"]);
  // Mọi việc: việc đã đóng xuống cuối khối.
  const all = buildV3Blocks({ ...r, card: "all" }, "pic", { viewerId: null, now: NOW });
  const binh = all.find((b) => b.key === "pic:uBinh");
  assert.equal(binh?.rows.at(-1)?.status, "DONE");
  assert.equal(binh?.shownDone, 1);
});

test("OGS-376: đầu khối đếm theo dòng đang hiện — thẻ Chưa xong: 4 việc chưa xong, 4 việc xong bị ẩn → 4 dòng, 0 xong", () => {
  const closed = { status: "DONE" as const, closedAt: "2026-12-19T02:00:00.000Z" };
  const entries = [
    ...Array.from({ length: 4 }, () => e({ assignee: ANNA, deadline: null })),
    ...Array.from({ length: 4 }, () => e({ assignee: ANNA, deadline: null, ...closed })),
  ];
  const r = buildV3(entries, { view: "day", anchor: TODAY, now: NOW, filters: NO_FILTERS, card: "open" });
  const [noDate] = buildV3Blocks(r, "pic", { viewerId: "uAnna", now: NOW });
  assert.deepEqual([noDate.kind, noDate.rows.length, noDate.shownDone], ["noDate", 4, 0]);
  const [all] = buildV3Blocks({ ...r, card: "all" }, "pic", { viewerId: "uAnna", now: NOW });
  assert.deepEqual([all.rows.length, all.shownDone], [8, 4]);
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

// ---------- OGS-349 ----------

const MONTH = "2026-12-01";

test("OGS-349 AC5: tiến độ = Xong ÷ việc có Ngày làm hoặc Deadline trong kỳ; 4 thẻ không cộng việc chưa có ngày (ca 19/50)", () => {
  const dated = [
    ...Array.from({ length: 4 }, () => e({ status: "DONE", deadline: "2026-12-10", closedAt: "2026-12-10T03:00:00.000Z" })),
    ...Array.from({ length: 6 }, () => e({ deadline: "2026-12-22" })),
  ];
  const noDate = [
    ...Array.from({ length: 15 }, () => e({ deadline: null })),
    // Đã xong, không ngày (Q3 = B): ở khối Chưa có ngày, không vào thẻ Hoàn thành / tiến độ.
    ...Array.from({ length: 5 }, () => e({ deadline: null, status: "DONE", closedAt: "2026-12-12T03:00:00.000Z" })),
  ];
  const r = buildV3([...dated, ...noDate], { view: "month", anchor: MONTH, now: NOW, filters: NO_FILTERS, card: "open" });
  assert.equal(r.dated.length, 10);
  assert.equal(r.noDate.length, 20);
  assert.deepEqual(r.progress, { done: 4, total: 10, percent: 40 });
  assert.deepEqual(r.counts, { open: 6, overdue: 0, waiting: 0, done: 4 });
  // Khối Chưa có ngày vẫn hiện (cuối), đếm "xong" riêng của khối.
  const blocks = buildV3Blocks({ ...r, card: "all" }, "pic", { viewerId: null, now: NOW });
  const last = blocks.at(-1);
  assert.equal(last?.kind, "noDate");
  assert.equal(last?.done, 5);
});

test("OGS-349 AC7: việc mở có Ngày làm cũ hiện ở Tuần / Tháng có hôm nay; thẻ Hoàn thành xếp theo ngày đóng", () => {
  const old = e({ deadline: null, startDate: "2026-11-02" });
  const r = buildV3([old], { view: "month", anchor: MONTH, now: NOW, filters: NO_FILTERS, card: "open" });
  assert.deepEqual(r.dated, [old]);
  assert.equal(r.days.get(old), TODAY);
  const w = buildV3([old], { view: "week", anchor: TODAY, now: NOW, filters: NO_FILTERS, card: "open" });
  assert.deepEqual(w.dated, [old]);
  // Tháng khác (không có hôm nay) → không hiện.
  assert.equal(buildV3([old], { view: "month", anchor: "2027-01-01", now: NOW, filters: NO_FILTERS, card: "open" }).dated.length, 0);
  const a = e({ status: "DONE", deadline: "2026-12-05", closedAt: "2026-12-06T03:00:00.000Z", assignee: ANNA });
  const b = e({ status: "DONE", deadline: "2026-12-20", closedAt: "2026-12-18T03:00:00.000Z", assignee: ANNA });
  const c = e({ status: "DONE", deadline: "2026-12-01", closedAt: "2026-12-12T03:00:00.000Z", assignee: ANNA });
  const done = buildV3([a, b, c], { view: "month", anchor: MONTH, now: NOW, filters: NO_FILTERS, card: "done" });
  assert.deepEqual(buildV3Blocks(done, "pic", { viewerId: "uAnna", now: NOW })[0].rows, [b, c, a]);
});

test("OGS-349 AC4: Của tôi có việc nhiều PIC → mỗi PIC 1 khối (người xem đầu), Chưa có ngày cuối — kể cả việc chỉ có Ngày làm cũ", () => {
  const CHI = { id: "uChi", name: "Chi" };
  const entries = [
    e({ assignee: CHI, deadline: null, startDate: "2026-12-02" }),
    e({ assignee: BINH, deadline: "2026-12-28" }),
    e({ assignee: ANNA, deadline: null, startDate: "2026-11-20" }),
    e({ assignee: ANNA, deadline: null }),
    e({ assignee: BINH, deadline: null }),
  ];
  const r = buildV3(entries, { view: "month", anchor: MONTH, now: NOW, filters: NO_FILTERS, card: "open" });
  const blocks = buildV3Blocks(r, "pic", { viewerId: "uAnna", now: NOW });
  assert.deepEqual(blocks.map((x) => x.key), ["pic:uAnna", "pic:uBinh", "pic:uChi", "noDate"]);
  assert.deepEqual(blocks.map((x) => x.rows.length), [1, 1, 1, 2]);
});

test("OGS-349 AC1: Kanban 5 cột đúng thứ tự, không có việc Hủy; cùng tập việc với Danh sách (gồm Chưa có ngày)", () => {
  assert.deepEqual([...KANBAN_COLUMNS], ["TODO", "IN_PROGRESS", "BLOCKED", "IN_REVIEW", "DONE"]);
  const entries = [
    e({ status: "TODO" }),
    e({ status: "IN_PROGRESS", waiting: { userId: null, name: "Khách", what: null, followUpDate: null } }),
    e({ status: "BLOCKED" }),
    e({ status: "IN_REVIEW" }),
    e({ status: "DONE", closedAt: "2026-12-19T02:00:00.000Z" }),
    e({ status: "CANCELLED" }),
    e({ status: "TODO", deadline: null }),
  ];
  const r = buildV3(entries, { view: "day", anchor: TODAY, now: NOW, filters: NO_FILTERS, card: "all" });
  const cols = buildV3Kanban(r, NOW);
  assert.deepEqual(cols.map((c) => c.status), [...KANBAN_COLUMNS]);
  assert.deepEqual(cols.map((c) => c.entries.length), [2, 1, 1, 1, 1]);
  // Việc "Đang chờ" ở cột trạng thái thật (Đang làm), không ở Waiting.
  assert.equal(cols[1].entries[0].waiting?.name, "Khách");
  // AC3: việc Bị chặn ở cột Waiting và được đếm vào thẻ Đang chờ.
  assert.equal(cols[2].entries[0].status, "BLOCKED");
  assert.equal(r.counts.waiting, 2);
  // Thẻ Chưa xong (mặc định): cột Done trống — đúng như Danh sách.
  const open = buildV3Kanban({ ...r, card: "open" }, NOW);
  assert.equal(open[4].entries.length, 0);
  assert.equal(open.reduce((n, c) => n + c.entries.length, 0), v3RowCount(buildV3Blocks({ ...r, card: "open" }, "pic", { viewerId: null, now: NOW })));
});

test("OGS-349 AC2 / AC3: luật kéo thả", () => {
  const item = { kind: "item" as const, status: "IN_PROGRESS" as const };
  assert.deepEqual(kanbanMoveCheck(item, "IN_PROGRESS"), { kind: "same" });
  assert.deepEqual(kanbanMoveCheck(item, "DONE"), { kind: "ok" });
  assert.deepEqual(kanbanMoveCheck(item, "BLOCKED"), { kind: "reason" });
  assert.deepEqual(kanbanMoveCheck({ ...item, needsApproval: true }, "DONE"), { kind: "denied", reason: "needsApproval" });
  assert.deepEqual(kanbanMoveCheck({ ...item, needsApproval: true }, "IN_REVIEW"), { kind: "ok" });
  assert.deepEqual(kanbanMoveCheck({ kind: "item", status: "IN_REVIEW" }, "DONE"), { kind: "denied", reason: "needsApproval" });
  assert.deepEqual(kanbanMoveCheck({ kind: "subtask", status: "TODO" }, "BLOCKED"), { kind: "denied", reason: "subtaskStatus" });
  assert.deepEqual(kanbanMoveCheck({ kind: "subtask", status: "TODO" }, "DONE"), { kind: "ok" });
  assert.deepEqual(kanbanMenuTargets({ kind: "item", status: "TODO", needsApproval: true }), ["IN_PROGRESS", "BLOCKED", "IN_REVIEW"]);
  assert.deepEqual(kanbanMenuTargets({ kind: "subtask", status: "IN_PROGRESS" }), ["TODO", "DONE"]);
});

test("OGS-349: việc cần duyệt = có Người duyệt / HR & FIN / Người duyệt mốc hoặc đang Chờ duyệt; việc của Agent không", () => {
  assert.equal(kanbanNeedsApproval({ status: "TODO" }), false);
  assert.equal(kanbanNeedsApproval({ status: "TODO", reviewerId: "u1" }), true);
  assert.equal(kanbanNeedsApproval({ status: "TODO", hrFin: true }), true);
  assert.equal(kanbanNeedsApproval({ status: "TODO", approverId: "u1" }), true);
  assert.equal(kanbanNeedsApproval({ status: "TODO", reviewerId: "u1", assigneeIsAgent: true }), false);
  assert.equal(kanbanNeedsApproval({ status: "IN_REVIEW", assigneeIsAgent: true }), true);
});

test("OGS-349 AC6: tick Done → thẻ, tiến độ, Danh sách, Kanban cùng đổi; Deadline gốc giữ nguyên", () => {
  const x = e({ deadline: "2026-12-22", startDate: "2026-12-10" });
  const y = e({ deadline: "2026-12-23" });
  const before = buildV3([x, y], { view: "month", anchor: MONTH, now: NOW, filters: NO_FILTERS, card: "all" });
  assert.deepEqual(before.progress, { done: 0, total: 2, percent: 0 });
  const ticked = { ...x, status: "DONE" as const, closedAt: NOW.toISOString() };
  const after = buildV3([ticked, y], { view: "month", anchor: MONTH, now: NOW, filters: NO_FILTERS, card: "all" });
  assert.deepEqual(after.progress, { done: 1, total: 2, percent: 50 });
  assert.deepEqual(after.counts, { open: 1, overdue: 0, waiting: 0, done: 1 });
  assert.equal(after.days.get(ticked), "2026-12-22");
  assert.equal(ticked.deadline, "2026-12-22");
  assert.deepEqual(buildV3Kanban(after, NOW)[4].entries, [ticked]);
});

test("OGS-342: danh sách đặt sẵn (link Lọc từ CEO) — không theo kỳ, việc không hạn vào Chưa có ngày, bộ lọc vẫn áp", () => {
  const far = e({ deadline: "2026-03-01", status: "DONE" });
  const old = e({ deadline: "2026-01-05", status: "IN_PROGRESS" });
  const none = e({ deadline: null, status: "BLOCKED" });
  const archived = e({ deadline: "2026-12-30", archived: true });
  const all = [far, old, none, archived];
  const pinned = buildV3(all, { view: "day", anchor: TODAY, now: NOW, filters: NO_FILTERS, card: "all", pinned: true });
  assert.deepEqual(pinned.dated.map((x) => x.id), [far.id, old.id, archived.id]);
  assert.deepEqual(pinned.noDate.map((x) => x.id), [none.id]);
  assert.equal(pinned.days.get(far), "2026-03-01");
  // Trang thường (không đặt sẵn): việc hạn tháng 3 không thuộc Ngày hôm nay.
  const normal = buildV3(all, { view: "day", anchor: TODAY, now: NOW, filters: NO_FILTERS, card: "all" });
  assert.ok(!normal.dated.includes(far));
  // Bộ lọc của trang vẫn áp lên danh sách đặt sẵn.
  const p0 = buildV3(all, { view: "day", anchor: TODAY, now: NOW, filters: { priorities: ["P0"], workspace: null }, card: "all", pinned: true });
  assert.equal(p0.dated.length + p0.noDate.length, 0);
});
