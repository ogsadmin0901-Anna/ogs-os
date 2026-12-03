import { test } from "node:test";
import assert from "node:assert/strict";
import { blockToMobile, deadlineToMobile, rangeSpaceIds, toMobileCalendar } from "./calendar-model";
import type { CalendarDeadline, TimeBlockItem } from "@/lib/time-block-types";

const me = { id: "u_me", name: "Thắng" };
const lan = { id: "u_lan", name: "Lan" };
const names = new Map([["s_app", "App"], ["s_crm", "Bán hàng"]]);

const block = (over: Partial<TimeBlockItem>): TimeBlockItem => ({
  id: "b1",
  spaceId: null,
  title: "Họp",
  notes: null,
  startAt: "2026-11-19T02:00:00.000Z",
  endAt: "2026-11-19T03:00:00.000Z",
  user: me,
  createdBy: me,
  attendees: [],
  workItem: null,
  canEdit: true,
  ...over,
});

const deadline = (over: Partial<CalendarDeadline>): CalendarDeadline => ({
  id: "w1",
  key: "APP-12",
  title: "Làm màn Lịch",
  status: "IN_PROGRESS",
  type: null,
  deadline: "2026-11-19",
  assignee: me,
  spaceId: "s_app",
  kind: "item",
  progress: 0,
  estimate: null,
  ...over,
});

test("sự kiện của tôi vs lời mời (lịch của người khác có tôi tham gia)", () => {
  const mine = blockToMobile(block({ spaceId: "s_app", notes: "  Phòng 2  " }), me.id, names);
  assert.equal(mine.kind, "event");
  assert.equal(mine.id, "block:b1");
  assert.equal(mine.spaceName, "App");
  assert.equal(mine.description, "Phòng 2");
  assert.equal(mine.organizerName, null);
  assert.equal(mine.allDay, false);
  assert.equal(mine.start, "2026-11-19T02:00:00.000Z");

  const invite = blockToMobile(block({ id: "b2", user: lan, attendees: [me], meetUrl: "https://meet.google.com/x" }), me.id, names);
  assert.equal(invite.kind, "invite");
  assert.equal(invite.organizerName, "Lan");
  assert.equal(invite.meetUrl, "https://meet.google.com/x");
  assert.equal(invite.spaceName, null);
});

test("space người xem không vào được → không lộ tên", () => {
  assert.equal(blockToMobile(block({ spaceId: "s_khac", title: "Bận" }), me.id, names).spaceName, null);
});

test("mã việc của sự kiện gắn việc: ưu tiên subtask", () => {
  const workItem = { id: "w1", spaceId: "s_app", key: "APP-12", title: "Việc", status: "TODO" as const, type: null };
  const subtask = { id: "st1", key: "APP-13", title: "Con", status: "TODO" as const };
  assert.equal(blockToMobile(block({ workItem }), me.id, names).workItemKey, "APP-12");
  assert.equal(blockToMobile(block({ workItem, subtask }), me.id, names).workItemKey, "APP-13");
});

test("hạn chót = cả ngày theo giờ VN (00:00 → 00:00 hôm sau), kèm mã việc", () => {
  const item = deadlineToMobile(deadline({}), names);
  assert.equal(item.kind, "deadline");
  assert.equal(item.id, "item:w1");
  assert.equal(item.allDay, true);
  assert.equal(item.start, "2026-11-18T17:00:00.000Z");
  assert.equal(item.end, "2026-11-19T17:00:00.000Z");
  assert.equal(item.workItemKey, "APP-12");
  assert.equal(item.spaceName, "App");
  assert.equal(item.done, false);

  const sub = deadlineToMobile(
    deadline({ id: "st1", kind: "subtask", key: "APP-13", status: "DONE", parent: { id: "w1", key: "APP-12", title: "Cha" } }),
    names,
  );
  assert.equal(sub.id, "subtask:st1");
  assert.equal(sub.parentTitle, "Cha");
  assert.equal(sub.done, true);
});

test("thứ tự: cả ngày trước, rồi theo giờ bắt đầu", () => {
  const range = {
    from: "2026-11-19",
    to: "2026-11-19",
    blocks: [
      block({ id: "late", startAt: "2026-11-19T08:00:00.000Z", endAt: "2026-11-19T09:00:00.000Z" }),
      block({ id: "early", startAt: "2026-11-19T01:00:00.000Z", endAt: "2026-11-19T02:00:00.000Z", spaceId: "s_crm" }),
    ],
    deadlines: [deadline({})],
  };
  const result = toMobileCalendar(range, me.id, names);
  assert.deepEqual(result.items.map((item) => item.id), ["item:w1", "block:early", "block:late"]);
  assert.deepEqual(rangeSpaceIds(range).sort(), ["s_app", "s_crm"]);
});

test("task: sự kiện gắn việc → id việc để mở cập nhật tiến độ (ưu tiên subtask); sự kiện riêng / bị ẩn → null", () => {
  const workItem = { id: "w1", key: "APP-1", title: "Làm báo cáo" } as TimeBlockItem["workItem"];
  assert.deepEqual(blockToMobile(block({ workItem }), me.id, names).task, { kind: "item", id: "w1" });
  const subtask = { id: "s9", key: "APP-1-2", title: "Viết mở đầu", status: "TODO" as const };
  assert.deepEqual(blockToMobile(block({ workItem, subtask }), me.id, names).task, { kind: "subtask", id: "s9" });
  // Sự kiện riêng, hoặc việc người xem không được thấy ("Bận" — workItem đã bị ẩn ở loadCalendarRange).
  assert.equal(blockToMobile(block({ workItem: null }), me.id, names).task, null);
});

test("task của hạn chót = chính việc / subtask đó", () => {
  const out = deadlineToMobile(deadline({ id: "s3", kind: "subtask" }), names);
  assert.deepEqual(out.task, { kind: "subtask", id: "s3" });
});
