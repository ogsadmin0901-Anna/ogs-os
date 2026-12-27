import { test } from "node:test";
import assert from "node:assert/strict";
import {
  effectiveWorkDate,
  rolledOver,
  rolloverBadgeCount,
  rollsOverItem,
  rollsOverSubtask,
  workDayGroup,
  type RolloverItemFacts,
} from "./work-rollover-model";

const TODAY = "2026-12-27";
const YESTERDAY = "2026-12-26";

const task = (over: Partial<RolloverItemFacts> = {}): RolloverItemFacts => ({
  typeName: "Task",
  status: "IN_PROGRESS",
  startDate: YESTERDAY,
  isRecurrenceOrigin: false,
  intake: "ACCEPTED",
  ...over,
});

// ---------- Ai được tự dời (AC1 / AC3) ----------

test("AC1: Task / Story chưa xong, Ngày làm = hôm qua → bị dời; Ngày làm hôm nay / sau này / trống → không", () => {
  assert.equal(rollsOverItem(task(), TODAY), true);
  assert.equal(rollsOverItem(task({ typeName: "Story" }), TODAY), true);
  assert.equal(rollsOverItem(task({ status: "TODO" }), TODAY), true);
  assert.equal(rollsOverItem(task({ status: "BLOCKED" }), TODAY), true);
  assert.equal(rollsOverItem(task({ startDate: "2026-11-01" }), TODAY), true);
  assert.equal(rollsOverItem(task({ startDate: TODAY }), TODAY), false);
  assert.equal(rollsOverItem(task({ startDate: "2026-12-30" }), TODAY), false);
  assert.equal(rollsOverItem(task({ startDate: null }), TODAY), false);
});

test("AC3: Epic (gồm Mốc) không bị dời", () => {
  assert.equal(rollsOverItem(task({ typeName: "Epic" }), TODAY), false);
});

test("AC3: Deal không bị dời", () => {
  assert.equal(rollsOverItem(task({ typeName: "Deal" }), TODAY), false);
});

test("AC3: việc gốc của việc lặp không bị dời (việc của từng kỳ vẫn dời)", () => {
  assert.equal(rollsOverItem(task({ isRecurrenceOrigin: true }), TODAY), false);
  assert.equal(rollsOverItem(task({ isRecurrenceOrigin: false }), TODAY), true);
});

test("AC3: việc Hoàn thành / Hủy không bị dời", () => {
  assert.equal(rollsOverItem(task({ status: "DONE" }), TODAY), false);
  assert.equal(rollsOverItem(task({ status: "CANCELLED" }), TODAY), false);
});

test("Việc chưa Quyết định làm (Discovery) không bị dời; việc chưa có loại / Bug vẫn dời như việc thường", () => {
  assert.equal(rollsOverItem(task({ intake: "PROPOSED" }), TODAY), false);
  assert.equal(rollsOverItem(task({ intake: "DECLINED" }), TODAY), false);
  assert.equal(rollsOverItem(task({ typeName: null }), TODAY), true);
  assert.equal(rollsOverItem(task({ typeName: "Bug" }), TODAY), true);
});

test("Việc con: chưa xong + Ngày làm đã qua → dời; Hoàn thành / Hủy / chưa có Ngày làm → không", () => {
  assert.equal(rollsOverSubtask({ status: "TODO", startDate: YESTERDAY }, TODAY), true);
  assert.equal(rollsOverSubtask({ status: "IN_PROGRESS", startDate: YESTERDAY }, TODAY), true);
  assert.equal(rollsOverSubtask({ status: "DONE", startDate: YESTERDAY }, TODAY), false);
  assert.equal(rollsOverSubtask({ status: "CANCELLED", startDate: YESTERDAY }, TODAY), false);
  assert.equal(rollsOverSubtask({ status: "TODO", startDate: TODAY }, TODAY), false);
  assert.equal(rollsOverSubtask({ status: "TODO", startDate: null }, TODAY), false);
});

test("AC1 + AC2: dời 1 lần → Ngày làm = hôm nay, số lần +1, Deadline giữ nguyên; quét lần 2 cùng ngày không dời nữa", () => {
  const row = { ...task(), deadline: "2026-12-20", rolloverCount: 2 };
  const once = rolledOver(row, TODAY);
  assert.equal(once.startDate, TODAY);
  assert.equal(once.rolloverCount, 3);
  assert.equal(once.deadline, "2026-12-20");
  assert.equal(rollsOverItem(once, TODAY), false);
  // Ngày hôm sau lại dời tiếp.
  assert.equal(rollsOverItem(once, "2026-12-28"), true);
});

// ---------- Màn hình tự coi Ngày làm cũ là hôm nay ----------

