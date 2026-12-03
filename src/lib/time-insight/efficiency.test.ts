// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/time-insight/*.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildEfficiency, type EfficiencyInput, type EfficiencyTask } from "@/lib/time-insight/efficiency";
import type { DailyLoadReport } from "@/lib/time-insight/daily-load";

const MONTH = { from: "2026-10-01", to: "2026-10-31" };
const TODAY = "2026-10-28";

function t(over: Partial<EfficiencyTask> & Pick<EfficiencyTask, "id">): EfficiencyTask {
  return {
    kind: "item",
    key: `K-${over.id}`,
    title: over.id,
    parent: null,
    status: "IN_PROGRESS",
    progress: 50,
    scheduled: true,
    assigned: true,
    deadline: null,
    doneInMonth: false,
    doneBeforeMonth: false,
    startPercent: 20,
    endPercent: 50,
    estimateMinutes: null,
    scheduledTotalMinutes: 0,
    ...over,
  };
}

function input(tasks: EfficiencyTask[], over: Partial<EfficiencyInput> = {}): EfficiencyInput {
  return {
    tasks,
    today: TODAY,
    minutes: { task: 40 * 60, event: 8 * 60, busy: 60 },
    elapsedCapacityMinutes: 18 * 450,
    elapsedBusyMinutes: 12 * 450,
    totalCapacityMinutes: 22 * 450,
    daily: NO_DAILY,
    ...over,
  };
}

const NO_DAILY: DailyLoadReport = { fromDay: "2026-10-01", judgedDays: 0, avgMinutes: null, avgTarget: null, lowDays: 0, okDays: 0, highDays: 0, overtimeMinutes: 0, overtimeDays: 0, standout: [] };
const FULL = { minMinutes: 300, maxMinutes: 360 };
const daily = (over: Partial<DailyLoadReport>): DailyLoadReport => ({ ...NO_DAILY, avgTarget: over.avgMinutes != null ? FULL : null, ...over });

test("chỉ số: hoàn thành, tiến độ tăng, ước tính, tỉ lệ việc, quá hạn", () => {
  const tasks = [
    t({ id: "a", status: "DONE", progress: 100, doneInMonth: true, startPercent: 0, endPercent: 100, estimateMinutes: 600, scheduledTotalMinutes: 900 }),
    t({ id: "b", estimateMinutes: 600, scheduledTotalMinutes: 600 }),
    t({ id: "c", startPercent: null }),
    // Việc đã xong từ trước tháng: không tính.
    t({ id: "old", status: "DONE", doneBeforeMonth: true }),
    // Subtask của "a" — việc cha đã trong danh sách → không tính là đơn vị riêng.
    t({ id: "s", kind: "subtask", parent: { id: "a", key: "K-a", title: "a" }, doneInMonth: true, status: "DONE" }),
    // Quá hạn: giao cho người này, hạn trong tháng trước hôm nay, chưa xong. Không xếp lịch.
    t({ id: "late", scheduled: false, deadline: "2026-10-20", progress: 30 }),
    t({ id: "due-later", scheduled: false, deadline: "2026-10-30" }),
    t({ id: "due-done", scheduled: false, deadline: "2026-10-10", status: "DONE" }),
  ];
  const r = buildEfficiency(input(tasks), MONTH);
  assert.deepEqual(r.completion, { scheduled: 3, done: 1, rate: 1 / 3 });
  // a: +100, b: +30, c: không có số đầu tháng.
  assert.deepEqual(r.progress, { units: 3, measured: 2, avgGain: 65 });
  assert.equal(r.estimate.withEstimate, 2);
  assert.equal(r.estimate.over, 1);
  assert.equal(r.estimate.rows[0].id, "a");
  assert.equal(r.estimate.rows[0].ratio, 1.5);
  assert.equal(r.estimate.noEstimate, 2);
  assert.equal(r.share.rate, 40 / 48);
  assert.equal(r.overdue.count, 1);
  assert.equal(r.overdue.rows[0].id, "late");
  assert.equal(r.overdue.dueInMonth, 3);
  assert.equal(r.overdue.doneOfDue, 1);
  assert.ok(Math.abs(r.elapsed - 18 / 22) < 1e-9);
});

test("kết luận: chưa đủ dữ liệu khi ít giờ gắn việc", () => {
  const r = buildEfficiency(input([t({ id: "a" })], { minutes: { task: 120, event: 600, busy: 0 } }), MONTH);
  assert.equal(r.verdict.level, "insufficient");
  assert.equal(r.verdict.label, "Chưa đủ dữ liệu");
  assert.match(r.verdict.reasons[0].text, /2h/);
});

test("kết luận: đang hiệu quả khi không có cảnh báo và có tín hiệu tốt", () => {
  const tasks = ["a", "b", "c"].map((id) => t({ id, status: "DONE", doneInMonth: true, startPercent: 10, endPercent: 100 }));
  const r = buildEfficiency(input(tasks), MONTH);
  assert.equal(r.verdict.level, "good");
  assert.ok(r.verdict.reasons.some((x) => x.tone === "good" && /3\/3/.test(x.text)));
});

