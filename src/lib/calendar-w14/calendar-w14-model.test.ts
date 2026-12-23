// node:test — chạy: npx tsx --test src/lib/calendar-w14/calendar-w14-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { MyWorkEntry, MyWorkItemEntry } from "@/lib/my-work-types";
import {
  BOARD_COLUMNS,
  PERSON_COLORS,
  boardColumns,
  buildEntries,
  colorClashes,
  filterEntries,
  filterTasks,
  gridWeeks,
  initialWeek,
  legendPeople,
  minutesSince,
  monthRange,
  osEventEntry,
  personColorIndex,
  rangeError,
  taskEntry,
  weekOverlaps,
  type CalendarOsEvent,
  type GoogleCalendarEvent,
} from "./calendar-w14-model";

// Dữ liệu giả (spec mục 11 — test bằng dữ liệu giả).
const ANNA = { id: "u_anna", name: "Anna" };
const TRANG = { id: "u_trang", name: "Thu Trang" };

function task(over: Partial<MyWorkItemEntry> = {}): MyWorkEntry {
  return {
    kind: "item",
    id: "w1",
    key: "OGS-1",
    title: "Gửi báo giá",
    status: "TODO",
    priority: "MEDIUM",
    space: { id: "s1", key: "OGS", name: "OGS" },
    sprint: null,
    deadline: "2026-12-10",
    deadlineTime: "14:30",
    deadlineFromParent: false,
    estimate: null,
    spentMinutes: 0,
    upcomingMinutes: 0,
    remainingMinutes: null,
    overrunMinutes: 0,
    nextBlock: null,
    workItemId: "w1",
    project: null,
    customer: null,
    assignee: ANNA,
    type: null,
    epic: null,
    checklist: { done: 0, total: 0 },
    ...over,
  } as MyWorkEntry;
}

const EVENT: CalendarOsEvent = {
  id: "e1",
  title: "Họp khách",
  notes: null,
  // 09:00 – 10:00 giờ VN ngày 11/12.
  startAt: "2026-12-11T02:00:00.000Z",
  endAt: "2026-12-11T03:00:00.000Z",
  owner: TRANG,
  attendees: [ANNA],
  isLive: false,
  canEdit: true,
};

const GOOGLE: GoogleCalendarEvent = { id: "g1", title: "Nha sĩ", day: "2026-12-12", time: "08:00", endTime: "09:00", link: "https://www.google.com/calendar/event?eid=x" };

