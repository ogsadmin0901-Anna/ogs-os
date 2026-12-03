import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryAccess, memoryAccessLabel } from "./agent-admin-model";

test("memoryAccess theo ma trận vai trò mặc định", () => {
  const viewer = memoryAccess(["space.view", "sales.view"]);
  const member = memoryAccess(["space.view", "issue.create", "issue.edit_own"]);
  const manager = memoryAccess(["space.view", "issue.create", "issue.edit", "issue.delete"]);
  assert.deepEqual(viewer, { read: true, write: false, manage: false });
  assert.deepEqual(member, { read: true, write: true, manage: false });
  assert.deepEqual(manager, { read: true, write: true, manage: true });
  // Nhãn cạnh ô vai trò nói rõ là KIẾN THỨC (ô vai trò đã nói phần việc) — "Chỉ đọc" trơn dễ hiểu nhầm là cả việc.
  assert.equal(memoryAccessLabel(viewer), "Kiến thức: chỉ đọc");
  assert.equal(memoryAccessLabel(member), "Kiến thức: đọc + ghi bài học");
  assert.equal(memoryAccessLabel(manager), "Kiến thức: đọc + ghi bài học"); // bot không duyệt kiến thức — chỉ người, tab Kiến thức
  assert.deepEqual(memoryAccess(["khong-co-that"]), { read: true, write: false, manage: false });
});
