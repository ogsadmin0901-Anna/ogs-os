// node:test — chạy: npx tsx --test src/lib/work-week/progress.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildHistory,
  compareWeekTasks,
  normalizePercent,
  parseSnapshotKey,
  resolveProgress,
  subtaskPercent,
  checklistPercent,
  taskPercent,
  snapshotKey,
  summarizeWeek,
  weekReasons,
  weekStartPercent,
  type WeekReasonInput,
} from "@/lib/work-week/progress";

const WEEK = "2026-10-19";
const WEEK_END = "2026-10-25";
const DAYS = ["2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25"];

const base: WeekReasonInput = { scheduled: false, deadline: null, inSprint: false, status: "TODO", doneInWeek: false };

test("snapshot key: w:/s: và đọc ngược", () => {
  assert.equal(snapshotKey("item", "abc"), "w:abc");
  assert.equal(snapshotKey("subtask", "xyz"), "s:xyz");
  assert.deepEqual(parseSnapshotKey("w:abc"), { kind: "item", id: "abc" });
  assert.deepEqual(parseSnapshotKey("s:xyz"), { kind: "subtask", id: "xyz" });
  assert.equal(parseSnapshotKey("x:1"), null);
  assert.equal(parseSnapshotKey("w:"), null);
});

test("% nhập tay: làm tròn, kẹp 0..100, không phải số → null", () => {
  assert.equal(normalizePercent(42.6), 43);
  assert.equal(normalizePercent(-5), 0);
  assert.equal(normalizePercent(250), 100);
  assert.equal(normalizePercent(Number.NaN), null);
  assert.equal(normalizePercent("50"), null);
});

test("nguồn %: checklist > tay > trạng thái; DONE không checklist = 100", () => {
  assert.deepEqual(resolveProgress({ checklist: { done: 1, total: 3 }, manual: 90, status: "IN_PROGRESS" }), { progress: 33, source: "checklist" });
  assert.deepEqual(resolveProgress({ checklist: { done: 0, total: 0 }, manual: 40, status: "IN_PROGRESS" }), { progress: 40, source: "manual" });
  assert.deepEqual(resolveProgress({ checklist: null, manual: null, status: "TODO" }), { progress: 0, source: "status" });
  assert.deepEqual(resolveProgress({ checklist: null, manual: null, status: "DONE" }), { progress: 100, source: "status" });
  assert.deepEqual(resolveProgress({ checklist: null, manual: 60, status: "DONE" }), { progress: 100, source: "status" });
  // Checklist chưa xong hết dù việc đã DONE → vẫn theo checklist.
  assert.deepEqual(resolveProgress({ checklist: { done: 2, total: 4 }, manual: null, status: "DONE" }), { progress: 50, source: "checklist" });
  // Có % từng subtask → trung bình (subtask đang làm dở cũng được tính).
  assert.deepEqual(resolveProgress({ checklist: { done: 0, total: 2, percents: [50, 0] }, manual: null, status: "IN_PROGRESS" }), { progress: 25, source: "checklist" });
});

test("chọn việc của tuần: lịch / hạn chót / sprint / xong trong tuần", () => {
  assert.deepEqual(weekReasons(base, WEEK, WEEK_END), []);
  assert.deepEqual(weekReasons({ ...base, scheduled: true }, WEEK, WEEK_END), ["scheduled"]);
  assert.deepEqual(weekReasons({ ...base, deadline: "2026-10-25" }, WEEK, WEEK_END), ["deadline"]);
  assert.deepEqual(weekReasons({ ...base, deadline: "2026-10-26" }, WEEK, WEEK_END), []);
  assert.deepEqual(weekReasons({ ...base, deadline: "2026-10-18" }, WEEK, WEEK_END), []);
  assert.deepEqual(weekReasons({ ...base, inSprint: true }, WEEK, WEEK_END), ["sprint"]);
  // Sprint đang chạy nhưng việc đã xong (không xong trong tuần) → không tính.
  assert.deepEqual(weekReasons({ ...base, inSprint: true, status: "DONE" }, WEEK, WEEK_END), []);
  // Việc Hủy trong sprint cũng không còn mở (OGS-84).
  assert.deepEqual(weekReasons({ ...base, inSprint: true, status: "CANCELLED" }, WEEK, WEEK_END), []);
  assert.deepEqual(weekReasons({ ...base, status: "DONE", doneInWeek: true }, WEEK, WEEK_END), ["done"]);
  // Đã mở lại (không còn DONE) → không còn lý do "xong".
  assert.deepEqual(weekReasons({ ...base, status: "IN_PROGRESS", doneInWeek: true }, WEEK, WEEK_END), []);
  assert.deepEqual(
    weekReasons({ scheduled: true, deadline: "2026-10-20", inSprint: true, status: "IN_PROGRESS", doneInWeek: false }, WEEK, WEEK_END),
    ["scheduled", "deadline", "sprint"],
  );
});

