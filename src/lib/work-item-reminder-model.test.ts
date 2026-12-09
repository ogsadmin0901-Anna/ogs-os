import { test } from "node:test";
import assert from "node:assert/strict";
import { REMINDER_SWEEP_EVERY_MS, reminderNotification, reminderRecipients, sweepDue } from "./work-item-reminder-model";

test("Quét nhắc việc tối đa 1 lần / phút", () => {
  assert.equal(sweepDue(0, REMINDER_SWEEP_EVERY_MS), true);
  assert.equal(sweepDue(1_000, 1_000 + REMINDER_SWEEP_EVERY_MS - 1), false);
  assert.equal(sweepDue(1_000, 1_000 + REMINDER_SWEEP_EVERY_MS), true);
});

test("Thông báo nhắc có mã việc và tên việc", () => {
  assert.deepEqual(reminderNotification({ code: "TASK-0042", title: "Gửi báo giá" }), { title: "Nhắc việc TASK-0042", message: "Gửi báo giá" });
});

test("Người nhận: bỏ trùng, bỏ người bị khoá / không còn", () => {
  assert.deepEqual(reminderRecipients(["a", "b", "a", "c"], new Set(["a", "c"])), ["a", "c"]);
});
