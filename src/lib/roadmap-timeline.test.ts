// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/roadmap-timeline.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRoadmapCards } from "@/lib/product-roadmap";
import { DEFAULT_ROADMAP_FILTERS, type RoadmapEpic, type RoadmapItem } from "@/lib/product-roadmap-types";
import type { TimelineGoal } from "@/lib/goal-types";
import {
  buildRoadmapAxis,
  lastDayYmd,
  monthAtOffset,
  monthIndex,
  monthKey,
  monthRangeLabel,
  parseMonthKey,
} from "@/lib/roadmap-months";
import { buildRoadmapTimeline, epicHealth, epicSchedule, packRows, NO_PRODUCT_LANE_KEY } from "@/lib/roadmap-timeline";
import { parseRoadmapView, roadmapViewSearch } from "@/lib/roadmap-view-params";
import { NO_GOAL_KEY } from "@/lib/timeline-goal-focus";

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const TODAY = d("2026-10-21");
const M = (y: number, m: number) => monthIndex(y, m);

function epic(id: string, over: Partial<RoadmapEpic> = {}): RoadmapEpic {
  return {
    id, key: `APP-${id.replace(/\D/g, "") || 1}`, title: `Epic ${id}`, status: "TODO", stage: "committed", spaceId: "s1",
    product: null, endDate: null, startDate: null, deadline: null, createdAt: new Date("2026-08-10T03:00:00Z"), dateIssue: false,
    goalId: null, assignee: null, roadmapStage: null, roadmapRank: null, ...over,
  };
}

function item(id: string, parentId: string, over: Partial<RoadmapItem> = {}): RoadmapItem {
  return {
    id, key: `APP-${100 + Number(id.replace(/\D/g, "") || 0)}`, title: `Việc ${id}`, status: "TODO", stage: "committed",
    type: null, parentId, sprintStatus: null, sprintStart: null, sprintEnd: null, assignee: null, ...over,
  };
}

const goal = (id: string, over: Partial<TimelineGoal> = {}): TimelineGoal => ({
  id, title: `Goal ${id}`, status: "ON_TRACK", score: null, startDate: d("2026-09-01"), endDate: d("2026-12-31"), owner: null, ...over,
});

const card = (e: RoadmapEpic, items: RoadmapItem[] = []) => buildRoadmapCards({ epics: [e], items })[0];

test("trục theo tháng: 1 tháng trước → 9 tháng sau, nhóm theo quý, vị trí hôm nay", () => {
  const axis = buildRoadmapAxis({ zoom: "month", from: null, today: TODAY });
  assert.equal(axis.start, M(2026, 9));
  assert.equal(axis.months, 11);
  assert.deepEqual(axis.columns.map((c) => c.label).slice(0, 5), ["T9", "T10", "T11", "T12", "T1"]);
  assert.deepEqual(axis.groups.map((g) => [g.label, g.months]), [["Q3/2026", 1], ["Q4/2026", 3], ["Q1/2027", 3], ["Q2/2027", 3], ["Q3/2027", 1]]);
  assert.equal(axis.columns.find((c) => c.current)?.key, "2026-10");
  assert.ok(axis.todayAt !== null && Math.abs(axis.todayAt - (1 + 20.5 / 31) / 11) < 1e-9);
});

test("trục theo quý: 8 quý từ quý trước; ?from= lùi về đầu quý", () => {
  const axis = buildRoadmapAxis({ zoom: "quarter", from: null, today: TODAY });
  assert.equal(axis.start, M(2026, 7));
  assert.equal(axis.columns.length, 8);
  assert.deepEqual(axis.columns.slice(0, 2).map((c) => [c.label, c.sub, c.current]), [["Q3", "T7 – T9", false], ["Q4", "T10 – T12", true]]);
  assert.deepEqual(axis.groups.map((g) => g.label), ["2026", "2027", "2028"]);
  assert.equal(buildRoadmapAxis({ zoom: "quarter", from: M(2027, 2), today: TODAY }).start, M(2027, 1));
  assert.equal(buildRoadmapAxis({ zoom: "month", from: M(2027, 2), today: TODAY }).todayAt, null);
});

