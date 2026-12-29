import { test } from "node:test";
import assert from "node:assert/strict";
import { BULK_ASSIGN_MAX, TASK_BATCH_MSG, batchAssigneeIds, batchBlockedMessage, batchProgress } from "./task-batch-model";
import { SERVER_ERROR_SOURCES } from "@/i18n/server-error-sources";

test("người nhận đợt: bỏ trống / trùng, giữ thứ tự; tối đa 50", () => {
  assert.deepEqual(batchAssigneeIds(["a", "", null, "b", "a", undefined, "c"]), ["a", "b", "c"]);
  assert.equal(BULK_ASSIGN_MAX, 50);
  assert.equal(TASK_BATCH_MSG.tooMany, "Giao đồng loạt tối đa 50 người mỗi lần");
});

test("AC5: người bị chặn → câu báo nêu rõ từng người + lý do; cả đợt cùng 1 lý do → lý do chung", () => {
  assert.equal(batchBlockedMessage([], 3), "");
  assert.equal(
    batchBlockedMessage([{ name: "Bình", reason: "Người được giao không phải thành viên space" }], 3),
    "Chưa tạo việc nào — không giao được cho: Bình (Người được giao không phải thành viên space)",
  );
  assert.equal(
    batchBlockedMessage([{ name: "A", reason: "x" }, { name: "B", reason: "y" }], 3),
    "Chưa tạo việc nào — không giao được cho: A (x); B (y)",
  );
  assert.equal(batchBlockedMessage([{ name: "A", reason: "Không gian bị chặn" }, { name: "B", reason: "Không gian bị chặn" }], 2), "Không gian bị chặn");
});

test("AC3: tiến độ đợt = số việc Xong / tổng (Huỷ không tính là xong)", () => {
  assert.deepEqual(batchProgress([{ status: "DONE" }, { status: "TODO" }, { status: "IN_PROGRESS" }]), { done: 1, total: 3 });
  assert.deepEqual(batchProgress([{ status: "CANCELLED" }, { status: "DONE" }]), { done: 1, total: 2 });
  assert.deepEqual(batchProgress([]), { done: 0, total: 0 });
});

test("câu lỗi máy chủ của đợt có trong bảng dịch", () => {
  const sources = new Set(Object.values(SERVER_ERROR_SOURCES));
  for (const msg of [TASK_BATCH_MSG.tooMany, TASK_BATCH_MSG.noAssignee, TASK_BATCH_MSG.privateNotAllowed]) assert.ok(sources.has(msg), msg);
  assert.ok(sources.has(`${TASK_BATCH_MSG.blockedPrefix}{list}`));
});