test("monthRange: ngày đầu / cuối tháng (cả tháng 2 năm nhuận)", () => {
  assert.deepEqual(monthRange("2026-12-17"), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(monthRange("2028-02-05"), { from: "2028-02-01", to: "2028-02-29" });
});

test("rangeError: sai thứ tự / quá dài / hợp lệ", () => {
  assert.equal(rangeError({ from: "2026-12-01", to: "2026-12-31" }), null);
  assert.equal(rangeError({ from: "2026-12-31", to: "2026-12-01" }), "order");
  assert.equal(rangeError({ from: "2026-01-01", to: "2026-12-31" }), "tooLong");
  assert.equal(rangeError({ from: "x", to: "2026-12-31" }), "invalid");
});

test("taskEntry: ngày = hạn, giờ = giờ hạn; không có hạn → không lên lịch", () => {
  const entry = taskEntry(task())!;
  assert.equal(entry.key, "task:w1");
  assert.equal(entry.day, "2026-12-10");
  assert.equal(entry.time, "14:30");
  assert.equal(entry.status, "TODO");
  assert.equal(entry.source, "os");
  assert.equal(taskEntry(task({ deadline: null })), null);
  const sub = taskEntry({ ...task(), kind: "subtask", parent: { id: "w0", key: null, title: "cha" } } as MyWorkEntry)!;
  assert.equal(sub.kind, "subtask");
});

test("AC1: tiêu đề lịch lấy thẳng từ bản ghi việc (đổi ở Công việc → Lịch đổi theo, không bản sao)", () => {
  const data = { tasks: [task({ title: "Tên mới" })], events: [], me: ANNA };
  assert.equal(buildEntries(data, [])[0].title, "Tên mới");
});

test("osEventEntry: giờ VN, PIC = chủ lịch, người tham dự khớp lọc PIC, không có trạng thái", () => {
  const entry = osEventEntry(EVENT);
  assert.equal(entry.day, "2026-12-11");
  assert.equal(entry.time, "09:00");
  assert.equal(entry.endTime, "10:00");
  assert.equal(entry.kind, "event");
  assert.equal(entry.status, null);
  assert.deepEqual(entry.personIds, [TRANG.id, ANNA.id]);
  assert.equal(osEventEntry({ ...EVENT, isLive: true }).kind, "live");
});

test("AC2: sự kiện Google có nguồn google + link mở trên Google; buildEntries sắp theo ngày, giờ", () => {
  const entries = buildEntries({ tasks: [task()], events: [EVENT], me: ANNA }, [GOOGLE]);
  assert.deepEqual(entries.map((e) => e.key), ["task:w1", "event:e1", "google:g1"]);
  const g = entries[2];
  assert.equal(g.source, "google");
  assert.equal(g.link, GOOGLE.link);
  assert.equal(g.pic?.id, ANNA.id);
});

test("AC7: lọc 1 PIC → chỉ còn mục của người đó (gồm sự kiện họ tham dự); lọc khoảng ngày", () => {
  const entries = buildEntries({ tasks: [task(), task({ id: "w2", assignee: TRANG })], events: [EVENT], me: ANNA }, []);
  const range = { from: "2026-12-01", to: "2026-12-31" };
  assert.deepEqual(filterEntries(entries, { range, pic: TRANG.id }).map((e) => e.key), ["task:w2", "event:e1"]);
  assert.deepEqual(filterEntries(entries, { range, pic: "u_khac" }), []);
  assert.deepEqual(filterEntries(entries, { range: { from: "2026-12-11", to: "2026-12-11" }, pic: null }).map((e) => e.key), ["event:e1"]);
  const tasks = [task(), task({ id: "w2", assignee: TRANG })];
  assert.deepEqual(filterTasks(tasks, { range, pic: TRANG.id }).map((t) => t.id), ["w2"]);
});

test("legendPeople: người có mục trong khoảng, PIC đang lọc luôn có", () => {
  const entries = buildEntries({ tasks: [task()], events: [], me: ANNA }, [GOOGLE]);
  const range = { from: "2026-12-01", to: "2026-12-31" };
  assert.deepEqual(legendPeople(entries, [ANNA, TRANG], range, null).map((p) => p.id), [ANNA.id]);
  assert.deepEqual(legendPeople(entries, [ANNA, TRANG], range, TRANG.id).map((p) => p.id), [ANNA.id, TRANG.id]);
});

test("màu nhân sự: 12 màu cố định, ổn định theo mã; báo trùng khi 2 người cùng màu", () => {
  assert.equal(PERSON_COLORS.length, 12);
  assert.equal(personColorIndex("u_anna"), personColorIndex("u_anna"));
  const people = Array.from({ length: 13 }, (_, i) => ({ id: `u${i}`, name: `N${i}` }));
  assert.ok(colorClashes(people).length >= 1, "13 người / 12 màu → chắc chắn trùng");
  const distinct: { id: string; name: string }[] = [];
  const seen = new Set<number>();
  for (let i = 0; distinct.length < 3; i++) {
    const idx = personColorIndex(`p${i}`);
    if (!seen.has(idx)) {
      seen.add(idx);
      distinct.push({ id: `p${i}`, name: `P${i}` });
    }
  }
  assert.deepEqual(colorClashes(distinct), []);
});

test("gridWeeks: tuần T2 → CN phủ trọn khoảng", () => {
  const weeks = gridWeeks({ from: "2026-12-01", to: "2026-12-31" });
  assert.equal(weeks[0][0], "2026-11-30");
  assert.equal(weeks.at(-1)![6], "2027-01-03");
  assert.ok(weeks.every((w) => w.length === 7));
});

test("tab Tuần: tuần đầu theo hôm nay (trong khoảng) hoặc ngày Từ; ‹ › khoá ngoài khoảng", () => {
  const range = { from: "2026-12-01", to: "2026-12-31" };
  assert.equal(initialWeek(range, "2026-12-17"), "2026-12-14");
  assert.equal(initialWeek(range, "2027-02-01"), "2026-11-30");
  assert.equal(weekOverlaps("2026-11-30", range), true);
  assert.equal(weekOverlaps("2026-11-23", range), false);
  assert.equal(weekOverlaps("2027-01-04", range), false);
});

test("AC6: Board đúng 5 cột theo thứ tự, không Đã hủy; đổi tại chỗ chuyển cột", () => {
  assert.deepEqual([...BOARD_COLUMNS], ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED"]);
  const tasks = [task(), task({ id: "w2", status: "CANCELLED" }), task({ id: "w3", status: "BLOCKED" })];
  const cols = boardColumns(tasks);
  assert.deepEqual(Object.keys(cols), [...BOARD_COLUMNS]);
  assert.deepEqual(cols.TODO.map((t) => t.id), ["w1"]);
  assert.deepEqual(cols.BLOCKED.map((t) => t.id), ["w3"]);
  assert.equal(Object.values(cols).flat().some((t) => t.status === "CANCELLED"), false);
  const moved = boardColumns(tasks, new Map([["item:w1", "IN_PROGRESS"]]));
  assert.deepEqual(moved.TODO, []);
  assert.deepEqual(moved.IN_PROGRESS.map((t) => [t.id, t.status]), [["w1", "IN_PROGRESS"]]);
});

test("minutesSince: số phút từ lần máy chủ lấy, không âm", () => {
  const at = "2026-12-23T01:00:00.000Z";
  assert.equal(minutesSince(at, Date.parse(at) + 4 * 60_000 + 30_000), 4);
  assert.equal(minutesSince(at, Date.parse(at) - 60_000), 0);
});
