import { test } from "node:test";
import assert from "node:assert/strict";
import type { MyWorkEntry, MyWorkItemEntry } from "@/lib/my-work-types";
import {
  DEFAULT_PLAN_FILTERS,
  buildPlan,
  cellPreview,
  groupByDay,
  isOverdueEntry,
  mergePlanState,
  monthGrid,
  parsePlanApiQuery,
  parsePlanPrefs,
  planApiDto,
  planCellCounts,
  planCounts,
  planDayOf,
  planFacetKeep,
  planPrefsToSave,
  isPlanPriorityOn,
  togglePlanPriority,
  planLoadOf,
  planRange,
  planRangeShortTitle,
  planProgress,
  planStateFromParams,
  rangeInstants,
  shiftAnchor,
  spaceCountOf,
  spaceCounts,
  writePlanParams,
  type PlanFilters,
} from "./my-work-plan-model";
import { upcomingDeadlines } from "@/components/my-tasks/my-work-cards-model";

/** Thời điểm theo giờ VN. */
const vn = (local: string) => new Date(`${local}+07:00`);

let seq = 0;
function entry(over: Partial<MyWorkItemEntry> = {}): MyWorkItemEntry {
  seq += 1;
  return {
    kind: "item",
    id: `w${seq}`,
    key: `OGS-${seq}`,
    title: `Việc ${seq}`,
    status: "TODO",
    priority: "MEDIUM",
    type: null,
    space: { id: "s1", key: "OGS", name: "OGS" },
    sprint: null,
    epic: null,
    project: null,
    customer: null,
    assignee: null,
    workspace: "client",
    closedAt: null,
    deadline: null,
    deadlineTime: null,
    deadlineFromParent: false,
    checklist: { done: 0, total: 0 },
    estimate: null,
    spentMinutes: 0,
    upcomingMinutes: 0,
    remainingMinutes: null,
    overrunMinutes: 0,
    nextBlock: null,
    workItemId: `w${seq}`,
    ...over,
  };
}

// ---------- Khoảng ngày ----------

test("planRange: Ngày 1 ngày · Tuần T2 → CN · Tháng ngày 1 → cuối tháng", () => {
  assert.deepEqual(planRange("day", "2026-12-19"), { start: "2026-12-19", end: "2026-12-19" });
  // 19/12/2026 là Thứ 7 → tuần 14/12 (T2) – 20/12 (CN).
  assert.deepEqual(planRange("week", "2026-12-19"), { start: "2026-12-14", end: "2026-12-20" });
  assert.deepEqual(planRange("week", "2026-12-20"), { start: "2026-12-14", end: "2026-12-20" });
  assert.deepEqual(planRange("month", "2026-12-19"), { start: "2026-12-01", end: "2026-12-31" });
  assert.deepEqual(planRange("month", "2028-02-10"), { start: "2028-02-01", end: "2028-02-29" });
});

test("shiftAnchor: khoảng trước / sau", () => {
  assert.equal(shiftAnchor("day", "2026-12-31", 1), "2027-01-01");
  assert.equal(shiftAnchor("week", "2026-12-19", -1), "2026-12-07");
  assert.equal(shiftAnchor("week", "2026-12-19", 1), "2026-12-21");
  assert.equal(shiftAnchor("month", "2026-12-19", 1), "2027-01-01");
  assert.equal(shiftAnchor("month", "2026-03-31", -1), "2026-02-01");
});

test("monthGrid: đủ tuần T2 → CN chứa cả tháng", () => {
  const grid = monthGrid("2026-12-19");
  assert.equal(grid.length, 35);
  assert.equal(grid[0], "2026-11-30");
  assert.equal(grid[34], "2027-01-03");
  // Tháng 2/2027 bắt đầu T2, 28 ngày → đúng 4 hàng.
  assert.equal(monthGrid("2027-02-10").length, 28);
});

test("rangeInstants: [00:00 ngày đầu, 00:00 sau ngày cuối) giờ VN", () => {
  const { from, to } = rangeInstants(planRange("week", "2026-12-19"));
  assert.equal(from.toISOString(), "2026-12-13T17:00:00.000Z");
  assert.equal(to.toISOString(), "2026-12-20T17:00:00.000Z");
});

// ---------- Quá hạn theo giờ VN ----------

test("Quá hạn: hạn chỉ có ngày → quá hạn từ 00:00 (VN) hôm sau", () => {
  const e = entry({ deadline: "2026-12-19" });
  assert.equal(isOverdueEntry(e, vn("2026-12-19T23:59:59")), false);
  assert.equal(isOverdueEntry(e, vn("2026-12-20T00:00:00")), true);
  // 23:30 UTC ngày 19 = 06:30 VN ngày 20 → đã quá hạn (không tính theo giờ máy chủ UTC).
  assert.equal(isOverdueEntry(e, new Date("2026-12-19T23:30:00Z")), true);
  assert.equal(isOverdueEntry(e, new Date("2026-12-19T16:30:00Z")), false);
});

test("Quá hạn: hạn có giờ (OGS-152) → so đúng giờ VN", () => {
  const e = entry({ deadline: "2026-12-19", deadlineTime: "14:00" });
  assert.equal(isOverdueEntry(e, vn("2026-12-19T13:59:00")), false);
  assert.equal(isOverdueEntry(e, vn("2026-12-19T14:00:00")), false);
  assert.equal(isOverdueEntry(e, vn("2026-12-19T14:00:01")), true);
});

test("Quá hạn là cờ: việc đã đóng / chưa có hạn không quá hạn; trạng thái gốc giữ nguyên", () => {
  const now = vn("2026-12-25T09:00:00");
  assert.equal(isOverdueEntry(entry({ deadline: "2026-12-01", status: "DONE" }), now), false);
  assert.equal(isOverdueEntry(entry({ deadline: "2026-12-01", status: "CANCELLED" }), now), false);
  assert.equal(isOverdueEntry(entry({ deadline: null }), now), false);
  const blocked = entry({ deadline: "2026-12-01", status: "BLOCKED" });
  assert.equal(isOverdueEntry(blocked, now), true);
  assert.equal(blocked.status, "BLOCKED");
});

// ---------- Thuộc khoảng + đếm ----------

