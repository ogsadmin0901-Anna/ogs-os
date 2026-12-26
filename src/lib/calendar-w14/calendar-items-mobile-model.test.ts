import { test } from "node:test";
import assert from "node:assert/strict";
import type { MyWorkItemEntry } from "@/lib/my-work-types";
import { buildCalendarItemsList, calendarRangeChip } from "./calendar-items-mobile-model";

const NOW = new Date("2026-12-26T10:00:00+07:00");
const TODAY = "2026-12-26";

let seq = 0;
function entry(over: Partial<MyWorkItemEntry> = {}): MyWorkItemEntry {
  seq += 1;
  return {
    kind: "item",
    id: `w${seq}`,
    key: `OGS-${seq}`,
    title: `Việc ${seq}`,
    status: "TODO",
    priority: "MEDIUM",
    type: null,
    space: { id: "s1", key: "OGS", name: "OGS" },
    sprint: null,
    epic: null,
    project: null,
    customer: null,
    assignee: null,
    workspace: "client",
    closedAt: null,
    deadline: TODAY,
    deadlineTime: null,
    deadlineFromParent: false,
    checklist: { done: 0, total: 0 },
    estimate: null,
    spentMinutes: 0,
    upcomingMinutes: 0,
    remainingMinutes: null,
    overrunMinutes: 0,
    nextBlock: null,
    workItemId: `w${seq}`,
    ...over,
  };
}

const build = (tasks: MyWorkItemEntry[], over: Partial<Parameters<typeof buildCalendarItemsList>[1]> = {}) =>
  buildCalendarItemsList(tasks, { chip: "all", status: "open", search: "", now: NOW, ...over });

test("mặc định (Chưa xong) ẩn việc Xong / Huỷ / Lưu trữ; chọn Hoàn thành thì thấy việc Xong", () => {
  const open = entry({ title: "Đang làm", status: "IN_PROGRESS" });
  const done = entry({ title: "Đã xong", status: "DONE" });
  const cancelled = entry({ title: "Đã huỷ", status: "CANCELLED" });
  const archived = entry({ title: "Lưu trữ", archived: true });
  const tasks = [open, done, cancelled, archived];
  assert.deepEqual(build(tasks).entries.map((e) => e.title), ["Đang làm"]);
  assert.deepEqual(build(tasks, { status: "done" }).entries.map((e) => e.title), ["Đã xong"]);
  assert.deepEqual(build(tasks, { status: "cancelled" }).entries.map((e) => e.title), ["Đã huỷ"]);
  assert.deepEqual(build(tasks, { status: "archived" }).entries.map((e) => e.title), ["Lưu trữ"]);
});

test("chip Hôm nay / Trễ hạn đếm trong danh sách tháng; xếp trễ → hôm nay → sắp tới", () => {
  const later = entry({ title: "Sắp tới", deadline: "2026-12-30" });
  const late = entry({ title: "Trễ", deadline: "2026-12-20" });
  const today = entry({ title: "Hôm nay", deadline: TODAY });
  const result = build([later, late, today]);
  assert.deepEqual(result.counts, { today: 1, overdue: 1, all: 3 });
  assert.deepEqual(result.entries.map((e) => e.title), ["Trễ", "Hôm nay", "Sắp tới"]);
  assert.deepEqual(build([later, late, today], { chip: "overdue" }).entries.map((e) => e.title), ["Trễ"]);
  assert.deepEqual(build([later, late, today], { chip: "today" }).entries.map((e) => e.title), ["Hôm nay"]);
});

test("ô tìm lọc theo tên, số chip tính sau khi tìm", () => {
  const a = entry({ title: "Báo cáo tuần" });
  const b = entry({ title: "Gọi khách" });
  const result = build([a, b], { search: "bao cao" });
  assert.deepEqual(result.entries.map((e) => e.title), ["Báo cáo tuần"]);
  assert.equal(result.counts.all, 1);
});

test("chip khoảng đang xem: tháng này → không chip; tháng khác → chip tháng; Từ / Đến sửa tay → chip khoảng", () => {
  assert.equal(calendarRangeChip({ from: "2026-12-01", to: "2026-12-31" }, TODAY), null);
  assert.deepEqual(calendarRangeChip({ from: "2026-11-01", to: "2026-11-30" }, TODAY), { kind: "month", month: "2026-11" });
  assert.deepEqual(calendarRangeChip({ from: "2026-12-05", to: "2026-12-20" }, TODAY), {
    kind: "range",
    range: { from: "2026-12-05", to: "2026-12-20" },
  });
});