test("thứ tự: chưa xong → hạn chót (không hạn cuối) → mã", () => {
  const rows = [
    { status: "DONE", deadline: "2026-10-19", key: "A-1", title: "x" },
    { status: "TODO", deadline: null, key: "A-2", title: "x" },
    { status: "TODO", deadline: "2026-10-22", key: "A-10", title: "x" },
    { status: "TODO", deadline: "2026-10-22", key: "A-9", title: "x" },
  ];
  assert.deepEqual([...rows].sort(compareWeekTasks).map((r) => r.key), ["A-9", "A-10", "A-2", "A-1"]);
});

test("đường tiến độ: nối tiếp snapshot, hôm nay = % hiện tại, tương lai null, giờ cộng dồn", () => {
  const history = buildHistory({
    days: DAYS,
    today: "2026-10-22",
    snapshots: [
      { date: "2026-10-15", percent: 10 },
      { date: "2026-10-20", percent: 30 },
      { date: "2026-10-22", percent: 45 },
    ],
    livePercent: 50,
    spentBeforeSeconds: 3600,
    spentDaySeconds: new Map([
      ["2026-10-19", 1800],
      ["2026-10-21", 5400],
      ["2026-10-22", 659],
    ]),
  });
  assert.deepEqual(
    history.map((p) => p.percent),
    [10, 30, 30, 50, null, null, null],
  );
  assert.deepEqual(
    history.map((p) => p.spentMinutes),
    [90, 90, 180, 190, null, null, null],
  );
});

test("đường tiến độ: chưa có snapshot nào trước đó → null tới hôm nay; tuần đã qua không có điểm live", () => {
  const fresh = buildHistory({
    days: DAYS,
    today: "2026-10-21",
    snapshots: [],
    livePercent: 0,
    spentBeforeSeconds: 0,
    spentDaySeconds: new Map(),
  });
  assert.deepEqual(fresh.map((p) => p.percent), [null, null, 0, null, null, null, null]);
  const past = buildHistory({
    days: DAYS,
    today: "2026-11-02",
    snapshots: [{ date: "2026-10-23", percent: 80 }],
    livePercent: 100,
    spentBeforeSeconds: 0,
    spentDaySeconds: new Map(),
  });
  assert.deepEqual(past.map((p) => p.percent), [null, null, null, null, 80, 80, 80]);
  assert.ok(past.every((p) => p.spentMinutes === 0));
});

test("tổng tuần: đếm xong, % trung bình, cộng ước lượng / đã làm", () => {
  assert.deepEqual(summarizeWeek([]), { tasks: 0, done: 0, avgProgress: null, estimateMinutes: 0, spentMinutes: 0 });
  assert.deepEqual(
    summarizeWeek([
      { status: "DONE", progress: 100, estimateMinutes: 120, summarySpentMinutes: 90 },
      { status: "TODO", progress: 25, estimateMinutes: null, summarySpentMinutes: 30 },
      { status: "IN_PROGRESS", progress: 40, estimateMinutes: 60, summarySpentMinutes: 0 },
    ]),
    { tasks: 3, done: 1, avgProgress: 55, estimateMinutes: 180, spentMinutes: 120 },
  );
});