test("planDayOf: hạn trong khoảng · đã đóng theo ngày hoàn thành · Ngày hôm nay kéo việc quá hạn", () => {
  const week = planRange("week", "2026-12-19");
  const today = "2026-12-19";
  assert.equal(planDayOf(entry({ deadline: "2026-12-16" }), week, "week", today), "2026-12-16");
  assert.equal(planDayOf(entry({ deadline: "2026-12-10" }), week, "week", today), null);
  // Đóng ngoài khoảng theo hạn nhưng hoàn thành trong khoảng (giờ VN: 18/12 23:30 UTC = 19/12 06:30 VN).
  const late = entry({ deadline: "2026-12-01", status: "DONE", closedAt: "2026-12-18T23:30:00.000Z" });
  assert.equal(planDayOf(late, week, "week", today), "2026-12-19");
  // Đóng, không có hạn, hoàn thành ngoài khoảng → không thuộc.
  assert.equal(planDayOf(entry({ status: "DONE", closedAt: "2026-12-01T03:00:00.000Z" }), week, "week", today), null);
  // Ngày của hôm nay: việc chưa đóng hạn trước hôm nay vào Ngày hôm nay; Ngày khác thì không.
  const old = entry({ deadline: "2026-12-10" });
  assert.equal(planDayOf(old, planRange("day", today), "day", today), today);
  assert.equal(planDayOf(old, planRange("day", "2026-12-18"), "day", today), null);
  // Việc đã đóng hạn trước hôm nay không bị kéo vào Ngày hôm nay.
  assert.equal(planDayOf(entry({ deadline: "2026-12-10", status: "DONE", closedAt: null }), planRange("day", today), "day", today), null);
});

test("planCounts (OGS-270): Tất cả không gồm Đã hủy (ô riêng), Hoàn thành chỉ DONE; Quá hạn nằm trong Chưa xong", () => {
  const now = vn("2026-12-19T10:00:00");
  const counts = planCounts(
    [
      entry({ deadline: "2026-12-18" }), // chưa xong, quá hạn
      entry({ deadline: "2026-12-19", deadlineTime: "09:00" }), // chưa xong, quá hạn theo giờ
      entry({ deadline: "2026-12-19" }), // chưa xong
      entry({ deadline: "2026-12-17", status: "DONE", closedAt: "2026-12-17T02:00:00Z" }),
      entry({ deadline: "2026-12-16", status: "CANCELLED", closedAt: "2026-12-16T02:00:00Z" }),
    ],
    now,
  );
  assert.deepEqual(counts, { all: 4, open: 3, done: 1, overdue: 2, cancelled: 1, archived: 0 });
});

function weekFixture() {
  return [
    entry({ deadline: "2026-12-15", priority: "HIGH", workspace: "client" }), // P1 client, quá hạn
    entry({ deadline: "2026-12-19", priority: "HIGH", workspace: "client" }), // P1 client
    entry({ deadline: "2026-12-20", priority: "HIGH", workspace: "people" }), // P1 people
    entry({ deadline: "2026-12-16", priority: "CRITICAL", workspace: "client" }), // P0 client, quá hạn
    entry({ deadline: "2026-12-17", priority: "HIGH", workspace: "client", status: "DONE", closedAt: "2026-12-17T03:00:00Z" }),
    entry({ deadline: "2026-12-18", priority: "LOW", workspace: "client", status: "IN_REVIEW" }), // Thấp, quá hạn
    entry({ deadline: "2026-12-30", priority: "HIGH", workspace: "client" }), // ngoài tuần
    entry({ deadline: null, priority: "HIGH", workspace: "client" }), // chưa có hạn
  ];
}

test("buildPlan Tuần: đếm theo khoảng, ô trạng thái chỉ lọc danh sách", () => {
  const now = vn("2026-12-19T10:00:00");
  const all = buildPlan(weekFixture(), { view: "week", anchor: "2026-12-19", filters: DEFAULT_PLAN_FILTERS, now });
  assert.deepEqual(all.counts, { all: 6, open: 5, done: 1, overdue: 3, cancelled: 0, archived: 0 });
  assert.deepEqual(all.progress, { done: 1, total: 6, percent: 16 });
  assert.equal(all.entries.length, 6);
  assert.deepEqual(all.noDeadline, [], "Tuần không có nhóm Chưa có hạn");

  const overdue = buildPlan(weekFixture(), { view: "week", anchor: "2026-12-19", filters: { ...DEFAULT_PLAN_FILTERS, status: "overdue" }, now });
  assert.equal(overdue.entries.length, 3);
  assert.deepEqual(overdue.counts, all.counts, "số đếm không đổi theo ô đang chọn");
  // Việc quá hạn vẫn giữ trạng thái gốc (IN_REVIEW).
  assert.ok(overdue.entries.some((e) => e.status === "IN_REVIEW"));

  const done = buildPlan(weekFixture(), { view: "week", anchor: "2026-12-19", filters: { ...DEFAULT_PLAN_FILTERS, status: "done" }, now });
  assert.equal(done.entries.length, 1);
  assert.equal(done.entries[0].status, "DONE");
});

test("buildPlan: ô lọc + P1 + 1 Không gian → chỉ việc khớp cả 3; số đếm + tiến độ theo ưu tiên / Không gian", () => {
  const now = vn("2026-12-19T10:00:00");
  const filters: PlanFilters = { status: "open", priorities: ["P1"], workspace: "client" };
  const plan = buildPlan(weekFixture(), { view: "week", anchor: "2026-12-19", filters, now });
  assert.deepEqual(plan.counts, { all: 3, open: 2, done: 1, overdue: 1, cancelled: 0, archived: 0 });
  assert.deepEqual(plan.progress, { done: 1, total: 3, percent: 33 });
  assert.equal(plan.entries.length, 2);
  for (const e of plan.entries) {
    assert.equal(e.priority, "HIGH");
    assert.equal(e.workspace, "client");
    assert.notEqual(e.status, "DONE");
  }
  // Bộ lọc ưu tiên trống = mọi mức (kể cả Thấp).
  const any = buildPlan(weekFixture(), { view: "week", anchor: "2026-12-19", filters: { ...DEFAULT_PLAN_FILTERS, workspace: "client" }, now });
  assert.equal(any.counts.all, 5);
  // P0 + P1: không gồm Thấp.
  const p01 = buildPlan(weekFixture(), { view: "week", anchor: "2026-12-19", filters: { ...DEFAULT_PLAN_FILTERS, priorities: ["P0", "P1"] }, now });
  assert.equal(p01.counts.all, 5);
});

test("buildPlan Ngày: hạn hôm nay + quá hạn + nhóm Chưa có hạn (ô Hoàn thành / Quá hạn thì ẩn nhóm)", () => {
  const now = vn("2026-12-19T10:00:00");
  const plan = buildPlan(weekFixture(), { view: "day", anchor: "2026-12-19", filters: DEFAULT_PLAN_FILTERS, now });
  // Hạn 19/12 + 3 việc chưa xong quá hạn (15, 16, 18/12). Việc DONE 17/12 không thuộc (hạn + ngày xong đều 17/12).
  assert.deepEqual(plan.counts, { all: 4, open: 4, done: 0, overdue: 3, cancelled: 0, archived: 0 });
  assert.equal(plan.noDeadline.length, 1);
  const done = buildPlan(weekFixture(), { view: "day", anchor: "2026-12-19", filters: { ...DEFAULT_PLAN_FILTERS, status: "done" }, now });
  assert.equal(done.noDeadline.length, 0);
  // Ngày khác hôm nay: chỉ việc hạn đúng ngày đó.
  const other = buildPlan(weekFixture(), { view: "day", anchor: "2026-12-20", filters: DEFAULT_PLAN_FILTERS, now });
  assert.equal(other.counts.all, 1);
});

