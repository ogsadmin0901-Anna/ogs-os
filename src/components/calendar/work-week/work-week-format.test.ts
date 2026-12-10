// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/components/calendar/work-week/work-week-format.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { WeekTask } from "@/lib/work-week/types";
import { computeUnscheduled, planFromWeekTasks, signalsFromWeekTasks } from "@/lib/calendar-unscheduled";
import {
  applyChecklistToTasks,
  applyChecklistProgress,
  applyManualProgress,
  clampPercent,
  dailySpentMinutes,
  filterWeekTasks,
  isTaskOverdue,
  liveSummary,
  progressSourceText,
  sortWeekTasks,
  weekLabel,
} from "./work-week-format";
import { testTranslator } from "@/i18n/test-translator";
const tWorkWeekFormat = testTranslator("components.calendar.workWeek.workWeekFormat");

const DAYS = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08"];
const TODAY = "2026-11-04";

function task(over: Partial<WeekTask> = {}): WeekTask {
  return {
    kind: "item",
    id: "w1",
    key: "APP-1",
    title: "Việc",
    spaceId: "s1",
    spaceName: "App",
    parent: null,
    status: "TODO",
    deadline: null,
    estimateMinutes: null,
    spentMinutes: 0,
    upcomingMinutes: 0,
    checklist: null,
    checklistItems: [],
    progress: 0,
    progressSource: "status",
    manualProgress: null,
    history: DAYS.map((date) => ({ date, percent: date <= TODAY ? 0 : null, spentMinutes: date <= TODAY ? 0 : null })),
    startPercent: 0,
    canEdit: true,
    reasons: ["scheduled"],
    ...over,
  };
}

test("clampPercent kẹp 0..100 và làm tròn", () => {
  assert.equal(clampPercent(-5), 0);
  assert.equal(clampPercent(140), 100);
  assert.equal(clampPercent(33.6), 34);
  assert.equal(clampPercent(Number.NaN), 0);
});

test("sortWeekTasks: chưa xong trước, rồi theo hạn (không hạn cuối), rồi mã", () => {
  const list = [
    task({ id: "a", key: "APP-3", status: "DONE", progress: 100, deadline: "2026-11-01" }),
    task({ id: "b", key: "APP-2", deadline: null }),
    task({ id: "c", key: "APP-10", deadline: "2026-11-06" }),
    task({ id: "d", key: "APP-9", deadline: "2026-11-03" }),
  ];
  assert.deepEqual(sortWeekTasks(list).map((t) => t.id), ["d", "c", "b", "a"]);
});

test("filterWeekTasks + isTaskOverdue", () => {
  const list = [
    task({ id: "late", deadline: "2026-11-03" }),
    task({ id: "lateDone", deadline: "2026-11-03", status: "DONE", progress: 100 }),
    task({ id: "ok", deadline: "2026-11-06" }),
  ];
  assert.deepEqual(filterWeekTasks(list, "overdue", TODAY).map((t) => t.id), ["late"]);
  assert.deepEqual(filterWeekTasks(list, "open", TODAY).map((t) => t.id), ["late", "ok"]);
  assert.equal(filterWeekTasks(list, "all", TODAY).length, 3);
  assert.equal(isTaskOverdue(list[0], TODAY), true);
  assert.equal(isTaskOverdue(task({ deadline: TODAY }), TODAY), false);
});

test("filterWeekTasks 'unscheduled': việc của tuần chưa có lịch (subtask theo việc cha)", () => {
  const list = [
    task({ id: "us", reasons: ["deadline"] }),
    task({ id: "sub", kind: "subtask", parent: { id: "us", key: "APP-1", title: "US" }, reasons: ["sprint"] }),
    task({ id: "planned", reasons: ["sprint", "scheduled"] }),
    task({ id: "free", reasons: ["scheduled"] }),
  ];
  const state = computeUnscheduled(planFromWeekTasks(list), signalsFromWeekTasks(list));
  assert.deepEqual(filterWeekTasks(list, "unscheduled", TODAY, state).map((t) => t.id), ["us", "sub"]);
  // Không truyền trạng thái → không có gì để cảnh báo.
  assert.equal(filterWeekTasks(list, "unscheduled", TODAY).length, 0);
});

test("applyManualProgress: % tay + điểm hôm nay", () => {
  const next = applyManualProgress(task(), 60, TODAY);
  assert.equal(next.progress, 60);
  assert.equal(next.manualProgress, 60);
  assert.equal(next.progressSource, "manual");
  assert.equal(next.history.find((p) => p.date === TODAY)?.percent, 60);
  assert.equal(next.history.find((p) => p.date === "2026-11-03")?.percent, 0);
});

test("applyChecklistToTasks: tính lại checklist của việc cha + trạng thái subtask trong tuần", () => {
  const parent = task({
    checklist: { done: 1, total: 4 },
    checklistItems: [
      { id: "s1", title: "A", done: true, progress: 100, canEdit: true },
      { id: "s2", title: "B", done: false, progress: 0, canEdit: true },
      { id: "s3", title: "C", done: false, progress: 0, canEdit: true },
      { id: "s4", title: "D", done: false, progress: 0, canEdit: true },
    ],
    progress: 25,
    progressSource: "checklist",
  });
  const sub = task({ kind: "subtask", id: "s2", key: "APP-5" });
  const [p, s] = applyChecklistToTasks([parent, sub], "s2", true, TODAY);
  assert.deepEqual(p.checklist, { done: 2, total: 4 });
  assert.equal(p.progress, 50);
  assert.equal(p.history.find((x) => x.date === TODAY)?.percent, 50);
  assert.equal(s.status, "DONE");
  assert.equal(s.progress, 100);
  assert.equal(progressSourceText(tWorkWeekFormat, p), "Checklist 2/4");
});

test("liveSummary tính lại % trung bình và số việc xong", () => {
  const view = {
    summary: { tasks: 2, done: 0, avgProgress: 0, estimateMinutes: 120, spentMinutes: 30 },
    tasks: [task({ progress: 100, status: "DONE" }), task({ progress: 50 })],
  };
  assert.deepEqual(liveSummary(view), { tasks: 2, done: 1, avgProgress: 75, estimateMinutes: 120, spentMinutes: 30 });
  assert.equal(liveSummary({ ...view, tasks: [] }).avgProgress, null);
});

test("dailySpentMinutes từ phút cộng dồn", () => {
  const history = DAYS.map((date, i) => ({ date, percent: null, spentMinutes: i < 3 ? [30, 30, 90][i] : null }));
  assert.deepEqual(dailySpentMinutes(history), [30, 0, 60, null, null, null, null]);
});

test("weekLabel", () => {
  assert.equal(weekLabel(tWorkWeekFormat, "2026-11-02", "vi"), "Tuần 45 · 2/11 – 8/11");
});

test("applyChecklistProgress: % subtask đang làm kéo % việc cha (trung bình)", () => {
  const parent = task({
    checklist: { done: 0, total: 2 },
    checklistItems: [
      { id: "s1", title: "A", done: false, progress: 0, canEdit: true },
      { id: "s2", title: "B", done: false, progress: 0, canEdit: true },
    ],
    progress: 0,
    progressSource: "checklist",
  });
  const [p] = applyChecklistProgress([parent], "s1", 60, TODAY);
  assert.equal(p.progress, 30);
  assert.equal(p.checklistItems[0].progress, 60);
});