test("tháng: khoá, nhãn khoảng, ngày cuối tháng, toạ độ → tháng", () => {
  assert.equal(monthKey(M(2026, 10)), "2026-10");
  assert.equal(parseMonthKey("2026-13"), null);
  assert.equal(parseMonthKey("1999-01"), null);
  assert.equal(monthRangeLabel(M(2026, 10), M(2026, 12)), "T10 – T12/2026");
  assert.equal(monthRangeLabel(M(2026, 11), M(2027, 2)), "T11/2026 – T2/2027");
  assert.equal(lastDayYmd(M(2028, 2)), "2028-02-29");
  const axis = { start: M(2026, 9), months: 11 };
  assert.equal(monthAtOffset(axis, 0, 1100), M(2026, 9));
  assert.equal(monthAtOffset(axis, 250, 1100), M(2026, 11));
  assert.equal(monthAtOffset(axis, 5000, 1100), M(2027, 7));
});

test("lịch epic: ngày riêng → sprint việc con → tháng tạo; chưa có ngày → null; thanh ngược", () => {
  const own = epicSchedule(card(epic("e1", { startDate: d("2026-10-05"), endDate: d("2026-12-20") })));
  assert.deepEqual(own && [own.start, own.end, own.startFrom, own.endFrom, own.own], [M(2026, 10), M(2026, 12), "epic", "epic", true]);
  const endOnly = epicSchedule(card(epic("e2", { endDate: d("2026-11-30") })));
  assert.deepEqual(endOnly && [endOnly.start, endOnly.startFrom], [M(2026, 8), "created"]);
  const startOnly = epicSchedule(card(epic("e3", { startDate: d("2027-01-15") })));
  assert.deepEqual(startOnly && [startOnly.start, startOnly.end, startOnly.endFrom], [M(2027, 1), M(2027, 1), "start"]);
  const sprint = epicSchedule(card(epic("e4"), [
    item("i1", "e4", { sprintStart: d("2026-10-13"), sprintEnd: d("2026-10-26") }),
    item("i2", "e4", { sprintStart: d("2026-11-09"), sprintEnd: d("2026-11-22") }),
  ]));
  assert.deepEqual(sprint && [sprint.start, sprint.end, sprint.startFrom, sprint.endFrom, sprint.own], [M(2026, 10), M(2026, 11), "sprint", "sprint", false]);
  const deadline = epicSchedule(card(epic("e5", { startDate: d("2026-10-01"), deadline: d("2027-02-10") })));
  assert.deepEqual(deadline && [deadline.end, deadline.endFrom], [M(2027, 2), "deadline"]);
  assert.equal(epicSchedule(card(epic("e6"))), null);
  const reversed = epicSchedule(card(epic("e7", { startDate: d("2027-03-01"), endDate: d("2026-12-01") })));
  assert.deepEqual(reversed && [reversed.start, reversed.end], [M(2026, 12), M(2027, 3)]);
});

test("sức khoẻ: xong, quá hạn, chưa bắt đầu, chậm, đúng tiến độ", () => {
  const health = (e: RoadmapEpic, items: RoadmapItem[] = []) => {
    const c = card(e, items);
    return epicHealth(c, epicSchedule(c)!, TODAY).health;
  };
  assert.equal(health(epic("a", { status: "DONE", endDate: d("2026-09-01") })), "done");
  assert.equal(health(epic("b", { endDate: d("2026-10-10") })), "overdue");
  assert.equal(health(epic("c", { startDate: d("2026-12-01"), endDate: d("2027-01-31") })), "not-started");
  const items = [item("1", "d", { status: "DONE" }), ...["2", "3", "4", "5"].map((i) => item(i, "d"))];
  assert.equal(health(epic("d", { startDate: d("2026-09-01"), endDate: d("2026-11-15") }), items), "behind");
  assert.equal(health(epic("e", { status: "IN_PROGRESS", startDate: d("2026-10-01"), endDate: d("2026-12-31") }), items.map((i) => ({ ...i, parentId: "e" }))), "on-track");
  assert.match(epicHealth(card(epic("f", { endDate: d("2026-10-11") })), epicSchedule(card(epic("f", { endDate: d("2026-10-11") })))!, TODAY).reason, /^Quá hạn 10 ngày/);
});

