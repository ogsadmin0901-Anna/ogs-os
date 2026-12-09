import { test } from "node:test";
import assert from "node:assert/strict";
import { vnToday } from "@/lib/calendar-time";
import type { MyWorkEntry, MyWorkItemEntry } from "@/lib/my-work-types";
import {
  DEFAULT_FILTERS,
  cardCounts,
  entryCards,
  filterChoices,
  parseMyTasksPrefs,
  upcomingDeadlines,
  visibleEntries,
} from "./my-work-cards-model";

const TODAY = "2026-12-08";

function item(id: string, patch: Partial<MyWorkItemEntry> = {}): MyWorkItemEntry {
  return {
    kind: "item",
    id,
    key: `OGS-${id}`,
    title: `Việc ${id}`,
    status: "TODO",
    priority: "MEDIUM",
    type: null,
    space: { id: "s1", key: "OGS", name: "OGS" },
    sprint: null,
    epic: null,
    checklist: { done: 0, total: 0 },
    deadline: null,
    deadlineFromParent: false,
    estimate: null,
    spentMinutes: 0,
    upcomingMinutes: 0,
    remainingMinutes: null,
    overrunMinutes: 0,
    nextBlock: null,
    workItemId: id,
    project: null,
    customer: null,
    assignee: null,
    waitingForMe: false,
    ...patch,
  };
}

const ids = (entries: readonly MyWorkEntry[]) => entries.map((e) => e.id);

test("AC1: hạn hôm nay → Hôm nay, hạn hôm qua → Quá hạn; 00:30 giờ VN (17:30 UTC hôm trước) vẫn là ngày VN", () => {
  // 2026-12-07 17:30 UTC = 2026-12-08 00:30 giờ VN.
  const today = vnToday(new Date("2026-12-07T17:30:00Z"));
  assert.equal(today, "2026-12-08");
  assert.deepEqual(entryCards(item("1", { deadline: "2026-12-08" }), today), ["today"]);
  assert.deepEqual(entryCards(item("2", { deadline: "2026-12-07" }), today), ["overdue"]);
  // 23:59 giờ VN ngày 08 (16:59 UTC) vẫn là hôm nay.
  assert.equal(vnToday(new Date("2026-12-08T16:59:00Z")), "2026-12-08");
});

test("Việc đã Hoàn thành / chưa có hạn không vào Hôm nay / Quá hạn", () => {
  assert.deepEqual(entryCards(item("1", { deadline: "2026-12-01", status: "DONE" }), TODAY), []);
  assert.deepEqual(entryCards(item("2", { deadline: null }), TODAY), []);
  assert.deepEqual(entryCards(item("3", { deadline: "2026-12-09" }), TODAY), []);
});

test("AC2: Chờ tôi duyệt theo cờ waitingForMe (tập tab Chờ tôi), không theo người được giao", () => {
  const others = item("A", { assignee: { id: "other", name: "B" }, waitingForMe: true });
  const mineNotReviewer = item("B", { assignee: { id: "me", name: "Tôi" }, waitingForMe: false });
  assert.deepEqual(entryCards(others, TODAY), ["waiting"]);
  assert.deepEqual(entryCards(mineNotReviewer, TODAY), []);
});

test("AC3: việc vừa quá hạn vừa chờ duyệt — ở 2 thẻ, danh sách 1 dòng, tổng 1 lần", () => {
  const both = item("1", { deadline: "2026-12-01", waitingForMe: true });
  const entries = [both, { ...both }, item("2", { deadline: TODAY })];
  assert.deepEqual(entryCards(both, TODAY), ["overdue", "waiting"]);
  assert.deepEqual(cardCounts(entries, TODAY), { today: 1, overdue: 1, waiting: 1, total: 2 });
  assert.deepEqual(ids(visibleEntries(entries, { card: null, filters: DEFAULT_FILTERS }, TODAY)), ["1", "2"]);
});

test("Dòng trùng: gộp cờ chờ duyệt", () => {
  const entries = [item("1", { deadline: TODAY }), item("1", { deadline: TODAY, waitingForMe: true })];
  assert.deepEqual(cardCounts(entries, TODAY), { today: 1, overdue: 0, waiting: 1, total: 1 });
});