test("effectiveWorkDate: việc chưa xong có Ngày làm cũ → hôm nay; đã xong / chưa có / tương lai → giữ nguyên", () => {
  assert.equal(effectiveWorkDate({ startDate: YESTERDAY, status: "TODO" }, TODAY), TODAY);
  assert.equal(effectiveWorkDate({ startDate: "2026-12-30", status: "TODO" }, TODAY), "2026-12-30");
  assert.equal(effectiveWorkDate({ startDate: YESTERDAY, status: "DONE" }, TODAY), YESTERDAY);
  assert.equal(effectiveWorkDate({ startDate: null, status: "TODO" }, TODAY), null);
  assert.equal(effectiveWorkDate({ status: "TODO" }, TODAY), null);
});

// ---------- Nhóm theo ngày của Tập trung (AC5) ----------

test("AC5: Deadline < hôm nay → Quá hạn, kể cả khi Ngày làm = hôm nay (việc đã bị dời)", () => {
  assert.equal(workDayGroup({ deadline: YESTERDAY, startDate: TODAY, status: "TODO" }, TODAY), "overdue");
  assert.equal(workDayGroup({ deadline: "2026-12-01", startDate: null, status: "TODO" }, TODAY), "overdue");
  assert.equal(workDayGroup({ deadline: YESTERDAY, startDate: "2026-12-29", status: "TODO" }, TODAY), "overdue");
});

test("AC5: Ngày làm = hôm nay hoặc Deadline = hôm nay (chưa quá hạn) → Hôm nay", () => {
  assert.equal(workDayGroup({ deadline: "2027-01-20", startDate: TODAY, status: "TODO" }, TODAY), "today");
  assert.equal(workDayGroup({ deadline: null, startDate: TODAY, status: "TODO" }, TODAY), "today");
  assert.equal(workDayGroup({ deadline: TODAY, startDate: null, status: "TODO" }, TODAY), "today");
  // Deadline hôm nay dù Ngày làm muộn hơn — việc tới hạn hôm nay phải thấy ngay.
  assert.equal(workDayGroup({ deadline: TODAY, startDate: "2026-12-29", status: "TODO" }, TODAY), "today");
});

test("AC5: lần quét hôm nay chưa chạy → Ngày làm cũ (< hôm nay) của việc chưa xong coi như hôm nay", () => {
  assert.equal(workDayGroup({ deadline: "2027-02-01", startDate: YESTERDAY, status: "IN_PROGRESS" }, TODAY), "today");
  assert.equal(workDayGroup({ deadline: null, startDate: "2026-12-01", status: "TODO" }, TODAY), "today");
});

test("Sắp đến hạn / Để sau xét theo Ngày làm khi có Ngày làm", () => {
  // Ngày làm trong 7 ngày tới dù Deadline xa → Sắp đến hạn.
  assert.equal(workDayGroup({ deadline: "2027-03-01", startDate: "2026-12-29", status: "TODO" }, TODAY), "upcoming");
  assert.equal(workDayGroup({ deadline: null, startDate: "2027-01-03", status: "TODO" }, TODAY), "upcoming");
  // Ngày làm sau 7 ngày dù Deadline gần → Để sau.
  assert.equal(workDayGroup({ deadline: "2026-12-29", startDate: "2027-01-10", status: "TODO" }, TODAY), "later");
  assert.equal(workDayGroup({ deadline: null, startDate: "2027-01-04", status: "TODO" }, TODAY), "later");
});

test("AC5: việc chưa có Ngày làm → xếp nhóm theo Deadline", () => {
  assert.equal(workDayGroup({ deadline: "2026-12-29", startDate: null, status: "TODO" }, TODAY), "upcoming");
  assert.equal(workDayGroup({ deadline: "2027-01-03", status: "TODO" }, TODAY), "upcoming");
  assert.equal(workDayGroup({ deadline: "2027-01-04", startDate: null, status: "TODO" }, TODAY), "later");
  assert.equal(workDayGroup({ deadline: null, startDate: null, status: "TODO" }, TODAY), "later");
});

test("Việc đã đóng không vào nhóm nào", () => {
  assert.equal(workDayGroup({ deadline: YESTERDAY, startDate: TODAY, status: "DONE" }, TODAY), null);
  assert.equal(workDayGroup({ deadline: TODAY, startDate: TODAY, status: "CANCELLED" }, TODAY), null);
});

// ---------- Nhãn "dời N lần" (AC6) ----------

test("AC6: nhãn hiện khi số lần dời ≥ 1, không hiện khi 0 / thiếu", () => {
  assert.equal(rolloverBadgeCount(3), 3);
  assert.equal(rolloverBadgeCount(1), 1);
  assert.equal(rolloverBadgeCount(0), null);
  assert.equal(rolloverBadgeCount(undefined), null);
  assert.equal(rolloverBadgeCount(null), null);
  assert.equal(rolloverBadgeCount(Number.NaN), null);
});
