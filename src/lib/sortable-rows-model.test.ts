import { test } from "node:test";
import assert from "node:assert/strict";
import { OUTSIDE_SLOP, dropIndexAt, indicatorTop, isInsideRows, moveItem, type RowBox } from "./sortable-rows-model";

// 4 dòng cao 44px liền nhau: 0–44, 44–88, 88–132, 132–176.
const rows: RowBox[] = [0, 44, 88, 132].map((top) => ({ top, height: 44 }));

test("isInsideRows: trong khung (cho lệch OUTSIDE_SLOP) là trong nhóm, ra xa hơn là ngoài nhóm", () => {
  assert.equal(isInsideRows(rows, 0), true);
  assert.equal(isInsideRows(rows, 176), true);
  assert.equal(isInsideRows(rows, -OUTSIDE_SLOP), true);
  assert.equal(isInsideRows(rows, -OUTSIDE_SLOP - 1), false);
  assert.equal(isInsideRows(rows, 176 + OUTSIDE_SLOP + 1), false);
  assert.equal(isInsideRows([], 0), false);
});

test("dropIndexAt: số dòng khác có điểm giữa phía trên con trỏ = chỉ số mới", () => {
  // Kéo dòng 0 xuống: qua điểm giữa dòng 1 (66) → 1; qua điểm giữa dòng 3 (154) → 3.
  assert.equal(dropIndexAt(rows, 0, 30), 0);
  assert.equal(dropIndexAt(rows, 0, 70), 1);
  assert.equal(dropIndexAt(rows, 0, 160), 3);
  // Kéo dòng 3 lên: trên điểm giữa dòng 0 (22) → 0.
  assert.equal(dropIndexAt(rows, 3, 10), 0);
  assert.equal(dropIndexAt(rows, 3, 50), 1);
  assert.equal(dropIndexAt(rows, 3, 170), 3);
});

test("dropIndexAt: ra ngoài nhóm → null (không thả được)", () => {
  assert.equal(dropIndexAt(rows, 1, -40), null);
  assert.equal(dropIndexAt(rows, 1, 400), null);
});

test("indicatorTop: vạch ở mép trên dòng đích khi kéo lên, mép dưới khi kéo xuống; tại chỗ / ngoài nhóm → không có vạch", () => {
  assert.equal(indicatorTop(rows, 3, 1), 44);
  assert.equal(indicatorTop(rows, 0, 2), 132);
  assert.equal(indicatorTop(rows, 2, 2), null);
  assert.equal(indicatorTop(rows, 2, null), null);
});

test("moveItem: chuyển phần tử, chỉ số sai giữ nguyên", () => {
  assert.deepEqual(moveItem(["a", "b", "c", "d"], 3, 0), ["d", "a", "b", "c"]);
  assert.deepEqual(moveItem(["a", "b", "c", "d"], 0, 2), ["b", "c", "a", "d"]);
  assert.deepEqual(moveItem(["a", "b"], 0, 5), ["a", "b"]);
  assert.deepEqual(moveItem(["a", "b"], 1, 1), ["a", "b"]);
});
