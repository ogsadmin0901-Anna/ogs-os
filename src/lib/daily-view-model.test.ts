import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_ASSIGNEE, backlogFiltersToSearch, EMPTY_BACKLOG_FILTERS, paramsFromSearch, parseBacklogFilters } from "./backlog-filter";
import {
  dailyEmptyState,
  dailyPointValues,
  isDailyOverdue,
  isDailyType,
  isDailyVisible,
  isDoneToday,
  matchesDailyManagers,
  parseEstimateInput,
  selectDailyItems,
  sortDailyItems,
  vnDayStart,
} from "./daily-view-model";

// 11/12/2026 10:00 giờ VN = 03:00 UTC.
const NOW = new Date("2026-12-11T03:00:00.000Z");

const type = (name: string) => ({ name });

test("vnDayStart: 00:00 GMT+7 — kể cả lúc 23:30 UTC (đã sang ngày mới ở VN)", () => {
  assert.equal(vnDayStart(NOW).toISOString(), "2026-12-10T17:00:00.000Z");
  assert.equal(vnDayStart(new Date("2026-12-11T23:30:00.000Z")).toISOString(), "2026-12-11T17:00:00.000Z");
});

test("isDoneToday: theo ngày giờ VN, không tính hôm qua / ngày mai", () => {
  assert.equal(isDoneToday("2026-12-10T17:00:00.000Z", NOW), true); // 00:00 VN hôm nay
  assert.equal(isDoneToday("2026-12-10T16:59:59.000Z", NOW), false); // 23:59:59 VN hôm qua
  assert.equal(isDoneToday("2026-12-11T16:59:00.000Z", NOW), true); // 23:59 VN hôm nay
  assert.equal(isDoneToday("2026-12-11T17:00:00.000Z", NOW), false);
  assert.equal(isDoneToday(null, NOW), false);
  assert.equal(isDoneToday("rác", NOW), false);
});

test("isDailyType: Story / User Story / Task / Bug; không Epic, Subtask, Deal, không loại", () => {
  for (const name of ["Story", "User Story", "task", "BUG"]) assert.equal(isDailyType(name), true, name);
  for (const name of ["Epic", "Subtask", "Deal", "", null, undefined]) assert.equal(isDailyType(name), false, String(name));
});

test("AC2: chỉ Story/Task/Bug chưa xong + xong hôm nay; sắp hạn tăng dần, không hạn ở cuối", () => {
  const items = [
    { id: "epic", status: "TODO", workItemType: type("Epic"), deadline: null },
    { id: "subtask", status: "TODO", workItemType: type("Subtask"), deadline: null },
    { id: "no-due", status: "IN_PROGRESS", workItemType: type("Task"), deadline: null },
    { id: "done-yesterday", status: "DONE", workItemType: type("Task"), doneAt: "2026-12-10T10:00:00.000Z", deadline: "2026-12-01" },
    { id: "done-today", status: "DONE", workItemType: type("Bug"), doneAt: "2026-12-11T01:00:00.000Z", deadline: "2026-12-12" },
    { id: "cancelled", status: "CANCELLED", workItemType: type("Task"), deadline: "2026-12-01" },
    { id: "due-14", status: "TODO", workItemType: type("Story"), deadline: "2026-12-14" },
    // Hạn có giờ 11/12 09:00 VN → trước hạn chỉ có ngày 11/12 (tính 23:59).
    { id: "due-11-0900", status: "BLOCKED", workItemType: type("Task"), deadline: "2026-12-11", deadlineAt: "2026-12-11T02:00:00.000Z" },
    { id: "due-11", status: "IN_REVIEW", workItemType: type("User Story"), deadline: "2026-12-11" },
    { id: "no-due-2", status: "TODO", workItemType: type("Bug"), deadline: null },
  ];
  assert.deepEqual(selectDailyItems(items, NOW).map((i) => i.id), ["due-11-0900", "due-11", "done-today", "due-14", "no-due", "no-due-2"]);
});

test("isDailyVisible: việc Xong không rõ lúc xong → không hiện", () => {
  assert.equal(isDailyVisible({ status: "DONE", workItemType: type("Task") }, NOW), false);
});

test("sortDailyItems: cùng hạn / không hạn giữ thứ tự Backlog (đầu vào), không đổi mảng gốc", () => {
  const input = [
    { id: "a", deadline: null },
    { id: "b", deadline: "2026-12-12" },
    { id: "c", deadline: null },
    { id: "d", deadline: "2026-12-12" },
  ];
  assert.deepEqual(sortDailyItems(input).map((i) => i.id), ["b", "d", "a", "c"]);
  assert.deepEqual(input.map((i) => i.id), ["a", "b", "c", "d"]);
});