test("buildPlan Tháng: hơn 300 việc vẫn đếm đủ, ô lịch tối đa 3 tên + \"+N\"", () => {
  const now = vn("2026-12-01T08:00:00");
  const many = Array.from({ length: 450 }, (_, i) => entry({ deadline: `2026-12-${String((i % 31) + 1).padStart(2, "0")}` }));
  const plan = buildPlan(many, { view: "month", anchor: "2026-12-19", filters: DEFAULT_PLAN_FILTERS, now });
  assert.equal(plan.counts.all, 450);
  const byDay = groupByDay(plan.entries, plan.days);
  const first = byDay.get("2026-12-01") ?? [];
  assert.equal(first.length, 15);
  const preview = cellPreview(first);
  assert.equal(preview.shown.length, 3);
  assert.equal(preview.more, 12);
  assert.deepEqual(cellPreview(first.slice(0, 2)), { shown: first.slice(0, 2), more: 0 });
});

// ---------- Tham số API ----------

test("parsePlanApiQuery: mặc định, chuẩn hoá ưu tiên, sai → lỗi (422)", () => {
  const ok = parsePlanApiQuery({}, "2026-12-19");
  assert.deepEqual(ok, { query: { scope: "mine", view: "day", from: "2026-12-19", status: "all", priorities: [], workspace: null } });
  const full = parsePlanApiQuery({ scope: "team", view: "month", from: "2026-11-05", status: "overdue", priority: "p1, P0", workspace: "people" }, "2026-12-19");
  assert.deepEqual(full, { query: { scope: "team", view: "month", from: "2026-11-05", status: "overdue", priorities: ["P0", "P1"], workspace: "people" } });
  for (const bad of [
    { view: "year" },
    { from: "2026-02-30" },
    { from: "19/12/2026" },
    { status: "closed" },
    { priority: "P3" },
    { priority: "P1,," + "X" },
    { workspace: "sales" },
    { scope: "everyone" },
    { foo: "1" },
  ]) {
    assert.ok("error" in parsePlanApiQuery(bad, "2026-12-19"), JSON.stringify(bad));
  }
});

test("planApiDto: việc quá hạn có cờ overdue, status giữ trạng thái gốc", () => {
  const now = vn("2026-12-19T10:00:00");
  const parsed = parsePlanApiQuery({ view: "week", from: "2026-12-19" }, "2026-12-19");
  assert.ok("query" in parsed);
  const plan = buildPlan<MyWorkEntry>(weekFixture(), { view: "week", anchor: "2026-12-19", filters: DEFAULT_PLAN_FILTERS, now });
  const dto = planApiDto(parsed.query, plan, now, false) as { counts: unknown; tasks: Record<string, unknown>[]; range: unknown };
  assert.deepEqual(dto.counts, { all: 6, open: 5, done: 1, overdue: 3, cancelled: 0, archived: 0 });
  assert.deepEqual(dto.range, { start: "2026-12-14", end: "2026-12-20" });
  const review = dto.tasks.find((t) => t.status === "IN_REVIEW");
  assert.equal(review?.overdue, true);
  assert.equal(review?.priority_level, null, "Thấp không có mức P");
  assert.equal(dto.tasks.find((t) => t.priority === "CRITICAL")?.priority_level, "P0");
});

// ---------- URL + localStorage ----------

test("URL: đọc / ghi trạng thái màn, giữ ?view=tasks, bỏ khoá mặc định", () => {
  const params = new URLSearchParams("view=tasks&person=u1");
  const written = writePlanParams(params, {
    view: "week",
    date: "2026-12-10",
    today: "2026-12-19",
    filters: { status: "overdue", priorities: ["P0", "P2"], workspace: "client" },
    scope: "team",
  });
  assert.equal(written.toString(), "view=tasks&person=u1&plan=week&date=2026-12-10&status=overdue&priority=P0%2CP2&ws=client&scope=team");
  const back = planStateFromParams((n) => written.get(n));
  assert.deepEqual(back, { view: "week", date: "2026-12-10", status: "overdue", priorities: ["P0", "P2"], workspace: "client", scope: "team" });
  const plain = writePlanParams(written, { view: "day", date: "2026-12-19", today: "2026-12-19", filters: DEFAULT_PLAN_FILTERS, scope: "mine" });
  assert.equal(plain.toString(), "view=tasks&person=u1&plan=day");
  // Giá trị lạ trên URL → bỏ qua.
  assert.deepEqual(planStateFromParams((n) => ({ plan: "year", date: "x", status: "?", priority: "P9", ws: "zzz", scope: "god" })[n]), {});
});

test("localStorage: đọc lựa chọn đã lưu, phạm vi không còn quyền → Của tôi; URL thắng đã lưu", () => {
  assert.deepEqual(parsePlanPrefs("rác", ["mine"]), { scope: "mine", view: "day", filters: DEFAULT_PLAN_FILTERS, groupBy: "pic" });
  const saved = parsePlanPrefs({ scope: "team", view: "month", filters: { status: "done", priorities: ["P2", "P9"], workspace: "people" } }, ["mine", "team"]);
  // OGS-330: lọc ưu tiên đã lưu bỏ qua (mở trang bật đủ P0 / P1 / P2).
  assert.deepEqual(saved, { scope: "team", view: "month", filters: { status: "done", priorities: [], workspace: "people" }, groupBy: "pic" });
  assert.equal(parsePlanPrefs({ scope: "team" }, ["mine"]).scope, "mine");
  const merged = mergePlanState({ view: "week", workspace: null }, saved, ["mine", "team"]);
  assert.deepEqual(merged, { scope: "team", view: "week", filters: { status: "done", priorities: [], workspace: null }, groupBy: "pic" });
  assert.equal(mergePlanState({ scope: "company" }, saved, ["mine", "team"]).scope, "team");
});

test("OGS-309: Nhóm theo — URL ?groupBy= + trình duyệt; Khối mặc định không ghi; giá trị lạ → Khối; đổi kiểu giữ bộ lọc", () => {
  const filters = { status: "overdue" as const, priorities: ["P1" as const], workspace: "people" };
  const written = writePlanParams(new URLSearchParams("view=tasks&group=project"), { view: "day", date: "2026-12-19", today: "2026-12-19", filters, scope: "team", groupBy: "brand" });
  assert.equal(written.get("groupBy"), "brand");
  // Khoá `group` của tab Team giữ nguyên.
  assert.equal(written.get("group"), "project");
  assert.deepEqual(planStateFromParams((n) => written.get(n)), { view: "day", status: "overdue", priorities: ["P1"], workspace: "people", scope: "team", groupBy: "brand" });
  const back = writePlanParams(written, { view: "day", date: "2026-12-19", today: "2026-12-19", filters, scope: "team", groupBy: "pic" });
  assert.equal(back.has("groupBy"), false);
  assert.deepEqual(planStateFromParams((n) => ({ groupBy: "brandx" })[n as "groupBy"]), {});
  assert.deepEqual(planStateFromParams((n) => ({ groupBy: "project" })[n as "groupBy"]), { groupBy: "project" });
  assert.equal(parsePlanPrefs({ groupBy: "client" }, ["mine"]).groupBy, "client");
  assert.equal(parsePlanPrefs({ groupBy: "xyz" }, ["mine"]).groupBy, "pic");
  const saved = parsePlanPrefs({ scope: "team", groupBy: "client", filters }, ["mine", "team"]);
  assert.equal(mergePlanState({ groupBy: "pic" }, saved, ["mine", "team"]).groupBy, "pic");
  const kept = mergePlanState({}, saved, ["mine", "team"]);
  assert.equal(kept.groupBy, "client");
  // OGS-330: ưu tiên không nhớ qua lần mở trang.
  assert.deepEqual(kept.filters, { status: "overdue", priorities: [], workspace: "people" });
});

