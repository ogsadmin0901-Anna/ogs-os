import { test } from "node:test";
import assert from "node:assert/strict";
import { orderReportParts, reportPart } from "./comment-order";

const c = (id: string, author: string, content: string) => ({ id, author: { id: author }, content });

test("reportPart đọc dấu Phần i/n (i ≥ 2) trên HTML", () => {
  assert.deepEqual(reportPart("<p>🤖 TEST-AI · TRẢ VỀ · EXC-1</p><p>_(Phần 2/2)_</p>"), { index: 2, total: 2 });
  assert.equal(reportPart("<p>🤖 TEST-AI · TRẢ VỀ · EXC-1</p>"), null);
  assert.equal(reportPart("(Phần 1/2)"), null);
});

test("báo cáo 2 phần (mới nhất ở trên) → phần 1 rồi phần 2, các bình luận khác giữ chỗ", () => {
  const list = [c("x", "u1", "người hỏi"), c("p2", "bot", "TRẢ VỀ _(Phần 2/2)_ b"), c("p1", "bot", "TRẢ VỀ a"), c("y", "u2", "cũ")];
  assert.deepEqual(orderReportParts(list).map((x) => x.id), ["x", "p1", "p2", "y"]);
});

test("3 phần; thiếu phần / khác người viết / chen bình luận khác → giữ nguyên", () => {
  const three = [c("p3", "bot", "(Phần 3/3)"), c("p2", "bot", "(Phần 2/3)"), c("p1", "bot", "đầu")];
  assert.deepEqual(orderReportParts(three).map((x) => x.id), ["p1", "p2", "p3"]);
  const missing = [c("p3", "bot", "(Phần 3/3)"), c("p1", "bot", "đầu")];
  assert.deepEqual(orderReportParts(missing).map((x) => x.id), ["p3", "p1"]);
  const other = [c("p2", "bot", "(Phần 2/2)"), c("p1", "bot2", "đầu")];
  assert.deepEqual(orderReportParts(other).map((x) => x.id), ["p2", "p1"]);
  const between = [c("p2", "bot", "(Phần 2/2)"), c("z", "u", "chen"), c("p1", "bot", "đầu")];
  assert.deepEqual(orderReportParts(between).map((x) => x.id), ["p2", "z", "p1"]);
});

test("hai báo cáo liên tiếp đều được sắp", () => {
  const list = [c("b2", "bot", "(Phần 2/2)"), c("b1", "bot", "B"), c("a2", "bot", "(Phần 2/2)"), c("a1", "bot", "A")];
  assert.deepEqual(orderReportParts(list).map((x) => x.id), ["b1", "b2", "a1", "a2"]);
});
