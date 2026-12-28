// node:test — chạy: npx tsx --test src/lib/quick-create-extra.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_QUICK_CREATE_EXTRA, quickCreateDeadlineInput, quickCreateExtraInput } from "@/lib/quick-create-extra";
import { deadlineWrite } from "@/lib/crm/customer-work-model";
import { dueTimeOf } from "@/lib/work-item-deadline-model";
import { desiredEvent, type TaskPushSource } from "@/lib/google/os-push-model";

test("OGS-354: ô Hạn + ô Giờ → có giờ thì gửi giờ hạn (GMT+7); giờ trống → chỉ ngày như cũ; chưa có ngày → bỏ giờ", () => {
  assert.deepEqual(quickCreateDeadlineInput("2027-01-15", "14:00"), { deadline: "2027-01-15", deadlineAt: "2027-01-15T14:00:00+07:00" });
  assert.deepEqual(quickCreateDeadlineInput("2027-01-15", ""), { deadline: "2027-01-15" });
  assert.deepEqual(quickCreateDeadlineInput("", "14:00"), {});
  assert.deepEqual(quickCreateDeadlineInput("", ""), {});
  // Giờ sai dạng → vẫn giữ ngày (không mất hạn).
  assert.deepEqual(quickCreateDeadlineInput("2027-01-15", "25:00"), { deadline: "2027-01-15" });
});

test("OGS-354: ô Giờ mới không đổi trường gửi lên của các form khác (Backlog, dự án)", () => {
  const input = quickCreateExtraInput({ ...EMPTY_QUICK_CREATE_EXTRA, deadline: "2027-01-15", deadlineTime: "14:00" });
  assert.equal(input.deadline, "2027-01-15");
  assert.equal("deadlineAt" in input, false);
});

const TASK: TaskPushSource = {
  kind: "work_item",
  id: "w1",
  title: "Gửi báo giá",
  status: "TODO",
  assigneeId: "u1",
  deadline: null,
  deadlineAt: null,
  active: true,
  hidden: false,
  url: null,
};

/** Như máy chủ: chuỗi gửi lên → Date → deadlineWrite (cột ngày + cột giờ hạn). */
function saved(date: string, time: string) {
  const sent = quickCreateDeadlineInput(date, time);
  return deadlineWrite(null, {
    deadline: sent.deadline ? new Date(`${sent.deadline}T00:00:00Z`) : undefined,
    deadlineAt: sent.deadlineAt ? new Date(sent.deadlineAt) : undefined,
  });
}

test("OGS-354 AC2 + AC3: hạn 15/01 14:00 → chi tiết việc ghi 14:00; lịch Google của PIC là sự kiện 13:30–14:00 (giờ VN)", () => {
  const row = saved("2027-01-15", "14:00");
  assert.equal(row.deadline?.toISOString().slice(0, 10), "2027-01-15");
  assert.equal(dueTimeOf(row.deadlineAt), "14:00");
  const event = desiredEvent({ ...TASK, deadline: row.deadline ?? null, deadlineAt: row.deadlineAt ?? null });
  assert.ok(event);
  assert.equal(event.ownerId, "u1");
  // 13:30–14:00 GMT+7 = 06:30–07:00 UTC.
  assert.deepEqual(event.body.start, { dateTime: "2027-01-15T06:30:00.000Z", timeZone: "Asia/Ho_Chi_Minh" });
  assert.deepEqual(event.body.end, { dateTime: "2027-01-15T07:00:00.000Z", timeZone: "Asia/Ho_Chi_Minh" });
});

test("OGS-354 AC3 + AC4: để trống giờ → chỉ lưu ngày, lịch Google vẫn là sự kiện cả ngày", () => {
  const row = saved("2027-01-15", "");
  assert.equal(row.deadline?.toISOString().slice(0, 10), "2027-01-15");
  assert.equal(row.deadlineAt, undefined);
  const event = desiredEvent({ ...TASK, deadline: row.deadline ?? null, deadlineAt: null });
  assert.ok(event);
  assert.deepEqual(event.body.start, { date: "2027-01-15" });
  assert.deepEqual(event.body.end, { date: "2027-01-16" });
});
