// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/product-roadmap.test.ts src/lib/product-roadmap-filters.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { validPlanDate } from "@/lib/product-scope";
import { buildRoadmapBoard, deriveRoadmapStage, effectiveGroup } from "@/lib/product-roadmap";
import { RANK_STEP, insertIntoCell, planRoadmapRanks } from "@/lib/product-roadmap-rank";
import { DEFAULT_ROADMAP_FILTERS, type RoadmapEpic, type RoadmapFilters, type RoadmapItem } from "@/lib/product-roadmap-types";
import type { TimelineGoal } from "@/lib/goal-types";
import { NO_GOAL_KEY } from "@/lib/timeline-goal-focus";

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const TODAY = d("2026-10-21");

function epic(id: string, over: Partial<RoadmapEpic> = {}): RoadmapEpic {
  return {
    id, key: `APP-${id.replace(/\D/g, "") || 1}`, title: `Epic ${id}`, status: "TODO", stage: "committed", spaceId: "s1",
    product: null, endDate: null, startDate: null, deadline: null, createdAt: d("2026-09-01"), dateIssue: false, goalId: null,
    assignee: null, roadmapStage: null, roadmapRank: null, ...over,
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

const filters = (over: Partial<RoadmapFilters> = {}): RoadmapFilters => ({ ...DEFAULT_ROADMAP_FILTERS, ...over });

function board(epics: RoadmapEpic[], items: RoadmapItem[], f: RoadmapFilters = filters(), opts: { goals?: TimelineGoal[]; canViewGoals?: boolean } = {}) {
  return buildRoadmapBoard({ data: { epics, items, goals: opts.goals ?? [], canViewGoals: opts.canViewGoals ?? true }, filters: f, today: TODAY });
}

const ids = (cards: { epic: { id: string } }[]) => cards.map((c) => c.epic.id);

test("tự xếp: đang thực hiện / sprint đang chạy → Đang làm; ngày kết thúc / sprint sắp tới → Tiếp theo; còn lại → Chưa lên lịch", () => {
  assert.deepEqual(deriveRoadmapStage({ status: "IN_PROGRESS", endDate: null }, []), { stage: "NOW", reason: "epic-in-progress" });
  assert.deepEqual(deriveRoadmapStage({ status: "TODO", endDate: d("2026-12-01") }, [{ sprintStatus: "ACTIVE" }]), { stage: "NOW", reason: "active-sprint" });
  assert.deepEqual(deriveRoadmapStage({ status: "TODO", endDate: d("2026-12-01") }, []), { stage: "NEXT", reason: "end-date" });
  assert.deepEqual(deriveRoadmapStage({ status: "TODO", endDate: null }, [{ sprintStatus: "PLANNING" }]), { stage: "NEXT", reason: "planned-sprint" });
  assert.deepEqual(deriveRoadmapStage({ status: "TODO", endDate: null }, [{ sprintStatus: "COMPLETED" }]), { stage: "UNSCHEDULED", reason: "nothing" });
});

test("cột chọn tay thắng tự xếp; việc chưa quyết định không kéo epic sang Đang làm và không tính tiến độ", () => {
  const epics = [epic("e1", { roadmapStage: "LATER", status: "IN_PROGRESS" }), epic("e2")];
  const items = [
    item("i1", "e2", { stage: "undecided", sprintStatus: "ACTIVE" }),
    item("i2", "e2", { status: "DONE" }),
    item("i3", "e2", { status: "IN_PROGRESS" }),
  ];
  const lane = board(epics, items).lanes[0];
  assert.deepEqual(ids(lane.cells.LATER), ["e1"]);
  assert.equal(lane.cells.LATER[0].reason, "manual");
  const e2 = lane.cells.UNSCHEDULED[0];
  assert.equal(e2.epic.id, "e2");
  assert.deepEqual(e2.progress, { total: 2, done: 1, inProgress: 1, pending: 1 });
  assert.deepEqual(e2.children.map((c) => c.id), ["i3", "i2"]);
});

test("epic đã xong ẩn mặc định (đếm hiddenDoneEpics); bật 'Hiện việc đã xong' → cột Đã xong; epic chưa quyết định không lên bảng", () => {
  const epics = [epic("e1", { status: "DONE" }), epic("e2", { stage: "undecided" }), epic("e3")];
  const hidden = board(epics, []);
  assert.equal(hidden.totals.epics, 1);
  assert.equal(hidden.totals.hiddenDoneEpics, 1);
  assert.equal(hidden.lanes[0].done.length, 0);
  const shown = board(epics, [], filters({ showDone: true }));
  assert.deepEqual(ids(shown.lanes[0].done), ["e1"]);
  assert.equal(shown.totals.doneEpics, 1);
  assert.equal(shown.totals.perStage.UNSCHEDULED, 1);
});

test("thứ tự trong ô: đã xếp tay (rank) trước, rồi ngày kết thúc gần, rồi mã", () => {
  const epics = [
    epic("e1", { endDate: d("2026-12-01") }), epic("e2", { roadmapRank: 2048, endDate: d("2027-01-01") }),
    epic("e3", { endDate: d("2026-11-01") }), epic("e4", { roadmapRank: 1024, endDate: d("2027-02-01") }),
  ];
  assert.deepEqual(ids(board(epics, []).lanes[0].cells.NEXT), ["e4", "e2", "e3", "e1"]);
});

test("tìm kiếm / người phụ trách giữ thẻ khi epic hoặc 1 việc con khớp", () => {
  const me = { id: "u1", name: "Tôi" };
  const epics = [epic("e1"), epic("e2", { assignee: me }), epic("e3")];
  const items = [item("i1", "e1", { assignee: me }), item("i9", "e3", { title: "Đăng nhập Google" })];
  assert.deepEqual(ids(board(epics, items, filters({ assignees: ["u1"] })).lanes[0].cells.UNSCHEDULED).sort(), ["e1", "e2"]);
  assert.deepEqual(ids(board(epics, items, filters({ q: "google" })).lanes[0].cells.UNSCHEDULED), ["e3"]);
  assert.deepEqual(ids(board(epics, items, filters({ q: "app-2" })).lanes[0].cells.UNSCHEDULED), ["e2"]);
});

test("hàng theo goal: xếp theo độ liên quan rồi 'Chưa gắn goal'; không có goals.view → 1 hàng", () => {
  const goals = [goal("g1", { status: "DONE" }), goal("g2")];
  const epics = [epic("e1", { goalId: "g1" }), epic("e2", { goalId: "g2" }), epic("e3"), epic("e4", { goalId: "gone" })];
  const b = board(epics, [], filters(), { goals });
  assert.deepEqual(b.lanes.map((l) => l.key), ["g2", "g1", NO_GOAL_KEY]);
  assert.equal(b.lanes[2].count, 2);
  assert.equal(effectiveGroup("goal", false), "none");
  assert.deepEqual(board(epics, [], filters(), { goals, canViewGoals: false }).lanes.map((l) => l.kind), ["all"]);
  assert.deepEqual(board(epics, [], filters({ group: "none" }), { goals }).lanes.map((l) => l.key), ["all"]);
});

test("planRoadmapRanks: thả giữa 2 thẻ đã xếp → chỉ ghi điểm giữa; đầu / cuối ô → ± bước", () => {
  const order = [{ id: "a", rank: 1024 }, { id: "x", rank: null }, { id: "b", rank: 2048 }];
  assert.deepEqual(planRoadmapRanks(order, "x"), [{ id: "x", rank: 1536 }]);
  assert.deepEqual(planRoadmapRanks([{ id: "x", rank: 9 }, { id: "a", rank: 1024 }], "x"), [{ id: "x", rank: 0 }]);
  assert.deepEqual(planRoadmapRanks([{ id: "a", rank: 1024 }, { id: "x", rank: null }], "x"), [{ id: "x", rank: 2048 }]);
  assert.deepEqual(planRoadmapRanks([{ id: "x", rank: null }], "x"), [{ id: "x", rank: RANK_STEP }]);
});

test("planRoadmapRanks: thẻ chưa xếp phía sau giữ null; phía trước chưa xếp / khe hẹp → đánh số lại đoạn đầu", () => {
  // x trước các thẻ chưa xếp → chỉ x có rank.
  assert.deepEqual(planRoadmapRanks([{ id: "x", rank: null }, { id: "a", rank: null }, { id: "b", rank: null }], "x"), [{ id: "x", rank: RANK_STEP }]);
  // x sau 2 thẻ chưa xếp → a, b, x được đánh số; c (sau x, chưa xếp) giữ null.
  assert.deepEqual(
    planRoadmapRanks([{ id: "a", rank: null }, { id: "b", rank: null }, { id: "x", rank: 5 }, { id: "c", rank: null }], "x"),
    [{ id: "a", rank: 1024 }, { id: "b", rank: 2048 }, { id: "x", rank: 3072 }],
  );
  const tight = planRoadmapRanks([{ id: "a", rank: 1 }, { id: "x", rank: null }, { id: "b", rank: 1 + 1e-9 }], "x");
  assert.deepEqual(tight, [{ id: "a", rank: 1024 }, { id: "x", rank: 2048 }, { id: "b", rank: 3072 }]);
  assert.deepEqual(planRoadmapRanks([{ id: "a", rank: 1 }], "missing"), []);
});

test("insertIntoCell: chèn trước thẻ đích, không thấy / null → cuối", () => {
  assert.deepEqual(insertIntoCell(["a", "x", "b"], "x", "a"), ["x", "a", "b"]);
  assert.deepEqual(insertIntoCell(["a", "b"], "x", null), ["a", "b", "x"]);
  assert.deepEqual(insertIntoCell(["a", "b"], "x", "zzz"), ["a", "b", "x"]);
});

test("validPlanDate: bỏ năm ngoài 2000–2100", () => {
  assert.equal(validPlanDate(new Date("0202-03-01T00:00:00Z")), null);
  assert.equal(validPlanDate(new Date("2206-03-01T00:00:00Z")), null);
  assert.equal(validPlanDate(null), null);
  assert.ok(validPlanDate(d("2026-03-01")));
});
