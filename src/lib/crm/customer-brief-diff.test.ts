import { test } from "node:test";
import assert from "node:assert/strict";
import { diffParagraphs, diffSequence, diffWords, isSameDiff } from "./customer-brief-diff";

test("diffSequence: LCS, bớt trước thêm", () => {
  const ops = diffSequence(["a", "b", "c"], ["a", "x", "c", "d"]).map((o) => (o.op === "=" ? `=${o.a}` : o.op === "-" ? `-${o.a}` : `+${o.b}`));
  assert.deepEqual(ops, ["=a", "-b", "+x", "=c", "+d"]);
});

test("diffWords: chữ thêm / bớt trong 1 đoạn", () => {
  assert.deepEqual(diffWords("Ngân sách 50 triệu", "Ngân sách 80 triệu / tháng"), [
    { kind: "same", text: "Ngân sách " },
    { kind: "del", text: "50" },
    { kind: "add", text: "80" },
    { kind: "same", text: " triệu" },
    { kind: "add", text: " / tháng" },
  ]);
});

test("diffParagraphs: đoạn giữ nguyên / sửa / thêm / bớt", () => {
  const blocks = diffParagraphs(["Bối cảnh", "Khách cũ", "Bỏ đi"], ["Bối cảnh", "Khách mới", "Kênh", "Thêm 1"]);
  assert.deepEqual(
    blocks.map((b) => b.kind),
    ["same", "change", "change", "add"],
  );
  assert.deepEqual(blocks[1].segments, [
    { kind: "same", text: "Khách " },
    { kind: "del", text: "cũ" },
    { kind: "add", text: "mới" },
  ]);
  assert.equal(isSameDiff(blocks), false);
  assert.equal(isSameDiff(diffParagraphs(["a"], ["a"])), true);
});

test("diffParagraphs: bảng LCS quá lớn → bớt cả rồi thêm cả, không treo", () => {
  const before = Array.from({ length: 50 }, (_, i) => `x${i}`);
  const after = Array.from({ length: 50 }, (_, i) => `y${i}`);
  const blocks = diffParagraphs(before, after, 100);
  assert.equal(blocks.length, 50);
  assert.ok(blocks.every((b) => b.kind === "change"));
});