// ---------- OGS-187: luật đếm mới · tìm việc · lọc theo khách ----------

test("OGS-270 AC5: thêm 1 việc Đã hủy trong kỳ → Tất cả không đổi, ô Đã hủy +1; Hoàn thành và tiến độ không đổi", () => {
  const now = vn("2026-12-19T10:00:00");
  const base = weekFixture();
  const before = buildPlan(base, { view: "week", anchor: "2026-12-19", filters: DEFAULT_PLAN_FILTERS, now });
  const cancelled = entry({ deadline: "2026-12-18", status: "CANCELLED", closedAt: "2026-12-18T03:00:00Z" });
  const after = buildPlan([...base, cancelled], { view: "week", anchor: "2026-12-19", filters: DEFAULT_PLAN_FILTERS, now });
  assert.equal(after.counts.all, before.counts.all);
  assert.equal(after.counts.cancelled, before.counts.cancelled + 1);
  assert.equal(after.counts.done, before.counts.done);
  assert.equal(after.counts.open, before.counts.open, "Chưa xong không gồm Đã hủy");
  assert.equal(after.counts.overdue, before.counts.overdue, "Đã hủy không quá hạn");
  assert.deepEqual(after.progress, before.progress);
  // Ô Hoàn thành chỉ liệt kê việc DONE; ô Tất cả KHÔNG liệt kê việc Đã hủy, ô Đã hủy thì có.
  const done = buildPlan([...base, cancelled], { view: "week", anchor: "2026-12-19", filters: { ...DEFAULT_PLAN_FILTERS, status: "done" }, now });
  assert.ok(done.entries.every((e) => e.status === "DONE"));
  assert.ok(!after.entries.includes(cancelled));
  const cancelledCell = buildPlan([...base, cancelled], { view: "week", anchor: "2026-12-19", filters: { ...DEFAULT_PLAN_FILTERS, status: "cancelled" }, now });
  assert.deepEqual(cancelledCell.entries, [cancelled]);
  // API dùng cùng luật.
  const parsed = parsePlanApiQuery({ view: "week", from: "2026-12-19" }, "2026-12-19");
  assert.ok("query" in parsed);
  const dto = planApiDto(parsed.query, after, now, false) as { counts: { all: number; done: number; cancelled: number }; progress: unknown };
  assert.equal(dto.counts.all, before.counts.all);
  assert.equal(dto.counts.cancelled, 1);
  assert.deepEqual(dto.progress, before.progress);
});

test("OGS-187 / OGS-270: tiến độ = Hoàn thành ÷ (Tất cả cũ − Đã hủy) = Hoàn thành ÷ Tất cả mới; mẫu số 0 → 0%", () => {
  assert.deepEqual(planProgress({ all: 3, open: 1, done: 2, overdue: 0, cancelled: 1, archived: 0 }), { done: 2, total: 3, percent: 66 });
  assert.deepEqual(planProgress({ all: 0, open: 0, done: 0, overdue: 0, cancelled: 2, archived: 0 }), { done: 0, total: 0, percent: 0 });
  assert.deepEqual(planProgress({ all: 0, open: 0, done: 0, overdue: 0, cancelled: 0, archived: 0 }), { done: 0, total: 0, percent: 0 });
});

test("OGS-187 AC7: tìm \"bao gia\" ra \"Báo giá\" (cả trong ghi chú); 4 ô số + tiến độ đổi theo kết quả tìm", () => {
  const now = vn("2026-12-19T10:00:00");
  const list = [
    entry({ deadline: "2026-12-19", title: "Gửi Báo giá cho khách" }),
    entry({ deadline: "2026-12-19", title: "Họp nội bộ", note: "Chốt báo GIÁ quý 1" }),
    entry({ deadline: "2026-12-19", title: "Đặt lịch đào tạo" }),
    entry({ deadline: "2026-12-19", title: "Báo giá cũ", status: "DONE", closedAt: "2026-12-19T03:00:00Z" }),
  ];
  const plan = buildPlan(list, { view: "day", anchor: "2026-12-19", filters: DEFAULT_PLAN_FILTERS, now, search: "  bao   gia " });
  assert.deepEqual(plan.entries.map((e) => e.title), ["Gửi Báo giá cho khách", "Họp nội bộ", "Báo giá cũ"]);
  assert.deepEqual(plan.counts, { all: 3, open: 2, done: 1, overdue: 0, cancelled: 0, archived: 0 });
  assert.equal(plan.progress.percent, 33);
  // đ / Đ không dấu.
  assert.equal(buildPlan(list, { view: "day", anchor: "2026-12-19", filters: DEFAULT_PLAN_FILTERS, now, search: "dao tao" }).entries.length, 1);
  assert.equal(buildPlan(list, { view: "day", anchor: "2026-12-19", filters: DEFAULT_PLAN_FILTERS, now, search: "ĐẶT LỊCH" }).entries.length, 1);
  // Từ khoá rỗng = không lọc.
  assert.equal(buildPlan(list, { view: "day", anchor: "2026-12-19", filters: DEFAULT_PLAN_FILTERS, now, search: "" }).entries.length, 4);
});

