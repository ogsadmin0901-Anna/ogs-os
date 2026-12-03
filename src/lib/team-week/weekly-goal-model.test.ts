import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildGoalItems,
  buildGoalProject,
  buildGoalTargets,
  goalDialogTitle,
  goalStripLabel,
  goalWorkItemIds,
  linkPeopleToProjects,
  noProjectMessage,
  planWeekOf,
  projectGoalLine,
  projectOfItem,
  readableItemProjects,
  sortByProjectName,
  weekRangeLabel,
  type GoalCheckInSource,
  type GoalPlanItemSource,
} from "./weekly-goal-model";

const person = (id: string, name = id) => ({ id, name, avatarUrl: null });

const planItem = (over: Partial<GoalPlanItemSource> & { id: string }): GoalPlanItemSource => ({
  key: over.id.toUpperCase(),
  title: `Việc ${over.id}`,
  spaceId: "s1",
  status: "TODO",
  projectId: "P",
  assignee: null,
  ...over,
});

const checkIn = (over: Partial<GoalCheckInSource> = {}): GoalCheckInSource => ({
  weekStart: "2026-11-17",
  direction: "Chốt 5 club",
  targets: [],
  planItems: [],
  ...over,
});

test("planWeekOf: Goal tuần 24/11 lấy plan ghi ở check-in tuần 17/11, qua năm vẫn đúng", () => {
  assert.equal(planWeekOf("2026-11-24"), "2026-11-17");
  assert.equal(planWeekOf("2027-01-04"), "2026-12-28");
});

test("goalDialogTitle: tiêu đề có tên người và tuần dd/mm–dd/mm", () => {
  assert.equal(goalDialogTitle("Nguyễn Văn B", "2026-11-24"), "Goal tuần · Nguyễn Văn B · 24/11–30/11");
  assert.equal(goalDialogTitle("C", "2026-12-28"), "Goal tuần · C · 28/12–03/01");
  assert.equal(noProjectMessage("C"), "Tuần này C chưa gắn với dự án nào.");
});

test("goalWorkItemIds: subtask tính theo việc cha, không trùng", () => {
  const ids = goalWorkItemIds([
    { kind: "item", id: "a", parent: null },
    { kind: "subtask", id: "x", parent: { id: "a" } },
    { kind: "subtask", id: "y", parent: { id: "b" } },
    { kind: "subtask", id: "z", parent: null },
  ]);
  assert.deepEqual(ids, ["a", "b"]);
});

test("projectOfItem: Epic gần nhất trên đường cha; không thuộc Epic dự án nào → null", () => {
  assert.equal(projectOfItem({ selfProjectId: null, parentProjectId: "P", grandparentProjectId: null }), "P");
  assert.equal(projectOfItem({ selfProjectId: null, parentProjectId: null, grandparentProjectId: "Q" }), "Q");
  assert.equal(projectOfItem({ selfProjectId: "E", parentProjectId: "P", grandparentProjectId: null }), "E");
  assert.equal(projectOfItem({ selfProjectId: null, parentProjectId: null, grandparentProjectId: null }), null);
});

test("linkPeopleToProjects (AC1, AC2): PIC không có việc vẫn gắn dự án; người làm 2 dự án gắn cả 2; người không gắn → rỗng", () => {
  const map = linkPeopleToProjects({
    personIds: ["A", "B", "C"],
    personItems: new Map([
      ["A", []],
      ["B", ["us1", "us2", "us1"]],
      ["C", ["free"]],
    ]),
    itemProject: new Map([
      ["us1", "P"],
      ["us2", "Q"],
      ["free", null],
    ]),
    projects: [
      { id: "P", ownerId: "A" },
      { id: "Q", ownerId: null },
    ],
    readable: new Set(["P", "Q"]),
  });
  assert.deepEqual(map.get("A"), ["P"]);
  assert.deepEqual(map.get("B"), ["P", "Q"]);
  assert.deepEqual(map.get("C"), []);
});

test("linkPeopleToProjects (AC5): dự án người xem không đọc được thì bỏ hẳn", () => {
  const map = linkPeopleToProjects({
    personIds: ["B"],
    personItems: new Map([["B", ["us1", "us2"]]]),
    itemProject: new Map([
      ["us1", "P"],
      ["us2", "Q"],
    ]),
    projects: [{ id: "Q", ownerId: "B" }],
    readable: new Set(["P"]),
  });
  assert.deepEqual(map.get("B"), ["P"]);
});

test("buildGoalTargets: Đặt = mức tăng ở plan tuần trước; tuần này chưa check-in → Đạt null", () => {
  const plan = checkIn({
    targets: [{ targetId: "t1", name: "Club", unit: "club", planned: 3, actualBefore: 0, actualAfter: 10, nextIncrease: 5 }],
  });
  assert.deepEqual(buildGoalTargets(plan, null), [{ key: "id:t1", name: "Club", unit: "club", planned: 5, achieved: null }]);
});

test("buildGoalTargets: tuần này đã check-in → Đạt = số mới − số đầu tuần (làm tròn 2 số lẻ)", () => {
  const plan = checkIn({ targets: [{ targetId: "t1", name: "Doanh thu", unit: "tr", planned: null, actualBefore: null, actualAfter: 1.1, nextIncrease: 2 }] });
  const current = checkIn({
    weekStart: "2026-11-24",
    targets: [{ targetId: "t1", name: "Doanh thu", unit: "tr", planned: 2, actualBefore: 1.1, actualAfter: 1.3, nextIncrease: 1 }],
  });
  assert.deepEqual(buildGoalTargets(plan, current), [{ key: "id:t1", name: "Doanh thu", unit: "tr", planned: 2, achieved: 0.2 }]);
});