test("AC3: lọc Người phụ trách theo ô của chính việc; 'Chưa chọn' = không có người phụ trách", () => {
  const a = { manager: { id: "A" } };
  const b = { manager: { id: "B" } };
  const none = { manager: null };
  assert.equal(matchesDailyManagers(a, []), true);
  assert.equal(matchesDailyManagers(a, ["A"]), true);
  assert.equal(matchesDailyManagers(b, ["A"]), false);
  assert.equal(matchesDailyManagers(none, ["A"]), false);
  assert.equal(matchesDailyManagers(none, [NO_ASSIGNEE]), true);
  assert.equal(matchesDailyManagers({}, [NO_ASSIGNEE]), true);
  assert.equal(matchesDailyManagers(b, ["A", "B"]), true);
});

test("AC3: bộ lọc giữ trên URL (?manager=) — tải lại trang đọc ra đúng người; 'Của tôi' ghi 'me'", () => {
  const search = backlogFiltersToSearch("", { ...EMPTY_BACKLOG_FILTERS, managers: ["A", NO_ASSIGNEE] }, "me-id");
  assert.equal(search, "?manager=A%2Cnone");
  assert.deepEqual(parseBacklogFilters(paramsFromSearch(search), "me-id").managers, ["A", NO_ASSIGNEE]);
  const mine = backlogFiltersToSearch("", { ...EMPTY_BACKLOG_FILTERS, managers: ["me-id"] }, "me-id");
  assert.equal(mine, "?manager=me");
  assert.deepEqual(parseBacklogFilters(paramsFromSearch(mine), "me-id").managers, ["me-id"]);
});

test("isDailyOverdue: chưa xong và hạn đã qua; Xong / Hủy / không hạn thì không", () => {
  assert.equal(isDailyOverdue({ status: "TODO", deadlineAt: "2026-12-11T02:59:00.000Z" }, NOW), true);
  assert.equal(isDailyOverdue({ status: "TODO", deadlineAt: "2026-12-11T03:01:00.000Z" }, NOW), false);
  // Chỉ có ngày → hạn 23:59 cùng ngày: hôm nay chưa quá hạn, hôm qua thì quá.
  assert.equal(isDailyOverdue({ status: "IN_PROGRESS", deadline: "2026-12-11" }, NOW), false);
  assert.equal(isDailyOverdue({ status: "IN_PROGRESS", deadline: "2026-12-10" }, NOW), true);
  assert.equal(isDailyOverdue({ status: "DONE", deadline: "2026-12-01" }, NOW), false);
  assert.equal(isDailyOverdue({ status: "CANCELLED", deadline: "2026-12-01" }, NOW), false);
  assert.equal(isDailyOverdue({ status: "TODO", deadline: null }, NOW), false);
});

test("dailyEmptyState: chưa có việc / lọc ra không có / có việc", () => {
  assert.equal(dailyEmptyState(0, 0), "empty");
  assert.equal(dailyEmptyState(3, 0), "noMatch");
  assert.equal(dailyEmptyState(3, 2), null);
});

test("dailyPointValues: dãy chọn nhanh, giữ giá trị lẻ đang có", () => {
  assert.deepEqual(dailyPointValues(3), [0, 1, 2, 3, 5, 8, 13]);
  assert.deepEqual(dailyPointValues(4), [0, 1, 2, 3, 4, 5, 8, 13]);
  assert.deepEqual(dailyPointValues(21), [0, 1, 2, 3, 5, 8, 13, 21]);
});

test("parseEstimateInput: rỗng → xoá; số thường / dấu phẩy; sai / âm / quá lớn → không lưu", () => {
  assert.equal(parseEstimateInput(""), null);
  assert.equal(parseEstimateInput("  "), null);
  assert.equal(parseEstimateInput("2"), 2);
  assert.equal(parseEstimateInput("1,5"), 1.5);
  assert.equal(parseEstimateInput("0.25"), 0.25);
  assert.equal(parseEstimateInput("-1"), undefined);
  assert.equal(parseEstimateInput("abc"), undefined);
  assert.equal(parseEstimateInput("1e3"), undefined);
  assert.equal(parseEstimateInput("20000"), undefined);
});