test("OGS-187: lọc theo từng khách; việc FIN gắn khách thuộc dòng khách, không thuộc Finance & Legal", () => {
  const now = vn("2026-12-19T10:00:00");
  const a = { id: "cA", name: "Khách A", code: "CUS001" };
  const b = { id: "cB", name: "Khách B", code: "CUS002" };
  const list = [
    entry({ deadline: "2026-12-19", workspace: "client", area: "CLIENTS", customer: a }),
    entry({ deadline: "2026-12-19", workspace: "finance_legal", area: "CLIENTS", customer: a }), // FIN gắn khách A
    entry({ deadline: "2026-12-19", workspace: "client", area: "CLIENTS", customer: b }),
    entry({ deadline: "2026-12-19", workspace: "finance_legal", area: "FINANCE", customer: null }),
    entry({ deadline: "2026-12-19", workspace: "business", area: "INTERNAL", customer: null }),
  ];
  const run = (workspace: PlanFilters["workspace"]) =>
    buildPlan(list, { view: "day", anchor: "2026-12-19", filters: { ...DEFAULT_PLAN_FILTERS, workspace }, now }).counts.all;
  assert.equal(run("client:cA"), 2);
  assert.equal(run("client:cB"), 1);
  assert.equal(run("client"), 3, "mọi khách gồm cả việc FIN gắn khách");
  assert.equal(run("finance_legal"), 1, "Finance & Legal không gồm việc FIN gắn khách");
  // OGS-243: "business" (Kinh doanh) gộp vào OS — lọc cũ "business" và lọc OS cùng kết quả.
  assert.equal(run("business"), 1);
  assert.equal(run("ai_os"), 1);
  // URL / API nhận khoá khách.
  assert.deepEqual(planStateFromParams((n) => ({ ws: "client:cA" })[n as "ws"]), { workspace: "client:cA" });
  assert.ok("query" in parsePlanApiQuery({ workspace: "client:cA" }, "2026-12-19"));
  assert.ok("error" in parsePlanApiQuery({ workspace: "client:<x>" }, "2026-12-19"));
  const dto = planApiDto(
    { scope: "mine", view: "day", from: "2026-12-19", status: "all", priorities: [], workspace: null },
    buildPlan<MyWorkEntry>(list, { view: "day", anchor: "2026-12-19", filters: DEFAULT_PLAN_FILTERS, now }),
    now,
    false,
  ) as { tasks: { space_key: string; fin: boolean }[] };
  assert.deepEqual(dto.tasks.map((t) => [t.space_key, t.fin]), [
    ["client:cA", false],
    ["client:cA", true],
    ["client:cB", false],
    ["finance_legal", false],
    ["ai_os", false],
  ]);
});

test("OGS-187 AC1 / OGS-330: số ở cột Không gian = việc trong kỳ (trừ Đã hủy / đã lưu trữ — khớp ô Tất cả), theo ưu tiên + từ khoá; Ngày gồm việc chưa có hạn", () => {
  const now = vn("2026-12-19T10:00:00");
  const a = { id: "cA", name: "Khách A", code: "CUS001" };
  const list = [
    entry({ deadline: "2026-12-19", workspace: "client", customer: a }),
    entry({ deadline: "2026-12-19", workspace: "client", customer: a, status: "CANCELLED", closedAt: "2026-12-19T02:00:00Z" }),
    entry({ deadline: "2026-12-19", workspace: "people", priority: "LOW" }),
    entry({ deadline: "2026-12-25", workspace: "people" }), // ngoài kỳ
    entry({ deadline: null, workspace: "business", title: "Chuẩn bị họp" }), // Chưa có hạn
  ];
  const day = spaceCounts(list, { view: "day", anchor: "2026-12-19", now, priorities: [] });
  assert.equal(spaceCountOf(day.byKey, "client:cA"), 1, "việc Đã hủy không tính");
  assert.equal(spaceCountOf(day.byKey, "client"), 1);
  assert.equal(spaceCountOf(day.byKey, "people"), 1);
  assert.equal(spaceCountOf(day.byKey, "business"), 1, "OGS-330: việc chưa có hạn vào dòng Không gian của nó");
  assert.equal(day.total, 3, "2 việc trong kỳ + 1 việc chưa có hạn");
  // Khớp ô Tất cả khi chọn đúng dòng đó.
  for (const key of ["client:cA", "people", "business"] as const) {
    const opts = { view: "day" as const, anchor: "2026-12-19", filters: { ...DEFAULT_PLAN_FILTERS, workspace: key }, now };
    assert.equal(planCellCounts(list, opts).all, spaceCountOf(day.byKey, key), key);
  }
  // Lọc ưu tiên P2 → bỏ việc Thấp.
  assert.equal(spaceCountOf(spaceCounts(list, { view: "day", anchor: "2026-12-19", now, priorities: ["P2"] }).byKey, "people"), 0);
  // OGS-330: theo từ khoá như danh sách.
  assert.equal(spaceCounts(list, { view: "day", anchor: "2026-12-19", now, priorities: [], search: "chuan bi" }).total, 1);
  // Tuần 14–20/12: không có nhóm Chưa có hạn, việc hạn 25/12 ngoài kỳ.
  assert.equal(spaceCounts(list, { view: "week", anchor: "2026-12-19", now, priorities: [] }).total, 2);
});

// ---------- OGS-270: ô Đã hủy / Đã lưu trữ ----------

test("OGS-270 AC1/AC2: việc đã lưu trữ chỉ ở ô Đã lưu trữ (kể cả khi bị hủy / chưa có hạn); bỏ lưu trữ → về Tất cả", () => {
  const now = vn("2026-12-19T10:00:00");
  const open = entry({ deadline: "2026-12-19" });
  const archived = entry({ deadline: "2026-12-19", archived: true });
  const archivedCancelled = entry({ deadline: "2026-12-19", status: "CANCELLED", closedAt: "2026-12-19T02:00:00Z", archived: true });
  const archivedOverdue = entry({ deadline: "2026-12-10", archived: true });
  const archivedNoDeadline = entry({ deadline: null, archived: true });
  const noDeadline = entry({ deadline: null });
  const list = [open, archived, archivedCancelled, archivedOverdue, archivedNoDeadline, noDeadline];
  const run = (status: PlanFilters["status"]) => buildPlan(list, { view: "day", anchor: "2026-12-19", filters: { ...DEFAULT_PLAN_FILTERS, status }, now });
  const all = run("all");
  assert.deepEqual(all.entries, [open]);
  assert.deepEqual(all.noDeadline, [noDeadline]);
  assert.deepEqual(all.counts, { all: 1, open: 1, done: 0, overdue: 0, cancelled: 0, archived: 3 });
  assert.deepEqual(run("archived").entries, [archived, archivedCancelled, archivedOverdue]);
  assert.deepEqual(run("archived").noDeadline, [archivedNoDeadline]);
  assert.deepEqual(run("cancelled").entries, [], "việc đã lưu trữ mà bị hủy không ở ô Đã hủy");
  assert.deepEqual(run("overdue").entries, [], "việc đã lưu trữ không ở ô Quá hạn");
  assert.deepEqual(run("open").entries, [open]);
  assert.deepEqual(run("open").noDeadline, [noDeadline]);
  assert.deepEqual(run("cancelled").noDeadline, []);
  // Bỏ lưu trữ → về danh sách mặc định.
  const back = buildPlan([{ ...archived, archived: false }], { view: "day", anchor: "2026-12-19", filters: DEFAULT_PLAN_FILTERS, now });
  assert.equal(back.entries.length, 1);
  // Tiến độ theo việc chưa lưu trữ.
  assert.deepEqual(all.progress, { done: 0, total: 1, percent: 0 });
});

