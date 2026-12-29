// node:test — chạy: npx tsx --test src/lib/calendar-w14/calendar-w14-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { MyWorkEntry, MyWorkItemEntry } from "@/lib/my-work-types";
import {
  BOARD_COLUMNS,
  PERSON_COLORS,
  boardColumns,
  buildEntries,
  GOOGLE_COLOR,
  assignPersonColors,
  dayDots,
  entryClosed,
  entryColor,
  formatCalendarDay,
  formatCalendarMonth,
  formatCalendarWeek,
  hideBotEntries,
  hideBotPeople,
  personPalette,
  filterEntries,
  filterTasks,
  gridWeeks,
  initialWeek,
  legendPeople,
  minutesSince,
  monthRange,
  osEventEntry,
  rangeError,
  taskEntry,
  w14QuickCreateDates,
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

test("personPalette: 12 màu sẵn trước, quá 12 thì sinh thêm HSL — luôn khác nhau", () => {
  assert.equal(PERSON_COLORS.length, 12);
  assert.deepEqual(personPalette(3), PERSON_COLORS.slice(0, 3));
  assert.deepEqual(personPalette(12), [...PERSON_COLORS]);
  const big = personPalette(40);
  assert.equal(big.length, 40);
  assert.deepEqual(big.slice(0, 12), [...PERSON_COLORS]);
  assert.ok(big[12].solid.startsWith("hsl("));
  assert.equal(new Set(big.map((c) => c.solid)).size, 40);
  assert.deepEqual(personPalette(0), []);
});

// OGS-229 — người: ngày tạo tài khoản quyết định thứ tự màu.
const P = (id: string, createdAt: string, isBot = false) => ({ id, name: id, createdAt, isBot });

test("AC5: assignPersonColors — mỗi người 1 màu, theo ngày tạo (cùng ngày → id), không phụ thuộc thứ tự đầu vào", () => {
  const people = [P("u_thien_an", "2026-03-01"), P("u_binh", "2026-01-05"), P("u_anna", "2026-01-05"), P("u_dev_bot", "2025-12-01", true)];
  const colors = assignPersonColors(people);
  assert.equal(colors.get("u_anna"), PERSON_COLORS[0]);
  assert.equal(colors.get("u_binh"), PERSON_COLORS[1]);
  assert.equal(colors.get("u_thien_an"), PERSON_COLORS[2]);
  // Bot tạo sớm nhất vẫn không chiếm màu của người; bot có màu riêng, khác mọi người.
  const bot = colors.get("u_dev_bot")!;
  assert.ok(bot && !PERSON_COLORS.includes(bot));
  assert.equal(new Set([...colors.values()].map((c) => c.solid)).size, 4);
  assert.deepEqual(assignPersonColors([...people].reverse()), colors);
});

test("AC5: màu không đổi khi đổi tháng (người có mục ngoài danh sách khác nhau) và người mới nhận màu cuối", () => {
  const people = Array.from({ length: 15 }, (_, i) => P(`u${String(i).padStart(2, "0")}`, `2026-01-${String(i + 1).padStart(2, "0")}`));
  const dec = assignPersonColors(people, ["locked_a"]);
  const jan = assignPersonColors(people, ["locked_b", "locked_c"]);
  for (const p of people) assert.equal(dec.get(p.id)!.solid, jan.get(p.id)!.solid);
  const all = [...jan.values()].map((c) => c.solid);
  assert.equal(new Set(all).size, all.length, "17 màu khác nhau");
  const withNew = assignPersonColors([...people.slice(0, 5), P("u_new", "2026-12-23")]);
  for (const p of people.slice(0, 5)) assert.equal(withNew.get(p.id), dec.get(p.id));
  assert.equal(withNew.get("u_new"), PERSON_COLORS[5]);
});

test("entryColor: Google / chưa giao → xám; người lạ (chưa cấp màu) → xám", () => {
  const colors = assignPersonColors([P(ANNA.id, "2026-01-01")]);
  assert.equal(entryColor({ source: "os", pic: ANNA }, colors), PERSON_COLORS[0]);
  assert.equal(entryColor({ source: "google", pic: ANNA }, colors), GOOGLE_COLOR);
  assert.equal(entryColor({ source: "os", pic: null }, colors), GOOGLE_COLOR);
  assert.equal(entryColor({ source: "os", pic: TRANG }, colors), GOOGLE_COLOR);
});

test("AC5: bot ẩn ở lịch / chú thích, trừ khi ô PIC chọn đúng bot", () => {
  const BOT = { id: "u_bot", name: "Agent Dev" };
  const entries = [
    { key: "a", pic: ANNA },
    { key: "b", pic: BOT },
    { key: "c", pic: null },
  ];
  const bots = new Set([BOT.id]);
  assert.deepEqual(hideBotEntries(entries, bots, null).map((e) => e.key), ["a", "c"]);
  assert.deepEqual(hideBotEntries(entries, bots, ANNA.id).map((e) => e.key), ["a", "c"]);
  assert.deepEqual(hideBotEntries(entries, bots, BOT.id).map((e) => e.key), ["a", "b", "c"]);
  assert.deepEqual(hideBotEntries(entries, new Set(), null).map((e) => e.key), ["a", "b", "c"]);
  assert.deepEqual(hideBotPeople([ANNA, BOT], bots, null).map((p) => p.id), [ANNA.id]);
  assert.deepEqual(hideBotPeople([ANNA, BOT], bots, BOT.id).map((p) => p.id), [ANNA.id, BOT.id]);
});

test("dayDots: tối đa 3 chấm theo PIC khác nhau (ngày > 3 người vẫn 3 chấm)", () => {
  const people = ["a", "b", "c", "d"].map((id, i) => P(id, `2026-01-0${i + 1}`));
  const colors = assignPersonColors(people);
  const pic = (id: string) => ({ id, name: id });
  const list = [
    { source: "os" as const, pic: pic("a") },
    { source: "os" as const, pic: pic("a") },
    { source: "os" as const, pic: pic("b") },
    { source: "os" as const, pic: pic("c") },
    { source: "os" as const, pic: pic("d") },
  ];
  assert.deepEqual(dayDots(list, colors), PERSON_COLORS.slice(0, 3));
  assert.deepEqual(dayDots(list.slice(0, 2), colors), [PERSON_COLORS[0]]);
  assert.deepEqual(dayDots([], colors), []);
});

test("AC4: ngày / tháng / tuần 1 kiểu ngắn theo ngôn ngữ", () => {
  assert.equal(formatCalendarDay("2026-12-01", "vi"), "1/12/2026");
  assert.equal(formatCalendarDay("2026-12-01", "en"), "1 Dec 2026");
  assert.equal(formatCalendarMonth("2026-12", "vi"), "Tháng 12/2026");
  assert.equal(formatCalendarMonth("2026-03", "en"), "Mar 2026");
  assert.equal(formatCalendarWeek("2026-12-28", "vi"), "28/12/2026 – 3/1/2027");
  assert.equal(formatCalendarWeek("2026-11-30", "en"), "30 Nov 2026 – 6 Dec 2026");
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

test("w14QuickCreateDates: tạo từ ô ngày W14 → Ngày làm + Hạn = ngày đó, việc mới lên đúng ô (W14 xếp theo Hạn)", () => {
  const dates = w14QuickCreateDates("2026-12-29");
  assert.deepEqual(dates, { defaultDate: "2026-12-29", workDate: "2026-12-29" });
  // Việc lưu với Hạn = defaultDate → mục lịch nằm ở ô 29/12.
  const created = taskEntry(task({ deadline: dates.defaultDate, deadlineTime: null }))!;
  assert.equal(created.day, "2026-12-29");
  // Chỉ có Ngày làm (không Hạn) thì W14 không xếp được vào ô — lý do phải điền sẵn Hạn.
  assert.equal(taskEntry(task({ deadline: null })), null);
});

test("OGS-371: cuộc họp trên Lịch W14 — mục mang trạng thái họp, Đã hủy gạch ngang; sự kiện thường không đổi", () => {
  const plain = osEventEntry(EVENT);
  assert.equal("meetingStatus" in plain, false);
  assert.equal(entryClosed(plain), false);
  const meeting = osEventEntry({ ...EVENT, meeting: { status: "SCHEDULED" } });
  assert.equal(meeting.meetingStatus, "SCHEDULED");
  assert.equal(entryClosed(meeting), false);
  // Cùng 1 Meeting ID → người chủ trì và người được mời đều lọc ra được theo PIC.
  assert.deepEqual(meeting.personIds, [TRANG.id, ANNA.id]);
  assert.equal(entryClosed(osEventEntry({ ...EVENT, meeting: { status: "CANCELLED" } })), true);
});