test("kết luận: cần chú ý khi ≥ 2 cảnh báo (quá hạn + họp nhiều)", () => {
  const tasks = [t({ id: "a" }), t({ id: "late", scheduled: false, deadline: "2026-10-05" })];
  const r = buildEfficiency(input(tasks, { minutes: { task: 5 * 60, event: 20 * 60, busy: 0 } }), MONTH);
  assert.equal(r.verdict.level, "attention");
  assert.equal(r.verdict.reasons.filter((x) => x.tone === "warn").length, 2);
});

test("kết luận: đầu tháng không phạt tỉ lệ hoàn thành / tiến độ thấp", () => {
  const tasks = ["a", "b", "c"].map((id) => t({ id, startPercent: 0, endPercent: 0, progress: 0 }));
  const early = buildEfficiency(input(tasks, { elapsedCapacityMinutes: 450, elapsedBusyMinutes: 400 }), MONTH);
  assert.equal(early.verdict.reasons.filter((x) => x.tone === "warn").length, 0);
  // Không cảnh báo nhưng chưa có kết quả tốt (chỉ tỉ lệ giờ cho việc) → Cần theo dõi, không kết luận "hiệu quả".
  assert.equal(early.verdict.level, "watch");
  const late = buildEfficiency(input(tasks), MONTH);
  assert.equal(late.verdict.level, "attention");
});

test("kết luận: lịch phủ ít giờ làm → ghi chú (info), không tính là cảnh báo", () => {
  const tasks = ["a", "b", "c"].map((id) => t({ id, status: "DONE", doneInMonth: true }));
  const r = buildEfficiency(input(tasks, { elapsedBusyMinutes: 450 }), MONTH);
  assert.ok(r.verdict.reasons.some((x) => x.tone === "info" && /phủ/.test(x.text)));
  assert.equal(r.verdict.level, "good");
});

test("kết luận: tháng chưa bắt đầu → chưa đủ dữ liệu (không kết luận từ lịch tương lai)", () => {
  const tasks = ["a", "b", "c"].map((id) => t({ id }));
  const r = buildEfficiency(input(tasks, { elapsedCapacityMinutes: 0, elapsedBusyMinutes: 0 }), MONTH);
  assert.equal(r.verdict.level, "insufficient");
  assert.match(r.verdict.reasons[0].text, /Chưa có ngày làm việc nào đã qua/);
});

test("kết luận: chỉ có tỉ lệ giờ cho việc tốt (chưa đủ việc đo kết quả) → Cần theo dõi", () => {
  const r = buildEfficiency(input([t({ id: "a" }), t({ id: "b" })]), MONTH);
  assert.equal(r.verdict.level, "watch");
  assert.ok(r.verdict.reasons.some((x) => x.tone === "info" && /Chưa thấy kết quả/.test(x.text)));
});

test("giờ làm mỗi ngày: 5–6h ổn · < 5h cảnh báo · > 6h / ngoài giờ ghi nhận tốt (tính là kết quả)", () => {
  const tasks = [t({ id: "a" }), t({ id: "b" })];
  const ok = buildEfficiency(input(tasks, { daily: daily({ judgedDays: 10, avgMinutes: 330, okDays: 10 }) }), MONTH);
  assert.ok(ok.verdict.reasons.some((x) => x.tone === "good" && /5,?5h|5.5h/.test(x.text) && /đúng mục tiêu 5h–6h/.test(x.text)));
  assert.equal(ok.verdict.level, "watch"); // đúng mức chưa phải "kết quả"

  const low = buildEfficiency(input(tasks, { daily: daily({ judgedDays: 10, avgMinutes: 180, lowDays: 10 }) }), MONTH);
  assert.ok(low.verdict.reasons.some((x) => x.tone === "warn" && /dưới mục tiêu/.test(x.text)));

  const high = buildEfficiency(input(tasks, { daily: daily({ judgedDays: 10, avgMinutes: 420, highDays: 8, overtimeMinutes: 300, overtimeDays: 3 }) }), MONTH);
  assert.ok(high.verdict.reasons.some((x) => x.tone === "good" && /làm nhiều/.test(x.text)));
  assert.ok(high.verdict.reasons.some((x) => x.tone === "good" && /ngoài giờ 5h \(3 ngày\)/.test(x.text)));
  // TB > 6h đã nói "làm nhiều" → không lặp dòng "N ngày trên 6h".
  assert.equal(high.verdict.reasons.filter((x) => /làm nhiều hơn mục tiêu/.test(x.text)).length, 0);
  assert.equal(high.verdict.level, "good");

  // Chưa đủ ngày làm việc đã qua → không kết luận TB; ngày nổi bật vẫn ghi nhận.
  const early = buildEfficiency(input(tasks, { daily: daily({ judgedDays: 2, avgMinutes: 100, highDays: 1 }) }), MONTH);
  assert.equal(early.verdict.reasons.filter((x) => /TB .*\/ngày/.test(x.text)).length, 0);
  assert.ok(early.verdict.reasons.some((x) => /1 ngày làm nhiều hơn mục tiêu/.test(x.text)));
  // Chưa đủ ngày nhưng TB đang > 6h → vẫn ghi nhận ngày làm nhiều (không bị ẩn theo dòng TB không hiện).
  const fewHigh = buildEfficiency(input(tasks, { daily: daily({ judgedDays: 2, avgMinutes: 465, highDays: 1 }) }), MONTH);
  assert.ok(fewHigh.verdict.reasons.some((x) => /1 ngày làm nhiều hơn mục tiêu/.test(x.text)));
});