test("OGS-270: URL / API / lựa chọn đã lưu nhận ô cancelled + archived; DTO có cờ archived", () => {
  assert.deepEqual(planStateFromParams((n) => ({ status: "archived" })[n as "status"]), { status: "archived" });
  assert.equal(parsePlanPrefs({ filters: { status: "cancelled" } }, ["mine"]).filters.status, "cancelled");
  const parsed = parsePlanApiQuery({ status: "cancelled" }, "2026-12-19");
  assert.ok("query" in parsed && parsed.query.status === "cancelled");
  const now = vn("2026-12-19T10:00:00");
  const list = [entry({ deadline: "2026-12-19", archived: true })];
  const archivedQuery = parsePlanApiQuery({ status: "archived" }, "2026-12-19");
  assert.ok("query" in archivedQuery);
  const plan = buildPlan<MyWorkEntry>(list, { view: "day", anchor: "2026-12-19", filters: { ...DEFAULT_PLAN_FILTERS, status: "archived" }, now });
  const dto = planApiDto(archivedQuery.query, plan, now, false) as { tasks: { archived: boolean }[]; counts: { archived: number } };
  assert.deepEqual(dto.tasks.map((t) => t.archived), [true]);
  assert.equal(dto.counts.archived, 1);
});

test("OGS-310: chế độ Focus — nhớ trên URL ?plan=focus + trình duyệt, tải Ngày của hôm nay ở phạm vi Của tôi", () => {
  const written = writePlanParams(new URLSearchParams("view=tasks"), {
    view: "focus",
    date: "2026-12-10",
    today: "2026-12-27",
    filters: DEFAULT_PLAN_FILTERS,
    scope: "team",
  });
  assert.equal(written.toString(), "view=tasks&plan=focus&scope=team", "Focus không ghi ngày");
  assert.deepEqual(planStateFromParams((n) => written.get(n)), { view: "focus", scope: "team" });
  assert.equal(parsePlanPrefs({ view: "focus" }, ["mine"]).view, "focus");
  assert.equal(parsePlanPrefs({ view: "focuz" }, ["mine"]).view, "day");
  assert.equal(mergePlanState({ view: "focus" }, parsePlanPrefs({ view: "week" }, ["mine"]), ["mine"]).view, "focus");
  // Focus không phải chế độ của GET /api/v1/tasks.
  assert.deepEqual(parsePlanApiQuery({ view: "focus" }, "2026-12-27"), { error: "Tham số view không hợp lệ (day | week | month)" });
  const base = { date: "2026-12-10", today: "2026-12-27", scope: "team" as const };
  assert.deepEqual(planLoadOf({ ...base, view: "focus", mobile: false }), { scope: "mine", view: "day", from: "2026-12-27" });
  assert.deepEqual(planLoadOf({ ...base, view: "focus", mobile: true }), { scope: "mine", view: "day", from: "2026-12-27" });
  assert.deepEqual(planLoadOf({ ...base, view: "week", mobile: true }), { scope: "team", view: "day", from: "2026-12-27" });
  assert.deepEqual(planLoadOf({ ...base, view: "week", mobile: false }), { scope: "team", view: "week", from: "2026-12-10" });
});

// ---------- OGS-311: Đang chờ ----------

const waitingOf = (over: Partial<NonNullable<MyWorkItemEntry["waiting"]>> = {}) => ({ userId: null, name: "PMAX", what: null, followUpDate: null, ...over });

test("OGS-311 AC2: Ngày của hôm nay có việc đang chờ tới ngày follow-up (kể cả hạn xa / chưa có hạn); ngày khác / Tuần thì không", () => {
  const now = vn("2026-12-19T10:00:00");
  const dueToday = entry({ deadline: "2027-01-20", waiting: waitingOf({ followUpDate: "2026-12-19" }) });
  const pastFollowUp = entry({ deadline: null, waiting: waitingOf({ followUpDate: "2026-12-10" }) });
  const notYet = entry({ deadline: "2027-01-20", waiting: waitingOf({ followUpDate: "2026-12-25" }) });
  const done = entry({ status: "DONE", closedAt: vn("2026-12-01T10:00:00").toISOString(), deadline: "2027-01-20", waiting: waitingOf({ followUpDate: "2026-12-19" }) });
  const plan = buildPlan([dueToday, pastFollowUp, notYet, done], { view: "day", anchor: "2026-12-19", filters: DEFAULT_PLAN_FILTERS, now });
  assert.deepEqual(plan.entries.map((e) => e.id), [dueToday.id, pastFollowUp.id]);
  assert.equal(plan.days.get(dueToday), "2026-12-19");
  // Việc chưa có hạn tới ngày follow-up nằm ở Hôm nay, không nằm thêm ở "Chưa có hạn".
  assert.deepEqual(plan.noDeadline.map((e) => e.id), []);
  assert.equal(planDayOf(dueToday, planRange("day", "2026-12-20"), "day", "2026-12-19"), null);
  assert.equal(planDayOf(dueToday, planRange("week", "2026-12-19"), "week", "2026-12-19"), null);
});

test("OGS-311 AC5: lọc Chờ người khác chỉ còn việc chưa đóng đang chờ; Ngày của hôm nay hiện cả việc chờ hạn xa", () => {
  const now = vn("2026-12-19T10:00:00");
  const plain = entry({ deadline: "2026-12-19" });
  const waitingToday = entry({ deadline: "2026-12-19", waiting: waitingOf() });
  const waitingFar = entry({ deadline: "2027-02-01", waiting: waitingOf({ followUpDate: "2027-01-05" }) });
  const waitingNoDeadline = entry({ deadline: null, waiting: waitingOf() });
  const doneWaiting = entry({ status: "DONE", deadline: "2026-12-19", closedAt: vn("2026-12-19T08:00:00").toISOString(), waiting: waitingOf() });
  const filters: PlanFilters = { ...DEFAULT_PLAN_FILTERS, waiting: true };
  const plan = buildPlan([plain, waitingToday, waitingFar, waitingNoDeadline, doneWaiting], { view: "day", anchor: "2026-12-19", filters, now });
  assert.deepEqual(plan.entries.map((e) => e.id).sort(), [waitingFar.id, waitingToday.id].sort());
  assert.deepEqual(plan.noDeadline.map((e) => e.id), [waitingNoDeadline.id]);
  assert.equal(plan.counts.all, 2);
  // Không lọc → việc chờ hạn xa (chưa tới follow-up) không thuộc hôm nay.
  const all = buildPlan([plain, waitingToday, waitingFar], { view: "day", anchor: "2026-12-19", filters: DEFAULT_PLAN_FILTERS, now });
  assert.deepEqual(all.entries.map((e) => e.id).sort(), [plain.id, waitingToday.id].sort());
});