test("xếp hàng: thanh chồng nhau xuống hàng mới, tháng kề nhau dùng chung hàng", () => {
  assert.deepEqual(packRows([{ start: 1, end: 3 }, { start: 2, end: 4 }, { start: 4, end: 5 }, { start: 5, end: 6 }]), { rows: [0, 1, 0, 1], count: 2 });
});

test("dòng thời gian: làn goal + chưa gắn goal, kệ chưa lên lịch, ngoài trục, mốc trong trục", () => {
  const axis = buildRoadmapAxis({ zoom: "month", from: null, today: TODAY });
  const goals = [goal("g1"), goal("g2", { endDate: d("2028-06-30") })];
  const data = {
    epics: [
      epic("e1", { goalId: "g1", startDate: d("2026-10-01"), endDate: d("2026-12-31") }),
      epic("e2", { goalId: "g1", startDate: d("2026-11-01"), endDate: d("2027-01-31") }),
      epic("e3", { goalId: "g1" }),
      epic("e4", { goalId: "g2", startDate: d("2028-01-01"), endDate: d("2028-03-31") }),
      epic("e5", { startDate: d("2025-01-01"), endDate: d("2025-03-31") }),
      epic("e6", { status: "DONE", goalId: "g1", endDate: d("2026-10-01") }),
    ],
    items: [],
    goals,
    releases: [{ id: "r1", name: "v2.0", status: "PLANNING" as const, releaseDate: d("2026-11-15") }, { id: "r2", name: "v9", status: "PLANNING" as const, releaseDate: d("2029-01-01") }],
  };
  const tl = buildRoadmapTimeline({ data, filters: DEFAULT_ROADMAP_FILTERS, mode: "goal", axis, today: TODAY });
  assert.deepEqual(tl.lanes.map((l) => l.key), ["g1", "g2", NO_GOAL_KEY]);
  const g1 = tl.lanes[0];
  assert.deepEqual(g1.bars.map((b) => [b.card.epic.id, b.row]), [["e1", 0], ["e2", 1]]);
  assert.equal(g1.unscheduled, 1);
  assert.deepEqual(tl.shelf.map((s) => [s.card.epic.id, s.laneTitle]), [["e3", "Goal g1"]]);
  assert.deepEqual([tl.lanes[1].after.count, tl.lanes[1].after.nearest], [1, M(2028, 1)]);
  assert.deepEqual([tl.lanes[2].before.count, tl.lanes[2].before.nearest], [1, M(2025, 3)]);
  assert.deepEqual(tl.milestones.map((m) => m.key), ["release:r1", "goal:g1"]);
  assert.deepEqual(tl.totals, { epics: 5, scheduled: 4, unscheduled: 1, items: 0, doneItems: 0, hiddenDoneEpics: 1 });

  const byProduct = buildRoadmapTimeline({
    data: { ...data, epics: [epic("p1", { product: { id: "pb", name: "Scoreboard" } }), epic("p2", { product: { id: "pa", name: "Arena App" } }), epic("p3")] },
    filters: { ...DEFAULT_ROADMAP_FILTERS, showDone: true }, mode: "product", axis, today: TODAY,
  });
  assert.deepEqual(byProduct.lanes.map((l) => l.key), ["pa", "pb", NO_PRODUCT_LANE_KEY]);
});

test("URL kiểu xem: mặc định không ghi; đổi thu phóng bỏ ?from=; giữ tham số khác", () => {
  assert.deepEqual(parseRoadmapView(new URLSearchParams("")), { view: "timeline", zoom: "month", from: null, lanes: "goal" });
  assert.equal(roadmapViewSearch("?product=p1", { view: "board" }), "?product=p1&view=board");
  assert.equal(roadmapViewSearch("?view=board&q=abc", { view: "timeline" }), "?q=abc");
  assert.equal(roadmapViewSearch("?from=2027-01", { zoom: "quarter" }), "?zoom=quarter");
  assert.equal(roadmapViewSearch("", { from: M(2027, 1), lanes: "product" }), "?from=2027-01&lanes=product");
});