test("subtaskPercent / checklistPercent: Xong = 100, còn lại theo % tự cập nhật, trung bình làm tròn", () => {
  assert.equal(subtaskPercent("DONE", 20), 100);
  assert.equal(subtaskPercent("IN_PROGRESS", 40), 40);
  assert.equal(subtaskPercent("TODO", null), 0);
  assert.equal(checklistPercent([]), null);
  assert.equal(checklistPercent([{ status: "DONE", progress: null }, { status: "IN_PROGRESS", progress: 50 }, { status: "TODO", progress: null }]), 50);
});

test("% 1 việc trên lịch (chip hạn chót / khối): checklist → trung bình subtask · không → % tay · Xong = 100", () => {
  // Có checklist: trung bình % subtask (Xong = 100), bỏ qua % tay của việc cha.
  const subtasks = [{ status: "DONE", progress: null }, { status: "IN_PROGRESS", progress: 40 }, { status: "TODO", progress: null }];
  assert.equal(taskPercent({ status: "IN_PROGRESS", manual: 90, subtasks }), 47);
  // Không checklist: % tay (làm tròn, kẹp), chưa cập nhật → 0.
  assert.equal(taskPercent({ status: "IN_PROGRESS", manual: 35.4, subtasks: [] }), 35);
  assert.equal(taskPercent({ status: "TODO", manual: null }), 0);
  assert.equal(taskPercent({ status: "TODO", manual: 140 }), 100);
  // Xong (không checklist) luôn 100 — % tay cũ không kéo lùi.
  assert.equal(taskPercent({ status: "DONE", manual: 20 }), 100);
});

test("weekStartPercent: xong trước T2 → 100 · không sửa từ trước T2 → % hiện tại · còn lại → snapshot trước tuần / 0", () => {
  const from = new Date("2026-11-01T17:00:00.000Z"); // T2 02/11 00:00 giờ VN
  const before = new Date("2026-10-30T08:00:00.000Z");
  const during = new Date("2026-11-02T03:00:00.000Z");
  // Xong thứ 6 tuần trước — snapshot cũ (50) không còn đúng
  assert.equal(weekStartPercent({ status: "DONE", progress: 100, doneAt: before, changedAt: during, snapshotPercent: 50 }, from), 100);
  // Xong mà không có lịch sử → theo lần sửa cuối
  assert.equal(weekStartPercent({ status: "DONE", progress: 100, doneAt: null, changedAt: before, snapshotPercent: null }, from), 100);
  // Xong TRONG tuần → mốc = snapshot trước tuần / 0
  assert.equal(weekStartPercent({ status: "DONE", progress: 100, doneAt: during, changedAt: during, snapshotPercent: 40 }, from), 40);
  assert.equal(weekStartPercent({ status: "DONE", progress: 100, doneAt: null, changedAt: during, snapshotPercent: null }, from), 0);
  // Chưa ai sửa từ trước T2 → % hiện tại chính là % lúc vào tuần (snapshot cũ hơn bị bỏ qua)
  assert.equal(weekStartPercent({ status: "IN_PROGRESS", progress: 80, doneAt: null, changedAt: before, snapshotPercent: 30 }, from), 80);
  // Sửa trong tuần → snapshot trước tuần, chưa có → 0
  assert.equal(weekStartPercent({ status: "IN_PROGRESS", progress: 80, doneAt: null, changedAt: during, snapshotPercent: 30 }, from), 30);
  assert.equal(weekStartPercent({ status: "IN_PROGRESS", progress: 80, doneAt: null, changedAt: during, snapshotPercent: null }, from), 0);
});

test("QMSDEV-55: % US theo giờ subtask (AC4) + fallback trung bình cộng khi không subtask nào có giờ", () => {
  const subs = [
    { status: "DONE", progress: null, estimate: 6 },
    { status: "TODO", progress: 0, estimate: 2 },
    { status: "TODO", progress: 0, estimate: null },
  ];
  assert.equal(checklistPercent(subs), 75);
  assert.equal(checklistPercent(subs.map((s) => ({ ...s, estimate: null }))), 33);
  assert.equal(resolveProgress({ checklist: { done: 1, total: 3, percents: [100, 0, 0], weights: [6, 2, null] }, manual: null, status: "TODO" }).progress, 75);
});