test("OGS-311: lọc Chờ người khác lưu trên URL (?wait=1) và trong trình duyệt", () => {
  const written = writePlanParams(new URLSearchParams("view=tasks"), {
    view: "day",
    date: "2026-12-19",
    today: "2026-12-19",
    filters: { ...DEFAULT_PLAN_FILTERS, waiting: true },
    scope: "mine",
  });
  assert.equal(written.get("wait"), "1");
  assert.equal(planStateFromParams((n) => written.get(n)).waiting, true);
  const cleared = writePlanParams(written, { view: "day", date: "2026-12-19", today: "2026-12-19", filters: DEFAULT_PLAN_FILTERS, scope: "mine" });
  assert.equal(cleared.has("wait"), false);
  assert.equal(parsePlanPrefs({ filters: { waiting: true } }, ["mine"]).filters.waiting, true);
  assert.equal(parsePlanPrefs({ filters: { waiting: "x" } }, ["mine"]).filters.waiting, undefined);
  const saved = parsePlanPrefs({ filters: { waiting: true } }, ["mine"]);
  assert.equal(mergePlanState({ waiting: false }, saved, ["mine"]).filters.waiting, undefined);
  assert.equal(mergePlanState({}, saved, ["mine"]).filters.waiting, true);
});

// ---------- OGS-307: số trên ô Tất cả = tổng 4 khối ----------

test("OGS-307 AC2: Ngày — ô Tất cả cộng việc chưa có hạn (trừ Đã hủy / đã lưu trữ), tính cả khi đang ở ô khác", () => {
  const now = vn("2026-12-19T10:00:00");
  const today = entry({ deadline: "2026-12-19" });
  const done = entry({ deadline: "2026-12-19", status: "DONE", closedAt: "2026-12-19T02:00:00Z" });
  const noDeadline = entry({ deadline: null, workspace: "finance_legal" });
  const noDeadlineOs = entry({ deadline: null, workspace: null });
  const cancelledNoDeadline = entry({ deadline: null, status: "CANCELLED", closedAt: "2026-12-18T02:00:00Z" });
  const archivedNoDeadline = entry({ deadline: null, archived: true });
  const list = [today, done, noDeadline, noDeadlineOs, cancelledNoDeadline, archivedNoDeadline];
  const opts = (status: PlanFilters["status"]) => ({ view: "day" as const, anchor: "2026-12-19", filters: { ...DEFAULT_PLAN_FILTERS, status }, now });
  const counts = planCellCounts(list, opts("all"));
  const plan = buildPlan(list, opts("all"));
  // 4 khối = việc trong kỳ + việc chưa có hạn của ô Tất cả.
  assert.equal(counts.all, plan.entries.length + plan.noDeadline.length);
  assert.equal(counts.all, 4);
  // OGS-330: ô Chưa xong cũng gồm việc chưa có hạn (Tất cả = Chưa xong + Hoàn thành); ô khác giữ planCounts.
  assert.deepEqual({ ...counts, all: plan.counts.all, open: plan.counts.open }, plan.counts);
  assert.equal(counts.open, plan.counts.open + plan.noDeadline.length);
  assert.equal(counts.all, counts.open + counts.done);
  assert.deepEqual(plan.progress, { done: 1, total: 2, percent: 50 });
  assert.deepEqual(planProgress(counts), { done: 1, total: 4, percent: 25 });
  // Đang ở ô khác (Hoàn thành / Đã hủy — nhóm Chưa có hạn rỗng) vẫn ra cùng số.
  for (const status of ["open", "done", "overdue", "cancelled", "archived"] as const) assert.equal(planCellCounts(list, opts(status)).all, 4, status);
  // Theo lọc Không gian / tìm như danh sách.
  assert.equal(planCellCounts(list, { ...opts("all"), filters: { ...DEFAULT_PLAN_FILTERS, workspace: "finance_legal" } }).all, 1);
  assert.equal(planCellCounts(list, { ...opts("all"), search: noDeadlineOs.title }).all, 1);
});

test("OGS-307: Tuần / Tháng — ô Tất cả giữ planCounts (không có nhóm Chưa có hạn)", () => {
  const now = vn("2026-12-19T10:00:00");
  const list = [entry({ deadline: "2026-12-19" }), entry({ deadline: null })];
  for (const view of ["week", "month"] as const) {
    const opts = { view, anchor: "2026-12-19", filters: DEFAULT_PLAN_FILTERS, now };
    assert.deepEqual(planCellCounts(list, opts), buildPlan(list, opts).counts, view);
  }
});

test("OGS-318: planRangeShortTitle — tiêu đề kỳ ngắn dạng số theo mockup V3", () => {
  assert.equal(planRangeShortTitle("day", "2026-12-27"), "27/12/2026");
  assert.equal(planRangeShortTitle("month", "2026-12-19"), "01/12 – 31/12 / 2026");
  const week = planRange("week", "2026-12-23");
  assert.equal(planRangeShortTitle("week", "2026-12-23"), `${week.start.slice(8, 10)}/12 – ${week.end.slice(8, 10)}/12 / 2026`);
  // Tuần vắt qua năm: ghi đủ năm 2 đầu.
  const cross = planRange("week", "2026-12-31");
  if (cross.start.slice(0, 4) !== cross.end.slice(0, 4)) {
    assert.match(planRangeShortTitle("week", "2026-12-31"), /^\d\d\/12\/2026 – \d\d\/01\/2027$/);
  }
});

// ---------- OGS-330: lọc ưu tiên mặc định · thẻ Hạn 7 ngày ⊆ danh sách · số khớp danh sách ----------

test("OGS-330: nút ưu tiên — không lọc = bật đủ P0/P1/P2; tắt 1 mức → lọc 2 mức còn lại; bật lại đủ / tắt hết → không lọc", () => {
  for (const p of ["P0", "P1", "P2"] as const) assert.equal(isPlanPriorityOn([], p), true, p);
  assert.deepEqual(togglePlanPriority([], "P1"), ["P0", "P2"]);
  assert.equal(isPlanPriorityOn(["P0", "P2"], "P1"), false);
  assert.deepEqual(togglePlanPriority(["P0", "P2"], "P1"), []);
  assert.deepEqual(togglePlanPriority(["P0"], "P0"), []);
  assert.deepEqual(togglePlanPriority(["P2"], "P0"), ["P0", "P2"]);
  assert.deepEqual(planPrefsToSave({ scope: "mine", view: "day", filters: { status: "all", priorities: ["P0", "P2"], workspace: null }, groupBy: "space" }).filters.priorities, []);
});

/** Bản dựng lại báo lỗi 27/12 (an.thien): 5 việc P1 hạn hôm nay + 1 việc P1 hạn 30/12 + 4 việc chưa có hạn P0 / P2. */
function ceoFixture() {
  const today = (title: string, workspace: string) => entry({ title, deadline: "2026-12-27", priority: "HIGH", workspace });
  return [
    today("Revise quotation", "client"),
    today("Revise Sale Plan & proposal", "client"),
    today("Review bài Huy gửi", "ai_os"),
    today("Review bài cho Toàn", "ai_os"),
    today("Review bài cho Toàn", "people"),
    entry({ title: "Chốt hợp đồng", deadline: "2026-12-30", priority: "HIGH", workspace: "client" }),
    entry({ deadline: null, priority: "CRITICAL", workspace: "ai_os" }),
    entry({ deadline: null, priority: "MEDIUM", workspace: "ai_os" }),
    entry({ deadline: null, priority: "MEDIUM", workspace: "people" }),
    entry({ deadline: null, priority: "CRITICAL", workspace: "finance_legal" }),
  ];
}

