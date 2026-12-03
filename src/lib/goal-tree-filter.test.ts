// Test bộ lọc cây goal (/goals và tab OKRs ở /leaderboard — EXC-1949).
import { test } from "node:test";
import assert from "node:assert/strict";
import { quarterLabel } from "@/lib/date-range";
import { ALL, EMPTY_FILTERS, NONE, collectQuarters, filterGoalTree, isFiltering } from "./goal-tree-filter";
import type { GoalListNode } from "@/lib/goal-types";

function goal(id: string, endDate: string | null, children: GoalListNode[] = []): GoalListNode {
  return {
    id,
    title: `Goal ${id}`,
    status: "ON_TRACK" as GoalListNode["status"],
    score: null,
    owner: null,
    product: null,
    parentId: null,
    startDate: null,
    endDate: endDate ? new Date(endDate) : null,
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    lastUpdateAt: null,
    epicCount: 0,
    keyResults: [],
    children,
    canEdit: false,
    canDelete: false,
  };
}

const tree = [goal("a", "2026-03-31T00:00:00Z"), goal("b", "2026-12-31T00:00:00Z", [goal("c", "2026-06-30T00:00:00Z")]), goal("d", null)];

test("collectQuarters: lấy quý theo ngày mục tiêu, sắp theo thời gian", () => {
  assert.deepEqual(collectQuarters(tree), ["Q1/2026", "Q2/2026", "Q4/2026"]);
});

test("collectQuarters: quý thêm vào luôn có dù chưa có goal, không trùng", () => {
  assert.deepEqual(collectQuarters(tree, ["Q3/2026", "Q4/2026"]), ["Q1/2026", "Q2/2026", "Q3/2026", "Q4/2026"]);
  assert.deepEqual(collectQuarters([], ["Q4/2026"]), ["Q4/2026"]);
});

test("collectQuarters: bỏ giá trị không phải quý (Tất cả / Chưa đặt ngày / rác)", () => {
  assert.deepEqual(collectQuarters([], [ALL, NONE, "2026-Q4", ""]), []);
});

test("quarterLabel của ngày VN dạng YYYY-MM-DD ra đúng quý", () => {
  assert.equal(quarterLabel("2026-11-30"), "Q4/2026");
  assert.equal(quarterLabel("2027-01-01"), "Q1/2027");
  assert.equal(quarterLabel("2026-03-31"), "Q1/2026");
});

test("filterGoalTree: lọc theo quý giữ goal cha làm ngữ cảnh", () => {
  const out = filterGoalTree(tree, { ...EMPTY_FILTERS, quarter: "Q2/2026" });
  assert.equal(out.length, 1);
  assert.equal(out[0].id, "b");
  assert.equal(out[0].matched, false);
  assert.equal(out[0].children[0].id, "c");
  assert.equal(out[0].children[0].matched, true);
});

test("filterGoalTree: quý chưa có goal → danh sách trống; Tất cả → đủ", () => {
  assert.deepEqual(filterGoalTree(tree, { ...EMPTY_FILTERS, quarter: "Q3/2026" }), []);
  assert.equal(filterGoalTree(tree, EMPTY_FILTERS).length, 3);
  assert.equal(isFiltering({ ...EMPTY_FILTERS, quarter: "Q4/2026" }), true);
  assert.equal(isFiltering(EMPTY_FILTERS), false);
});
