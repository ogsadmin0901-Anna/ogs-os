// node:test — chạy: npx tsx --test src/lib/work-week/sprint-scope.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Prisma } from "@prisma/client";
import { isWeekSprint, weekSprintWhere } from "@/lib/work-week/sprint-scope";

const MONDAY = new Date("2026-11-02T00:00:00.000Z");
const NEXT_MONDAY = new Date("2026-11-09T00:00:00.000Z");

function sprintOf(where: Prisma.WorkItemWhereInput): Prisma.SprintWhereInput {
  const sprint = where.sprintHistory?.some?.sprint;
  assert.ok(sprint && !Array.isArray(sprint));
  return sprint as Prisma.SprintWhereInput;
}

test("sprint của tuần bắt đầu trước khi hết tuần", () => {
  assert.deepEqual(sprintOf(weekSprintWhere(MONDAY, NEXT_MONDAY, true)).startDate, { lt: NEXT_MONDAY });
});

test("tuần đã bắt đầu: sprint kết thúc từ đầu tuần, chưa có ngày kết thúc, hoặc đang chạy quá hạn đều tính", () => {
  assert.deepEqual(sprintOf(weekSprintWhere(MONDAY, NEXT_MONDAY, true)).OR, [
    { endDate: { gte: MONDAY } },
    { endDate: null },
    { status: "ACTIVE" },
  ]);
});

test("tuần tương lai: sprint đang chạy không lan sang — chỉ tính theo ngày kết thúc", () => {
  assert.deepEqual(sprintOf(weekSprintWhere(MONDAY, NEXT_MONDAY, false)).OR, [{ endDate: { gte: MONDAY } }, { endDate: null }]);
});

test("isWeekSprint: cùng luật với weekSprintWhere khi chạy trên dữ liệu đã đọc", () => {
  const s = (startDate: string | null, endDate: string | null, status = "COMPLETED") => ({ status, startDate, endDate });
  const W = ["2026-11-02", "2026-11-09"] as const;
  assert.equal(isWeekSprint(s("2026-10-26", "2026-11-04"), ...W, true), true, "kết thúc giữa tuần");
  assert.equal(isWeekSprint(s("2026-11-04", "2026-11-15"), ...W, true), true, "bắt đầu giữa tuần");
  assert.equal(isWeekSprint(s("2026-11-08", "2026-11-08"), ...W, true), true, "chỉ dính chủ nhật");
  assert.equal(isWeekSprint(s("2026-11-09", "2026-11-15"), ...W, true), false, "bắt đầu tuần sau");
  assert.equal(isWeekSprint(s("2026-10-19", "2026-11-01"), ...W, true), false, "đã kết thúc trước tuần");
  assert.equal(isWeekSprint(s("2026-10-19", null), ...W, true), true, "chưa đặt ngày kết thúc");
  assert.equal(isWeekSprint(s(null, "2026-11-04"), ...W, true), false, "chưa có ngày bắt đầu");
  assert.equal(isWeekSprint(s("2026-10-19", "2026-11-01", "ACTIVE"), ...W, true), true, "đang chạy quá hạn");
  assert.equal(isWeekSprint(s("2026-10-19", "2026-11-01", "ACTIVE"), ...W, false), false, "tuần tương lai không lan");
});