test("OGS-330 AC1: lọc P0+P2 đã lưu ở trình duyệt không áp lại → mở trang thấy đủ 5 việc hạn hôm nay ở danh sách chính", () => {
  const now = vn("2026-12-27T12:12:00");
  const list = ceoFixture();
  // Trình duyệt còn lưu lọc cũ P0 + P2; URL không có ?priority=.
  const saved = parsePlanPrefs({ scope: "mine", view: "day", filters: { status: "all", priorities: ["P0", "P2"], workspace: null } }, ["mine"]);
  const opened = mergePlanState({}, saved, ["mine"]);
  assert.deepEqual(opened.filters.priorities, []);
  const plan = buildPlan(list, { view: "day", anchor: "2026-12-27", filters: opened.filters, now });
  assert.equal(plan.entries.length, 5, "5 việc hạn hôm nay");
  assert.equal(plan.noDeadline.length, 4);
  // Nguyên nhân lỗi cũ: lọc P0 + P2 loại hết việc P1 (Quick Add tạo mặc định P1) → chỉ còn "Chưa có hạn (4)", 4 ô số = 0.
  const old = buildPlan(list, { view: "day", anchor: "2026-12-27", filters: { ...DEFAULT_PLAN_FILTERS, priorities: ["P0", "P2"] }, now });
  assert.equal(old.entries.length, 0);
  assert.equal(old.noDeadline.length, 4, "đúng như màn báo lỗi: chỉ \"Chưa có hạn (4)\"");
  // Link có ?priority=P0 vẫn theo link.
  const url = planStateFromParams((n) => ({ priority: "P0" })[n as "priority"]);
  assert.deepEqual(mergePlanState(url, saved, ["mine"]).filters.priorities, ["P0"]);
});

test("OGS-330 AC2: đang lọc bất kỳ — mọi việc ở thẻ Hạn 7 ngày qua cùng bộ lọc với danh sách chính; việc hạn hôm nay đều có ở danh sách Ngày", () => {
  const now = vn("2026-12-27T12:12:00");
  const list = ceoFixture();
  const archived = entry({ deadline: "2026-12-28", archived: true });
  const all: MyWorkEntry[] = [...list, archived];
  const cases: { filters: PlanFilters; search?: string }[] = [
    { filters: DEFAULT_PLAN_FILTERS },
    { filters: { ...DEFAULT_PLAN_FILTERS, priorities: ["P0", "P2"] } },
    { filters: { ...DEFAULT_PLAN_FILTERS, priorities: ["P1"] } },
    { filters: { ...DEFAULT_PLAN_FILTERS, workspace: "client" } },
    { filters: { ...DEFAULT_PLAN_FILTERS, workspace: "ai_os", priorities: ["P1"] } },
    { filters: DEFAULT_PLAN_FILTERS, search: "review" },
  ];
  for (const c of cases) {
    const keep = planFacetKeep(c.filters, c.search);
    const upcoming = upcomingDeadlines(all, "2026-12-27", 7, keep);
    const day = buildPlan(all, { view: "day", anchor: "2026-12-27", filters: c.filters, now, search: c.search });
    const week = buildPlan(all, { view: "week", anchor: "2026-12-27", filters: c.filters, now, search: c.search });
    const next = buildPlan(all, { view: "week", anchor: "2026-12-28", filters: c.filters, now, search: c.search });
    const label = JSON.stringify(c);
    assert.ok(!upcoming.includes(archived), `${label}: việc đã lưu trữ không vào thẻ`);
    for (const e of upcoming) {
      assert.ok(keep(e), label);
      // Hạn hôm nay → có ở danh sách Ngày của hôm nay; hạn các ngày sau → có ở danh sách Tuần chứa ngày đó.
      if (e.deadline === "2026-12-27") assert.ok(day.entries.includes(e), `${label}: ${e.title}`);
      else assert.ok(week.entries.includes(e) || next.entries.includes(e), `${label}: ${e.title}`);
    }
  }
  // Không lọc: thẻ có đủ 5 việc hôm nay + 1 việc 30/12; lọc P0+P2 → thẻ trống (như danh sách).
  assert.equal(upcomingDeadlines(all, "2026-12-27", 7, planFacetKeep(DEFAULT_PLAN_FILTERS)).length, 6);
  assert.equal(upcomingDeadlines(all, "2026-12-27", 7, planFacetKeep({ ...DEFAULT_PLAN_FILTERS, priorities: ["P0", "P2"] })).length, 0);
});

test("OGS-330 AC3: 4 ô số, Tiến độ và tổng cột Không gian khớp danh sách chính (Ngày, mọi lọc ưu tiên / tìm)", () => {
  const now = vn("2026-12-27T12:12:00");
  const list = [
    ...ceoFixture(),
    entry({ deadline: "2026-12-27", priority: "HIGH", workspace: "client", status: "DONE", closedAt: "2026-12-27T02:00:00Z" }),
    entry({ deadline: "2026-12-20", priority: "MEDIUM", workspace: "people" }), // quá hạn
  ];
  const cases: { filters: PlanFilters; search?: string }[] = [
    { filters: DEFAULT_PLAN_FILTERS },
    { filters: { ...DEFAULT_PLAN_FILTERS, priorities: ["P0", "P2"] } },
    { filters: { ...DEFAULT_PLAN_FILTERS, priorities: ["P1"] } },
    { filters: DEFAULT_PLAN_FILTERS, search: "review" },
  ];
  for (const c of cases) {
    const opts = { view: "day" as const, anchor: "2026-12-27", filters: c.filters, now, search: c.search };
    const cells = planCellCounts(list, opts);
    const listed = (status: PlanFilters["status"]) => {
      const p = buildPlan(list, { ...opts, filters: { ...c.filters, status } });
      return p.entries.length + p.noDeadline.length;
    };
    const label = JSON.stringify(c);
    assert.equal(cells.all, listed("all"), `${label}: Tất cả`);
    assert.equal(cells.open, listed("open"), `${label}: Chưa xong`);
    assert.equal(cells.done, listed("done"), `${label}: Hoàn thành`);
    assert.equal(cells.overdue, listed("overdue"), `${label}: Quá hạn`);
    assert.equal(planProgress(cells).total, cells.all, `${label}: Tiến độ`);
    const spaces = spaceCounts(list, { view: "day", anchor: "2026-12-27", now, priorities: c.filters.priorities, search: c.search });
    assert.equal(spaces.total, cells.all, `${label}: Tất cả dự án`);
    assert.equal([...spaces.byKey.values()].reduce((a, b) => a + b, 0), cells.all, `${label}: tổng các dòng Không gian`);
  }
});