test("buildGoalTargets (mục 8): chưa có check-in tuần trước → Đặt null, vẫn có Đạt; chỉ tiêu đã xoá khớp theo tên", () => {
  const current = checkIn({
    targets: [
      { targetId: null, name: "Người đăng ký", unit: null, planned: 10, actualBefore: 5, actualAfter: 9, nextIncrease: 0 },
    ],
  });
  assert.deepEqual(buildGoalTargets(null, current), [{ key: "name:người đăng ký", name: "Người đăng ký", unit: null, planned: null, achieved: 4 }]);
  assert.deepEqual(buildGoalTargets(null, null), []);
});

test("buildGoalItems: bỏ US đã chuyển khỏi dự án; US của người đang xem lên đầu, rồi chưa xong trước, rồi theo mã", () => {
  const plan = checkIn({
    planItems: [
      planItem({ id: "exc-10", key: "EXC-10", status: "DONE", assignee: person("A") }),
      planItem({ id: "exc-9", key: "EXC-9", assignee: person("A") }),
      planItem({ id: "exc-12", key: "EXC-12", assignee: person("B") }),
      planItem({ id: "exc-11", key: "EXC-11", projectId: "Q", assignee: person("B") }),
      planItem({ id: "exc-12", key: "EXC-12", assignee: person("B") }),
    ],
  });
  const items = buildGoalItems("P", plan, "B");
  assert.deepEqual(
    items.map((i) => [i.key, i.mine, i.done]),
    [
      ["EXC-12", true, false],
      ["EXC-9", false, false],
      ["EXC-10", false, true],
    ],
  );
  assert.deepEqual(buildGoalItems("P", null, "B"), []);
});

test("buildGoalProject (AC3, AC4): có plan → định hướng + Xong x/y; chưa check-in → định hướng null", () => {
  const plan = checkIn({
    direction: "  Chốt 5 club  ",
    planItems: [planItem({ id: "a", status: "DONE" }), planItem({ id: "b" })],
  });
  const p = buildGoalProject({ id: "P", name: "P", spaceId: "s1", plan, current: null }, "B");
  assert.equal(p.direction, "Chốt 5 club");
  assert.equal(p.checkedIn, false);
  assert.equal(p.doneCount, 1);
  assert.equal(p.items.length, 2);

  const r = buildGoalProject({ id: "R", name: "R", spaceId: "s1", plan: null, current: null }, "B");
  assert.equal(r.direction, null);
  assert.deepEqual(r.targets, []);
  assert.deepEqual(r.items, []);

  const blank = buildGoalProject({ id: "R", name: "R", spaceId: "s1", plan: checkIn({ direction: "   " }), current: checkIn() }, "B");
  assert.equal(blank.direction, null);
  assert.equal(blank.checkedIn, true);
});

test("sortByProjectName: A→Z theo tiếng Việt, số theo giá trị", () => {
  const names = sortByProjectName([
    { id: "1", name: "Đà Nẵng" },
    { id: "2", name: "an giang" },
    { id: "3", name: "Club 10" },
    { id: "4", name: "Club 9" },
  ]).map((p) => p.name);
  assert.deepEqual(names, ["an giang", "Club 9", "Club 10", "Đà Nẵng"]);
});

test("readableItemProjects (EXC-1840 mục 8): chỉ giữ việc thuộc dự án người xem đọc được; việc không thuộc dự án bỏ", () => {
  const map = new Map<string, string | null>([
    ["a", "P"],
    ["b", "Q"],
    ["c", null],
  ]);
  assert.deepEqual(readableItemProjects(map, new Set(["P"])), { a: "P" });
  assert.deepEqual(readableItemProjects(new Map(), new Set(["P"])), {});
});

test("goalStripLabel (AC7): tên các dự án, không có → Chưa có Goal tuần", () => {
  assert.equal(goalStripLabel([{ name: "P" }, { name: "Q" }]), "P · Q");
  assert.equal(goalStripLabel([]), "Chưa có Goal tuần");
});

// ---------- EXC-1877: dòng định hướng đầu nhóm dự án ----------

test("projectGoalLine: chưa có Goal tuần → không bấm được; có → 'Định hướng: …' 1 dòng", () => {
  assert.deepEqual(projectGoalLine({ hasGoal: false, direction: null }), { text: "Chưa có Goal tuần", clickable: false });
  assert.deepEqual(projectGoalLine({ hasGoal: true, direction: "Chốt\n5 club" }), { text: "Định hướng: Chốt 5 club", clickable: true });
  assert.deepEqual(projectGoalLine({ hasGoal: true, direction: null }), { text: "Chưa có định hướng tuần", clickable: true });
});

test("weekRangeLabel / goalDialogTitle theo tên dự án", () => {
  assert.equal(weekRangeLabel("2026-11-23"), "23/11–29/11");
  assert.equal(goalDialogTitle("Phát triển", "2026-11-23"), "Goal tuần · Phát triển · 23/11–29/11");
});
