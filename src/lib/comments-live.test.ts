import { test } from "node:test";
import assert from "node:assert/strict";
import { sameComments } from "./comments-live";

const a = { id: "c1", content: "<p>hi</p>", agentQuestion: null };
const q = { id: "c2", content: "<p>Q</p>", agentQuestion: { answeredAt: null } };

test("sameComments: giống nhau → true (không render lại)", () => {
  assert.equal(sameComments([a, q], [{ ...a }, { ...q, agentQuestion: { answeredAt: null } }]), true);
});

test("sameComments: thêm / xoá / sửa / trả lời câu hỏi → false", () => {
  assert.equal(sameComments([a], [{ id: "c0", content: "<p>mới</p>" }, a]), false);
  assert.equal(sameComments([a, q], [a]), false);
  assert.equal(sameComments([a], [{ ...a, content: "<p>hi đã sửa</p>" }]), false);
  assert.equal(sameComments([q], [{ ...q, agentQuestion: { answeredAt: "2026-11-03T05:00:00Z" } }]), false);
});