test("AC5: bấm thẻ lọc đúng nhóm; xếp theo hạn tăng dần, chưa có hạn cuối", () => {
  const entries = [
    item("none"),
    item("later", { deadline: "2026-12-20" }),
    item("today", { deadline: TODAY }),
    item("late", { deadline: "2026-12-01", waitingForMe: true }),
    item("wait", { waitingForMe: true }),
  ];
  assert.deepEqual(ids(visibleEntries(entries, { card: null, filters: DEFAULT_FILTERS }, TODAY)), ["late", "today", "later", "none", "wait"]);
  assert.deepEqual(ids(visibleEntries(entries, { card: "today", filters: DEFAULT_FILTERS }, TODAY)), ["today"]);
  assert.deepEqual(ids(visibleEntries(entries, { card: "overdue", filters: DEFAULT_FILTERS }, TODAY)), ["late"]);
  assert.deepEqual(ids(visibleEntries(entries, { card: "waiting", filters: DEFAULT_FILTERS }, TODAY)), ["late", "wait"]);
});

test("Bộ lọc hạn / dự án / khách hàng / trạng thái (kể cả 'không có')", () => {
  const p = { id: "p1", name: "Dự án 1" };
  const c = { id: "c1", name: "Khách 1" };
  const entries = [
    item("1", { project: p, customer: c, deadline: TODAY, status: "IN_PROGRESS" }),
    item("2", { project: p, deadline: "2026-12-30" }),
    item("3", { customer: c }),
  ];
  const run = (patch: Partial<typeof DEFAULT_FILTERS>) => ids(visibleEntries(entries, { card: null, filters: { ...DEFAULT_FILTERS, ...patch } }, TODAY));
  assert.deepEqual(run({ project: "p1" }), ["1", "2"]);
  assert.deepEqual(run({ project: "none" }), ["3"]);
  assert.deepEqual(run({ customer: "c1" }), ["1", "3"]);
  assert.deepEqual(run({ customer: "none" }), ["2"]);
  assert.deepEqual(run({ status: "IN_PROGRESS" }), ["1"]);
  assert.deepEqual(run({ deadline: "today" }), ["1"]);
  assert.deepEqual(run({ deadline: "none" }), ["3"]);
  const choices = filterChoices(entries);
  assert.deepEqual(choices.projects, [p]);
  assert.deepEqual(choices.customers, [c]);
  assert.equal(choices.hasNoProject, true);
  assert.equal(choices.hasNoCustomer, true);
});

test("upcomingDeadlines: từ hôm nay tới hết 7 ngày tới, bỏ việc xong / quá hạn / chưa có hạn", () => {
  const entries = [
    item("late", { deadline: "2026-12-07" }),
    item("d0", { deadline: TODAY }),
    item("d7", { deadline: "2026-12-15" }),
    item("d8", { deadline: "2026-12-16" }),
    item("done", { deadline: "2026-12-10", status: "DONE" }),
    item("none"),
  ];
  assert.deepEqual(ids(upcomingDeadlines(entries, TODAY)), ["d0", "d7"]);
});

test("parseMyTasksPrefs: phạm vi không được phép → Của tôi; giá trị lạ → mặc định", () => {
  assert.deepEqual(parseMyTasksPrefs({ scope: "company", filters: { deadline: "today", status: "DONE", project: "p1" } }, ["mine"]), {
    scope: "mine",
    filters: { deadline: "today", project: "p1", customer: "all", status: "DONE" },
  });
  assert.equal(parseMyTasksPrefs({ scope: "team" }, ["mine", "team"]).scope, "team");
  assert.deepEqual(parseMyTasksPrefs("rác", ["mine"]), { scope: "mine", filters: DEFAULT_FILTERS });
  assert.deepEqual(parseMyTasksPrefs({ filters: { deadline: "x", status: "y", project: 3 } }, ["mine"]).filters, DEFAULT_FILTERS);
});
