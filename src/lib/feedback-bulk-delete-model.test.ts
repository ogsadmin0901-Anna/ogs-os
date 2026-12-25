import { test } from "node:test";
import assert from "node:assert/strict";
import {
  feedbackBulkDeleteTone,
  selectAllState,
  selectableVisibleIds,
  toggleSelectAll,
  toggleSelected,
} from "./feedback-bulk-delete-model";

const a = { id: "a", mine: true };
const b = { id: "b", mine: false };
const c = { id: "c", mine: true };
const d = { id: "d", mine: true };

test("feedbackBulkDeleteTone: xoá hết / có mục bỏ qua / không xoá được mục nào", () => {
  assert.equal(feedbackBulkDeleteTone({ deletedIds: ["a", "b"], denied: 0, missing: 0 }), "success");
  assert.equal(feedbackBulkDeleteTone({ deletedIds: ["a", "b"], denied: 1, missing: 0 }), "warning");
  assert.equal(feedbackBulkDeleteTone({ deletedIds: ["a"], denied: 0, missing: 2 }), "warning");
  assert.equal(feedbackBulkDeleteTone({ deletedIds: [], denied: 3, missing: 0 }), "error");
});

test("selectableVisibleIds: bỏ dòng không đủ quyền, bỏ nhóm thu gọn, bỏ trùng giữa các nhóm", () => {
  const groups = [
    { key: "g1", items: [a, b] },
    { key: "g2", items: [c, a] },
    { key: "g3", items: [d] },
  ];
  assert.deepEqual(selectableVisibleIds(groups, [], (f) => f.mine), ["a", "c", "d"]);
  assert.deepEqual(selectableVisibleIds(groups, ["g3"], (f) => f.mine), ["a", "c"]);
  assert.deepEqual(selectableVisibleIds(groups, ["g1", "g2", "g3"], (f) => f.mine), []);
});

test("selectAllState: none / some / all theo dòng đang thấy", () => {
  assert.equal(selectAllState([], ["a", "c"]), "none");
  assert.equal(selectAllState(["x"], ["a", "c"]), "none");
  assert.equal(selectAllState(["a"], ["a", "c"]), "some");
  assert.equal(selectAllState(["c", "a", "x"], ["a", "c"]), "all");
  assert.equal(selectAllState(["a"], []), "none");
});

test("toggleSelectAll: chọn thêm dòng đang thấy; đã chọn hết thì bỏ chọn các dòng đó, giữ mục khác", () => {
  assert.deepEqual(toggleSelectAll([], ["a", "c"]), ["a", "c"]);
  assert.deepEqual(toggleSelectAll(["a"], ["a", "c"]), ["a", "c"]);
  assert.deepEqual(toggleSelectAll(["x", "a", "c"], ["a", "c"]), ["x"]);
});

test("toggleSelected: tick / bỏ tick 1 dòng", () => {
  assert.deepEqual(toggleSelected([], "a"), ["a"]);
  assert.deepEqual(toggleSelected(["a", "b"], "a"), ["b"]);
});
