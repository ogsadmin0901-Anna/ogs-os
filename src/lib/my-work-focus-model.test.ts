import { test } from "node:test";
import assert from "node:assert/strict";
import type { MyWorkItemEntry } from "@/lib/my-work-types";
import {
  FOCUS_GROUPS,
  buildFocus,
  focusGroupOf,
  focusTodayHint,
  isDoneToday,
  isMyFocusEntry,
  visibleFocusGroups,
} from "./my-work-focus-model";

type Entry = MyWorkItemEntry;

const vn = (local: string) => new Date(`${local}+07:00`);
const NOW = vn("2026-12-27T10:00:00");
const TODAY = "2026-12-27";
const ME = { id: "me", name: "Anna" };
const OTHER = { id: "u2", name: "Bình" };

let seq = 0;
function entry(over: Partial<Entry> = {}): Entry {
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
    assignee: ME,
    workspace: "client",
    closedAt: null,
    deadline: null,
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

const build = (entries: Entry[], viewerId: string | null = "me") => buildFocus(entries, { viewerId, now: NOW });

test("focusGroupOf: ranh giới hôm qua / hôm nay / mai / +7 / +8 / không hạn (AC6)", () => {
  assert.equal(focusGroupOf(entry({ deadline: "2026-12-26" }), TODAY), "overdue");
  assert.equal(focusGroupOf(entry({ deadline: "2026-01-01" }), TODAY), "overdue");
  assert.equal(focusGroupOf(entry({ deadline: "2026-12-27" }), TODAY), "today");
  assert.equal(focusGroupOf(entry({ deadline: "2026-12-28" }), TODAY), "upcoming");
  assert.equal(focusGroupOf(entry({ deadline: "2027-01-03" }), TODAY), "upcoming", "+7 ngày vẫn là Sắp đến hạn");
  assert.equal(focusGroupOf(entry({ deadline: "2027-01-04" }), TODAY), "backlog", "+8 ngày → Backlog");
  assert.equal(focusGroupOf(entry({ deadline: null }), TODAY), "backlog");
});

test("focusGroupOf: hạn có giờ hôm nay đã qua giờ vẫn ở Hôm nay (xét theo NGÀY)", () => {
  assert.equal(focusGroupOf(entry({ deadline: TODAY, deadlineTime: "08:00" }), TODAY), "today");
});

const waitingOf = (over: Partial<NonNullable<Entry["waiting"]>> = {}) => ({ userId: null, name: "Khách", what: "duyệt báo giá", followUpDate: null, ...over });

test("focusGroupOf: Waiting for thắng mọi nhóm theo hạn (AC6, spec mục 9)", () => {
  for (const deadline of ["2026-12-20", TODAY, "2026-12-29", "2027-02-01", null]) {
    assert.equal(focusGroupOf(entry({ deadline, waiting: waitingOf() }), TODAY), "waiting", `hạn ${deadline}`);
    // Chưa tới ngày follow-up → vẫn Chờ người khác.
    assert.equal(focusGroupOf(entry({ deadline, waiting: waitingOf({ followUpDate: "2026-12-28" }) }), TODAY), "waiting");
  }
  // Hàm đọc Waiting for truyền vào thay cho mặc định.
  assert.equal(focusGroupOf(entry({ deadline: TODAY }), TODAY, () => "waiting"), "waiting");
  assert.equal(focusGroupOf(entry({ deadline: TODAY, waiting: waitingOf() }), TODAY, () => null), "today");
});

test("focusGroupOf: OGS-311 — việc chờ đã tới / quá ngày follow-up → Hôm nay (luật chung của Đang chờ)", () => {
  assert.equal(focusGroupOf(entry({ deadline: "2027-02-01", waiting: waitingOf({ followUpDate: TODAY }) }), TODAY), "today");
  assert.equal(focusGroupOf(entry({ deadline: null, waiting: waitingOf({ followUpDate: "2026-12-20" }) }), TODAY), "today");
  assert.equal(focusGroupOf(entry({ deadline: "2026-12-20", waiting: waitingOf({ followUpDate: "2026-12-26" }) }), TODAY), "today");
});

test("focusGroupOf: không có trạng thái chờ (null / mọi ô trống) → xét theo hạn", () => {
  assert.equal(focusGroupOf(entry({ deadline: TODAY, waiting: null }), TODAY), "today");
  assert.equal(focusGroupOf(entry({ deadline: TODAY, waiting: { userId: null, name: null, what: null, followUpDate: null } }), TODAY), "today");
});

test("focusGroupOf: việc đã đóng → không vào nhóm nào", () => {
  assert.equal(focusGroupOf(entry({ status: "DONE", deadline: TODAY }), TODAY), null);
  assert.equal(focusGroupOf(entry({ status: "CANCELLED", deadline: TODAY }), TODAY), null);
});

test("buildFocus: AC1 — mỗi việc đúng 1 nhóm, số đếm khớp danh sách", () => {
  const overdue = entry({ deadline: "2026-12-25" });
  const today = entry({ deadline: TODAY });
  const in3 = entry({ deadline: "2026-12-30" });
  const in10 = entry({ deadline: "2027-01-06" });
  const none = entry();
  const result = build([none, in10, in3, today, overdue]);
  assert.deepEqual(result.groups.overdue, [overdue]);
  assert.deepEqual(result.groups.today, [today]);
  assert.deepEqual(result.groups.upcoming, [in3]);
  assert.deepEqual(result.groups.backlog, [in10, none], "Backlog: có hạn trước, không hạn sau");
  assert.deepEqual(result.groups.waiting, []);
  const all = FOCUS_GROUPS.flatMap((id) => result.groups[id]);
  assert.equal(new Set(all).size, all.length, "không việc nào lặp");
  assert.equal(all.length, 5);
  for (const id of FOCUS_GROUPS) assert.equal(result.counts[id], result.groups[id].length);
  assert.equal(result.openTotal, 5);
});

test("buildFocus: AC4 — chỉ việc tôi là Người làm, bỏ việc tôi tạo giao người khác / chưa giao / đã lưu trữ", () => {
  const mine = entry({ deadline: TODAY });
  const result = build([
    mine,
    entry({ deadline: TODAY, assignee: OTHER, createdByMe: true }),
    entry({ deadline: TODAY, assignee: null }),
    entry({ deadline: TODAY, archived: true }),
  ]);
  assert.deepEqual(result.groups.today, [mine]);
  assert.equal(result.openTotal, 1);
  assert.equal(build([mine], null).openTotal, 0, "không biết người xem → không có việc");
  assert.equal(isMyFocusEntry({ assignee: ME, archived: false }, "me"), true);
  assert.equal(isMyFocusEntry({ assignee: ME, archived: true }, "me"), false);
});

test("buildFocus: Đã xong hôm nay — chỉ Hoàn thành trong hôm nay, không tính Hủy / hôm qua / của người khác (AC3, AC4)", () => {
  const doneEarly = entry({ status: "DONE", closedAt: vn("2026-12-27T08:00:00").toISOString() });
  const doneLate = entry({ status: "DONE", closedAt: vn("2026-12-27T09:30:00").toISOString() });
  const result = build([
    doneEarly,
    doneLate,
    entry({ status: "CANCELLED", closedAt: vn("2026-12-27T09:00:00").toISOString() }),
    entry({ status: "DONE", closedAt: vn("2026-12-26T23:59:00").toISOString() }),
    entry({ status: "DONE", closedAt: vn("2026-12-27T09:00:00").toISOString(), assignee: OTHER }),
    entry({ status: "DONE", closedAt: null }),
  ]);
  assert.deepEqual(result.doneToday, [doneLate, doneEarly], "mới xong trước");
  assert.equal(result.openTotal, 0);
  // 00:30 sáng 27/12 giờ VN = 17:30 UTC ngày 26 → vẫn là hôm nay.
  assert.equal(isDoneToday({ status: "DONE", closedAt: "2026-12-26T17:30:00.000Z" }, TODAY), true);
  assert.equal(isDoneToday({ status: "DONE", closedAt: "2026-12-26T16:59:00.000Z" }, TODAY), false);
});

test("buildFocus: tick Done → việc rời nhóm, Đã xong hôm nay +1; bỏ tick → về đúng nhóm", () => {
  const task = entry({ deadline: TODAY });
  const before = build([task]);
  assert.equal(before.counts.today, 1);
  assert.equal(before.doneToday.length, 0);
  const done = { ...task, status: "DONE" as const, closedAt: NOW.toISOString() };
  const after = build([done]);
  assert.equal(after.counts.today, 0);
  assert.deepEqual(after.doneToday, [done]);
  const undone = { ...done, status: "TODO" as const, closedAt: null };
  assert.deepEqual(build([undone]).groups.today, [undone]);
});

test("buildFocus: qua nửa đêm → xếp lại theo ngày mới", () => {
  const task = entry({ deadline: TODAY });
  assert.equal(buildFocus([task], { viewerId: "me", now: vn("2026-12-27T23:59:00") }).counts.today, 1);
  const next = buildFocus([task], { viewerId: "me", now: vn("2026-12-28T00:01:00") });
  assert.equal(next.counts.today, 0);
  assert.equal(next.counts.overdue, 1);
});

test("buildFocus: xếp trong nhóm — hạn sớm trước, có giờ trước, ưu tiên cao trước", () => {
  const a = entry({ deadline: "2026-12-20", priority: "LOW" });
  const b = entry({ deadline: "2026-12-22", priority: "CRITICAL" });
  const c = entry({ deadline: TODAY, deadlineTime: "15:00" });
  const d = entry({ deadline: TODAY, deadlineTime: "09:00" });
  const e = entry({ deadline: TODAY, priority: "HIGH" });
  const f = entry({ deadline: TODAY, priority: "LOW" });
  const result = build([b, a, f, e, c, d]);
  assert.deepEqual(result.groups.overdue, [a, b]);
  assert.deepEqual(result.groups.today, [d, c, e, f]);
});

test("visibleFocusGroups: Hôm nay luôn hiện, nhóm trống khác ẩn, đúng thứ tự", () => {
  assert.deepEqual(visibleFocusGroups({ today: 0, overdue: 0, waiting: 0, upcoming: 0, backlog: 0 }), ["today"]);
  assert.deepEqual(visibleFocusGroups({ today: 0, overdue: 2, waiting: 0, upcoming: 0, backlog: 1 }), ["today", "overdue", "backlog"]);
  assert.deepEqual(visibleFocusGroups({ today: 1, overdue: 1, waiting: 1, upcoming: 1, backlog: 1 }), [...FOCUS_GROUPS]);
});

test("focusTodayHint: AC2 — Hôm nay trống mà còn việc mở → gợi ý Quá hạn / Backlog; hết việc mở → không gợi ý", () => {
  const entries = [
    ...Array.from({ length: 4 }, () => entry({ deadline: "2026-12-20" })),
    ...Array.from({ length: 6 }, () => entry()),
  ];
  assert.deepEqual(focusTodayHint(build(entries)), { overdue: 4, backlog: 6 });
  assert.equal(focusTodayHint(build([entry({ deadline: TODAY })])), null);
  assert.equal(focusTodayHint(build([])), null);
  assert.deepEqual(focusTodayHint(build([entry({ deadline: "2026-12-29" })])), { overdue: 0, backlog: 0 });
});
