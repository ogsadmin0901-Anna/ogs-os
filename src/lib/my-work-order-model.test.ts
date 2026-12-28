import { test } from "node:test";
import assert from "node:assert/strict";
import { applyManualOrder, maxRank, parseMyWorkSort, parseOrderKey, planRanks, rankPrefix } from "./my-work-order-model";
import { moveItem } from "./sortable-rows-model";

const id = (k: string) => k;
const ranksOf = (o: Record<string, number>) => new Map(Object.entries(o));

/** Áp kết quả planRanks lên bảng số rồi xếp lại khối như màn hình làm. */
function afterDrag(order: string[], ranks: Map<string, number>, from: number, to: number, globalMax = maxRank(ranks)) {
  const next = moveItem(order, from, to);
  const moved = order[from];
  const keys = rankPrefix(next, moved, (k) => ranks.has(k));
  const updates = planRanks({ keys, moved, ranks, globalMax });
  const merged = new Map([...ranks, ...updates]);
  return { shown: applyManualOrder(order, id, merged), updates, merged };
}

test("parseMyWorkSort: mặc định Theo hạn, giá trị lạ → Theo hạn", () => {
  assert.equal(parseMyWorkSort(undefined), "due");
  assert.equal(parseMyWorkSort("manual"), "manual");
  assert.equal(parseMyWorkSort("xyz"), "due");
});

test("parseOrderKey: chỉ nhận item:/subtask:<id>", () => {
  assert.deepEqual(parseOrderKey("item:abc"), { kind: "item", id: "abc" });
  assert.deepEqual(parseOrderKey("subtask:x1"), { kind: "subtask", id: "x1" });
  assert.equal(parseOrderKey("deal:abc"), null);
  assert.equal(parseOrderKey("item:"), null);
  assert.equal(parseOrderKey("abc"), null);
  assert.equal(parseOrderKey(`item:${"a".repeat(41)}`), null);
});

test("applyManualOrder (AC5): việc đã kéo đứng trước theo số, việc chưa kéo đứng sau giữ thứ tự theo hạn", () => {
  // Thứ tự theo hạn: a b c d e; đã kéo: d (1), b (2).
  const shown = applyManualOrder(["a", "b", "c", "d", "e"], id, ranksOf({ d: 1, b: 2 }));
  assert.deepEqual(shown, ["d", "b", "a", "c", "e"]);
});

test("applyManualOrder: trùng số giữ thứ tự cũ; số của việc không có trong khối (đã xoá / ẩn) bị bỏ qua", () => {
  assert.deepEqual(applyManualOrder(["a", "b", "c"], id, ranksOf({ c: 1, b: 1, gone: 0 })), ["b", "c", "a"]);
});

test("rankPrefix: tới dòng vừa kéo hoặc dòng cuối cùng đã có số", () => {
  // Đã có số: x, y. Kéo u (chưa có số) lên đầu → đoạn u x y.
  assert.deepEqual(rankPrefix(["u", "x", "y", "v"], "u", (k) => k === "x" || k === "y"), ["u", "x", "y"]);
  // Kéo x xuống sau v (chưa có số) → đoạn tới x.
  assert.deepEqual(rankPrefix(["y", "u", "v", "x", "w"], "x", (k) => k === "x" || k === "y"), ["y", "u", "v", "x"]);
});

test("planRanks: lần kéo đầu tiên trong khối (chưa ai có số) — kéo c lên đầu chỉ ghi 1 dòng", () => {
  const { shown, updates } = afterDrag(["a", "b", "c"], new Map(), 2, 0);
  assert.deepEqual(shown, ["c", "a", "b"]);
  assert.deepEqual([...updates.keys()], ["c"]);
});

test("planRanks: các dòng đã có số tăng dần → chỉ ghi dòng vừa kéo, số ở giữa 2 dòng kề", () => {
  const ranks = ranksOf({ a: 1, b: 2, c: 3, d: 4 });
  const { shown, updates } = afterDrag(["a", "b", "c", "d"], ranks, 3, 1);
  assert.deepEqual(shown, ["a", "d", "b", "c"]);
  assert.deepEqual([...updates.entries()], [["d", 1.5]]);
});

test("planRanks: kéo việc chưa có số xuống giữa các việc chưa có số → các dòng phía trên nhận số, dòng phía dưới vẫn theo hạn", () => {
  const ranks = ranksOf({ a: 1 });
  // Đang hiện: a (đã kéo) · b c d e (theo hạn). Kéo e lên giữa b và c.
  const { shown, merged } = afterDrag(["a", "b", "c", "d", "e"], ranks, 4, 2);
  assert.deepEqual(shown, ["a", "b", "e", "c", "d"]);
  assert.equal(merged.has("c"), false);
  assert.equal(merged.has("d"), false);
});

test("planRanks: việc ẩn (lọc / khối khác) giữ nguyên số — chỉ ghi dòng đang hiện", () => {
  // h (đang ẩn) có số 2 nằm giữa a và b.
  const ranks = ranksOf({ a: 1, h: 2, b: 3, c: 4 });
  const { updates, merged } = afterDrag(["a", "b", "c"], ranks, 2, 0);
  assert.equal(updates.has("h"), false);
  assert.equal(merged.get("h"), 2);
  assert.deepEqual(applyManualOrder(["a", "b", "c"], id, merged), ["c", "a", "b"]);
});

test("planRanks: hết chỗ chèn / số trùng → ghi lại số cho đoạn đầu khối, vẫn đúng thứ tự", () => {
  const tight = ranksOf({ a: 1, b: 1 + 1e-7, c: 5 });
  const r1 = afterDrag(["a", "b", "c"], tight, 2, 1);
  assert.deepEqual(r1.shown, ["a", "c", "b"]);
  const dup = ranksOf({ a: 3, b: 3, c: 3 });
  const r2 = afterDrag(["a", "b", "c"], dup, 0, 2);
  assert.deepEqual(r2.shown, ["b", "c", "a"]);
});

test("planRanks: thả lại đúng chỗ cũ không ghi gì khi đã có số", () => {
  const ranks = ranksOf({ a: 1, b: 2 });
  const { updates } = afterDrag(["a", "b"], ranks, 1, 1);
  assert.equal(updates.size, 0);
});

test("planRanks: nhiều lần kéo liên tiếp luôn ra đúng thứ tự mong muốn", () => {
  let order = ["a", "b", "c", "d", "e", "f"];
  let ranks = new Map<string, number>();
  const moves: [number, number][] = [[5, 0], [3, 1], [0, 5], [2, 2], [4, 0], [1, 4], [5, 3]];
  for (const [from, to] of moves) {
    const want = moveItem(order, from, to);
    const r = afterDrag(order, ranks, from, to);
    // Phần đầu khối (tới dòng vừa kéo) phải đúng thứ tự mong muốn.
    const upTo = want.indexOf(order[from]) + 1;
    assert.deepEqual(r.shown.slice(0, upTo), want.slice(0, upTo));
    ranks = r.merged;
    order = r.shown;
  }
});
