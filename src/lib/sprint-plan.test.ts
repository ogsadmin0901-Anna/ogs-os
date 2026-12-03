// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/sprint-plan.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SprintLike } from "./sprint-naming";
import {
  checkPlannedSprint,
  defaultPlanSettings,
  formatSprintName,
  generateSprintPlan,
  normalizeCadence,
  periodRange,
  type PlanPeriod,
  type SprintCadence,
} from "./sprint-plan";

const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const sprint = (name: string, start: string | null, end: string | null): SprintLike => ({
  name,
  startDate: start ? day(start) : null,
  endDate: end ? day(end) : null,
  createdAt: day("2026-11-20"),
});
const month = (year: number, m: number): PlanPeriod => ({ kind: "month", year, month: m, quarter: Math.ceil(m / 3) });
const quarter = (year: number, q: number): PlanPeriod => ({ kind: "quarter", year, month: (q - 1) * 3 + 1, quarter: q });
const MON_SAT: SprintCadence = { weekday: 1, lengthDays: 6, everyWeeks: 1 };
const rows = (plan: ReturnType<typeof generateSprintPlan>) => plan.map((r) => `${r.name} ${r.startDate}→${r.endDate}`);

const OWNER_SPRINTS = [
  sprint("T.12-01", "2026-11-30", "2026-12-05"),
  sprint("T.12-2", "2026-12-07", "2026-12-12"),
  sprint("T.12-3", "2026-12-14", "2026-12-19"),
  sprint("T.12-4", "2026-12-21", "2026-12-26"),
];

test("periodRange: tháng / quý (gồm tháng 2 năm nhuận)", () => {
  assert.deepEqual(periodRange(month(2026, 12)), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(periodRange(month(2028, 2)), { from: "2028-02-01", to: "2028-02-29" });
  assert.deepEqual(periodRange(quarter(2027, 1)), { from: "2027-01-01", to: "2027-03-31" });
  assert.deepEqual(periodRange(quarter(2026, 4)), { from: "2026-10-01", to: "2026-12-31" });
});

test("formatSprintName: {tháng} {số} {năm} {quý}, chấp nhận viết không dấu / hoa, token lạ giữ nguyên", () => {
  const values = { year: 2027, month: 1, seq: 3 };
  assert.equal(formatSprintName("T.{tháng}-{số}", values), "T.1-3");
  assert.equal(formatSprintName("{năm} Q{quý} · T{Tháng} #{so}", values), "2027 Q1 · T1 #3");
  assert.equal(formatSprintName("T.{thang}-{so} {abc}", values), "T.1-3 {abc}");
  // Chuỗi gõ kiểu tổ hợp (NFD) vẫn nhận ra token.
  assert.equal(formatSprintName("T.{tháng}-{số}".normalize("NFD"), values), "T.1-3");
  assert.equal(formatSprintName("Sprint {quý}", { year: 2026, month: 12, seq: 1 }), "Sprint 4");
});

test("tháng 12/2026, T2 → T7 hằng tuần: sprint 30/11–5/12 thuộc tháng 12 (ngày giữa), đánh số từ 1", () => {
  assert.deepEqual(rows(generateSprintPlan(month(2026, 12), MON_SAT, "T.{tháng}-{số}")), [
    "T.12-1 2026-11-30→2026-12-05",
    "T.12-2 2026-12-07→2026-12-12",
    "T.12-3 2026-12-14→2026-12-19",
    "T.12-4 2026-12-21→2026-12-26",
    "T.12-5 2026-12-28→2027-01-02",
  ]);
});

test("tháng 1/2027: tuần 28/12–2/1 đã thuộc tháng 12 → bắt đầu từ T.1-1 = 4/1", () => {
  const plan = generateSprintPlan(month(2027, 1), MON_SAT, "T.{tháng}-{số}");
  assert.deepEqual(rows(plan), [
    "T.1-1 2027-01-04→2027-01-09",
    "T.1-2 2027-01-11→2027-01-16",
    "T.1-3 2027-01-18→2027-01-23",
    "T.1-4 2027-01-25→2027-01-30",
  ]);
  assert.deepEqual(plan.map((r) => [r.year, r.month, r.seq]), [[2027, 1, 1], [2027, 1, 2], [2027, 1, 3], [2027, 1, 4]]);
});

test("quý 1/2027: số thứ tự đánh lại mỗi tháng, không trùng / sót tuần", () => {
  const plan = generateSprintPlan(quarter(2027, 1), MON_SAT, "T.{tháng}-{số}");
  assert.deepEqual(plan.map((r) => r.name), [
    "T.1-1", "T.1-2", "T.1-3", "T.1-4",
    "T.2-1", "T.2-2", "T.2-3", "T.2-4",
    "T.3-1", "T.3-2", "T.3-3", "T.3-4", "T.3-5",
  ]);
  assert.equal(plan[0].startDate, "2027-01-04");
  assert.equal(plan[plan.length - 1].startDate, "2027-03-29");
  for (let i = 1; i < plan.length; i++) assert.equal(plan[i].startDate > plan[i - 1].endDate, true);
});

test("sprint bắt đầu Chủ nhật, 7 ngày (CN → T7)", () => {
  const plan = generateSprintPlan(month(2027, 2), { weekday: 0, lengthDays: 7, everyWeeks: 1 }, "S{số}");
  assert.deepEqual(rows(plan), [
    "S1 2027-01-31→2027-02-06",
    "S2 2027-02-07→2027-02-13",
    "S3 2027-02-14→2027-02-20",
    "S4 2027-02-21→2027-02-27",
  ]);
});

test("2 tuần / sprint: canh nhịp theo sprint mốc (anchor)", () => {
  const twoWeeks = (anchor: string): SprintCadence => ({ weekday: 1, lengthDays: 12, everyWeeks: 2, anchor });
  assert.deepEqual(rows(generateSprintPlan(month(2027, 1), twoWeeks("2026-12-14"), "S{tháng}.{số}")), [
    "S1.1 2026-12-28→2027-01-08",
    "S1.2 2027-01-11→2027-01-22",
    "S1.3 2027-01-25→2027-02-05",
  ]);
  assert.deepEqual(rows(generateSprintPlan(month(2027, 1), twoWeeks("2026-12-21"), "S{tháng}.{số}")), [
    "S1.1 2027-01-04→2027-01-15",
    "S1.2 2027-01-18→2027-01-29",
  ]);
  // Anchor lệch thứ (người dùng đổi thứ bắt đầu) → bỏ anchor.
  assert.equal(generateSprintPlan(month(2027, 1), { ...twoWeeks("2026-12-15"), weekday: 1 }, "S")[0].startDate, "2026-12-28");
});

test("normalizeCadence kẹp giá trị lạ; kỳ không hợp lệ → kế hoạch rỗng", () => {
  assert.deepEqual(normalizeCadence({ weekday: 9, lengthDays: 30, everyWeeks: 1 }), { weekday: 6, lengthDays: 7, everyWeeks: 1, anchor: null });
  assert.deepEqual(normalizeCadence({ weekday: Number.NaN, lengthDays: 0, everyWeeks: 9 }), { weekday: 0, lengthDays: 1, everyWeeks: 4, anchor: null });
  assert.deepEqual(generateSprintPlan(month(1999, 12), MON_SAT, "x"), []);
  assert.deepEqual(generateSprintPlan(month(2026, 13), MON_SAT, "x"), []);
  assert.deepEqual(generateSprintPlan(quarter(2026, 5), MON_SAT, "x"), []);
});

test("checkPlannedSprint: trùng ngày sprint đã có / nằm trước sprint cuối", () => {
  const plan = generateSprintPlan(month(2026, 12), MON_SAT, "T.{tháng}-{số}");
  const checks = plan.map((r) => checkPlannedSprint(r, OWNER_SPRINTS));
  assert.deepEqual(checks.map((c) => c.overlapWith), ["T.12-01", "T.12-2", "T.12-3", "T.12-4", null]);
  assert.deepEqual(checks.map((c) => c.beforeLatest), [true, true, true, true, false]);

  // Lỗ hổng trước sprint cuối: không trùng nhưng vẫn "trước sprint cuối".
  const gap = checkPlannedSprint({ startDate: "2026-12-14", endDate: "2026-12-19" }, [OWNER_SPRINTS[0], OWNER_SPRINTS[3]]);
  assert.deepEqual(gap, { overlapWith: null, beforeLatest: true });
  // Sprint chỉ có ngày bắt đầu = 1 ngày; sprint không ngày bị bỏ qua.
  const partial = [sprint("Chỉ bắt đầu", "2027-01-06", null), sprint("Không ngày", null, null)];
  assert.deepEqual(checkPlannedSprint({ startDate: "2027-01-04", endDate: "2027-01-09" }, partial), { overlapWith: "Chỉ bắt đầu", beforeLatest: true });
  assert.deepEqual(checkPlannedSprint({ startDate: "2027-01-11", endDate: "2027-01-16" }, partial), { overlapWith: null, beforeLatest: false });
  assert.deepEqual(checkPlannedSprint({ startDate: "2027-01-11", endDate: "2027-01-16" }, []), { overlapWith: null, beforeLatest: false });
});

test("defaultPlanSettings theo sprint cuối: tháng còn chỗ → vẫn tháng đó; đủ tháng → tháng sau", () => {
  const today = "2026-10-23";
  const dec = defaultPlanSettings(OWNER_SPRINTS, today);
  assert.deepEqual(dec.period, { kind: "month", year: 2026, month: 12, quarter: 4 });
  assert.deepEqual(dec.cadence, { weekday: 1, lengthDays: 6, everyWeeks: 1, anchor: "2026-12-21" });
  assert.equal(dec.pattern, "T.{tháng}-{số}");

  const withLastWeek = [...OWNER_SPRINTS, sprint("T.12-5", "2026-12-28", "2027-01-02")];
  assert.deepEqual(defaultPlanSettings(withLastWeek, today).period, { kind: "month", year: 2027, month: 1, quarter: 1 });

  const twoWeeks = defaultPlanSettings([sprint("S 1", "2026-12-07", "2026-12-18")], today);
  assert.deepEqual(twoWeeks.cadence, { weekday: 1, lengthDays: 12, everyWeeks: 2, anchor: "2026-12-07" });
});

test("defaultPlanSettings: chưa có sprint / sprint cũ đã qua → tháng hiện tại, T2 → T7 hằng tuần", () => {
  const empty = defaultPlanSettings([], "2026-10-23");
  assert.deepEqual(empty.period, { kind: "month", year: 2026, month: 10, quarter: 4 });
  assert.deepEqual(empty.cadence, { weekday: 1, lengthDays: 6, everyWeeks: 1, anchor: null });

  const stale = defaultPlanSettings([sprint("T.3-2", "2026-03-09", "2026-03-14")], "2026-10-23");
  assert.deepEqual(stale.period, { kind: "month", year: 2026, month: 10, quarter: 4 });
  assert.equal(stale.cadence.anchor, "2026-03-09");

  const undatedOnly = defaultPlanSettings([sprint("Sprint 1", null, null)], "2027-02-10");
  assert.deepEqual(undatedOnly.period, { kind: "month", year: 2027, month: 2, quarter: 1 });
});
