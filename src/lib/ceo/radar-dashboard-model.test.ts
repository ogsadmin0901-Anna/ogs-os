// node:test — chạy: npx tsx --test src/lib/ceo/radar-dashboard-model.test.ts
// Tab 2 «CEO Radar» (OGS-339): số tab 2 = số tab 1 cùng kỳ (AC1), đổi kỳ thì số đổi (AC3), «Chưa có dữ liệu» / «—» / lỗi từng khối,
// «Việc cần CEO xử lý», nhớ lựa chọn tắt hiệu ứng (AC4), không có ô nhập (AC2), nối dây quyền (AC5). Toàn bộ số là SỐ GIẢ.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_SCENARIO_INPUTS,
  buildMonthly,
  buildRadarView,
  periodRange,
  settingsFromRow,
  type RadarCashItem,
  type RadarPeriod,
  type RadarScenarioInputs,
} from "./radar-model";
import {
  PLAN_DEFAULT_SCENARIO,
  buildClientCashflow,
  buildPlanPnl,
  planActualsOf,
  planScenarioResult,
  planScenariosOf,
  revenueGrossOf,
  revenueOfDays,
  tiersOf,
  type PlanExpenseFact,
  type PlanView,
} from "./radar-plan-model";
import { RADAR_DEFAULT_THRESHOLD_PCT, buildRadarDashboard, thresholdPctOf } from "./radar-dashboard-model";
import { RADAR_TODO_LIMIT, buildRadarTodo, type RadarTodoAlertInput } from "./radar-todo-model";
import { RADAR_FX_OFF, RADAR_FX_ON, radarFxKey, radarFxOn } from "../../components/ceo/radar/radar-fx-model";
import type { CeoGroup } from "../finance/finance-catalog";

const P = (mode: RadarPeriod["mode"], extra: Partial<RadarPeriod> = {}): RadarPeriod => ({
  mode,
  year: 2026,
  quarter: 2,
  month: 5,
  asOf: "2026-12-28",
  ...extra,
});

const TODAY = "2026-12-28";

// Kịch bản Base ĐÃ LƯU (khác số mặc định) + Growth đã lưu.
const BASE_SAVED: RadarScenarioInputs = {
  ...DEFAULT_SCENARIO_INPUTS,
  tiers: {
    A: { clients: 4, revenuePerClientMonth: 120_000_000 },
    B: { clients: 6, revenuePerClientMonth: 70_000_000 },
    C: { clients: 9, revenuePerClientMonth: 25_000_000 },
  },
};
const GROWTH_SAVED: RadarScenarioInputs = { ...BASE_SAVED, monthsWithRevenue: 10, directExpensePct: 20 };

const cash = (o: Partial<RadarCashItem> & Pick<RadarCashItem, "amount" | "date">): RadarCashItem => ({
  customerId: "c1",
  customerName: "Khách 1",
  kind: "SERVICE",
  status: "RECEIVED",
  dueDate: null,
  ...o,
});

const ITEMS: RadarCashItem[] = [
  cash({ customerId: "c1", amount: 150_000_000, date: "2026-04-10" }),
  cash({ customerId: "c1", amount: 150_000_000, date: "2026-05-10" }),
  cash({ customerId: "c2", customerName: "Khách 2", amount: 60_000_000, date: "2026-05-15" }),
  cash({ customerId: "c3", customerName: "Khách 3", amount: 20_000_000, date: "2026-06-01", status: "EXPECTED", dueDate: "2026-06-01" }),
  cash({ customerId: "c3", customerName: "Khách 3", amount: 9_000_000, date: TODAY, status: "EXPECTED", dueDate: null }),
  cash({ customerId: "c4", customerName: "Khách 4", amount: 50_000_000, date: "2026-05-20", kind: "DEPOSIT" }),
  cash({ customerId: null, customerName: null, amount: 1_000_000, date: "2026-11-02" }),
];

// Hoá đơn Dịch vụ (ngày hoá đơn, VAT%) — máy chủ groupBy (vatRate, issueDate).
const REVENUE_ROWS = [
  { date: "2026-01-15", amountExVat: 100_000_005, vatRate: 10 },
  { date: "2026-04-03", amountExVat: 200_000_003, vatRate: 8 },
  { date: "2026-05-20", amountExVat: 300_000_007, vatRate: 10 },
  { date: "2026-05-21", amountExVat: 50_000_000, vatRate: 0 },
  { date: "2026-11-30", amountExVat: 10_000_001, vatRate: 10 },
];

const exp = (amountExVat: number, o: Partial<PlanExpenseFact> = {}): PlanExpenseFact => ({
  amountExVat,
  vatRate: 10,
  categoryId: "fincat_ga",
  hasContract: false,
  ceoGroup: null,
  subCategoryCategoryId: null,
  ...o,
});
const payroll = (amountExVat: number, ceoGroup: PlanExpenseFact["ceoGroup"]) =>
  exp(amountExVat, { vatRate: 0, categoryId: "fincat_payroll", ceoGroup, subCategoryCategoryId: "fincat_payroll" });
const EXPENSES = [payroll(90_000_000, "SALARY"), payroll(20_000_000, "INSURANCE"), exp(40_000_000, { categoryId: "fincat_cogs" }), exp(10_000_000)];

/** Dựng PlanView ĐÚNG như loadPlanView (radar-server.ts) từ dữ liệu giả của kỳ. */
function planViewFor(
  period: RadarPeriod,
  o: { assigned?: CeoGroup[]; revenueRows?: typeof REVENUE_ROWS; actualsError?: boolean; cashError?: boolean; settings?: Record<string, unknown> } = {},
): PlanView {
  const range = periodRange(period);
  const settings = {
    ...settingsFromRow(null),
    targets: { "2026": 15_000_000_000 },
    profitMarginTarget: 25,
    headcountBudgetPct: 35,
    version: 3,
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...o.settings,
  };
  const items = o.cashError ? [] : ITEMS;
  const savedRows = [
    { kind: "BASE", version: 2, updatedAt: "2026-12-20T00:00:00.000Z", inputs: BASE_SAVED },
    { kind: "GROWTH", version: 1, updatedAt: "2026-12-21T00:00:00.000Z", inputs: GROWTH_SAVED },
  ];
  const radar = buildRadarView({
    period,
    today: TODAY,
    items,
    settings,
    scenario: { year: period.year, kind: "BASE", version: 2, updatedAt: "2026-12-20T00:00:00.000Z", inputs: BASE_SAVED },
    undatedInvoices: 0,
    lookups: { levels: [], jobTitles: [] },
  });
  const rows = (o.revenueRows ?? REVENUE_ROWS).filter((r) => r.date >= range.from && r.date <= range.to);
  const rev = revenueOfDays(rows);
  const inRange = (d: string) => d >= range.from && d <= range.to;
  const actuals = o.actualsError
    ? null
    : planActualsOf({
        revenue: rev.total,
        revenueByMonth: rev.byMonth,
        // Khoản chi giả đặt giữa tháng 5 — chỉ vào kỳ có tháng 5.
        expenses: inRange("2026-05-15") ? EXPENSES : [],
        assignedGroups: o.assigned ?? ["SALARY", "INSURANCE"],
      });
  const cashflow = o.cashError ? null : buildClientCashflow({ period, invoices: [], expenses: [], cashItems: items, brands: {}, tiers: tiersOf(radar.clients) });
  return {
    radar,
    cashError: !!o.cashError,
    scenarios: planScenariosOf(savedRows, radar.scenario.inputs),
    months: range.months.length,
    actuals,
    cashflow,
    cashMonthly: cashflow ? buildMonthly(items.filter((i) => i.kind === "SERVICE"), period) : null,
  };
}

/** Số tab 1 hiện khi MỞ trang (chưa kéo gì) — đúng như plan-screen.tsx: kịch bản PLAN_DEFAULT_SCENARIO, bản nháp = bản đã lưu. */
function tab1Numbers(view: PlanView, drafts?: Partial<Record<string, RadarScenarioInputs>>) {
  const inputs = drafts?.[PLAN_DEFAULT_SCENARIO] ?? view.scenarios[PLAN_DEFAULT_SCENARIO].inputs;
  const result = planScenarioResult(inputs, view.radar.settings, view.radar.scenario.year);
  const pnl = buildPlanPnl({ result, months: view.months, actuals: view.actuals });
  const row = (k: string) => pnl.find((r) => r.key === k)!;
  const val = (k: string) => (row(k).actual.kind === "value" ? (row(k).actual as { value: number }).value : null);
  return {
    revenueTarget: row("REVENUE").budgetPeriod,
    revenueActual: val("REVENUE"),
    revenueGap: row("REVENUE").diff,
    profit: val("PROFIT"),
    marginPct: row("PROFIT").actualPct,
    salary: val("SALARY"),
    insurance: val("INSURANCE"),
    staffBudget: row("SALARY").budgetPeriod! + row("INSURANCE").budgetPeriod!,
    targetClients: result.targetClients,
    actualClients: view.radar.clients.tiers,
    received: view.cashflow!.total.received,
    expected: view.cashflow!.total.expected,
    totalIn: view.cashflow!.total.totalIn,
  };
}

const PERIODS: RadarPeriod[] = [P("year"), P("quarter"), P("month"), P("ytd"), P("quarter", { quarter: 4 }), P("month", { month: 11 })];

// ---------- AC1: số tab 2 = số tab 1 ----------

test("AC1: cùng kỳ, Revenue Target / Actual / Gap, Client theo Tier, Profit Margin, Staff Cost, Đã thu / Dự thu tab 2 = tab 1", () => {
  for (const period of PERIODS) {
    const view = planViewFor(period);
    const t1 = tab1Numbers(view);
    const d = buildRadarDashboard(view);
    const k = d.kpis;
    const label = `${period.mode}-${period.quarter}-${period.month}`;
    assert.equal(d.scenario.kind, "BASE", label);
    assert.equal(d.scenario.version, 2, label);
    assert.equal(k.revenue.target, t1.revenueTarget, label);
    assert.deepEqual(k.revenue.actual, { kind: "value", value: t1.revenueActual }, label);
    assert.equal(k.revenue.gap, t1.revenueGap, label);
    assert.equal(k.revenue.pct, t1.revenueTarget ? (t1.revenueActual! / t1.revenueTarget) * 100 : null, label);
    assert.deepEqual(k.clients.target, t1.targetClients, label);
    assert.deepEqual(k.clients.actual, t1.actualClients, label);
    assert.deepEqual(k.margin.profit, { kind: "value", value: t1.profit }, label);
    assert.equal(k.margin.pct, t1.marginPct, label);
    assert.deepEqual(k.staff.cost, { kind: "value", value: t1.salary! + t1.insurance! }, label);
    assert.equal(k.staff.budget, t1.staffBudget, label);
    assert.deepEqual(k.cash, { received: t1.received, expected: t1.expected, total: t1.totalIn }, label);
  }
});

test("AC1: Target theo kịch bản tab 1 áp dụng khi mở trang, bản ĐÃ LƯU — kéo thử ở tab 1 (chưa lưu) thì tab 2 không đổi", () => {
  const view = planViewFor(P("year"));
  const before = buildRadarDashboard(view);
  const dragged = { ...BASE_SAVED, tiers: { ...BASE_SAVED.tiers, A: { clients: 20, revenuePerClientMonth: 500_000_000 } } };
  const t1Dragged = tab1Numbers(view, { BASE: dragged });
  assert.notEqual(t1Dragged.revenueTarget, before.kpis.revenue.target);
  // Tab 2 chỉ đọc PlanView (bản đã lưu) → không đổi.
  assert.deepEqual(buildRadarDashboard(view), before);
  // Target năm 2026 = Revenue năm của Base đã lưu (không phải Growth, không phải số mặc định).
  assert.equal(before.kpis.revenue.target, planScenarioResult(BASE_SAVED, view.radar.settings, 2026).revenueYear);
  assert.equal(PLAN_DEFAULT_SCENARIO, "BASE");
});

test("Mục 12: Target kỳ = Target năm × số tháng của kỳ ÷ 12 (giống Budget kỳ khối D)", () => {
  const year = buildRadarDashboard(planViewFor(P("year"))).kpis.revenue.target!;
  assert.ok(Math.abs(buildRadarDashboard(planViewFor(P("quarter"))).kpis.revenue.target! - year / 4) < 1e-6);
  assert.ok(Math.abs(buildRadarDashboard(planViewFor(P("month"))).kpis.revenue.target! - year / 12) < 1e-6);
  // YTD của năm chưa tới → kỳ không có tháng → "—".
  assert.equal(buildRadarDashboard(planViewFor(P("ytd", { year: 2027, asOf: "2026-12-28" }))).kpis.revenue.target, null);
});

// ---------- AC3: đổi kỳ ----------

test("AC3: đổi kỳ thì mọi thẻ và biểu đồ đổi theo", () => {
  const q2 = buildRadarDashboard(planViewFor(P("quarter")));
  const may = buildRadarDashboard(planViewFor(P("month")));
  assert.notEqual(q2.kpis.revenue.target, may.kpis.revenue.target);
  assert.notDeepEqual(q2.kpis.revenue.actual, may.kpis.revenue.actual);
  assert.notDeepEqual(q2.kpis.cash, may.kpis.cash);
  assert.deepEqual(
    q2.charts.revenueMonthly!.map((p) => p.month),
    ["2026-04", "2026-05", "2026-06"],
  );
  assert.deepEqual(
    may.charts.revenueMonthly!.map((p) => p.month),
    ["2026-05"],
  );
  assert.equal(q2.charts.cashMonthly!.points.length, 3);
  assert.equal(may.charts.cashMonthly!.points.length, 1);
});

test("Biểu đồ khớp thẻ: Σ Revenue tháng = Revenue Actual; Σ Target tháng = Target kỳ; Σ thu theo tháng = Đã thu / Dự thu tiếp", () => {
  for (const period of PERIODS) {
    const d = buildRadarDashboard(planViewFor(period));
    const pts = d.charts.revenueMonthly!;
    const actual = d.kpis.revenue.actual.kind === "value" ? d.kpis.revenue.actual.value : NaN;
    assert.equal(
      pts.reduce((s, p) => s + p.actual!, 0),
      actual,
      period.mode,
    );
    if (pts.length) assert.ok(Math.abs(pts.reduce((s, p) => s + p.target!, 0) - d.kpis.revenue.target!) < 1e-3, period.mode);
    const cm = d.charts.cashMonthly!;
    assert.equal(
      cm.points.reduce((s, p) => s + p.received, 0),
      d.kpis.cash!.received,
      period.mode,
    );
    assert.equal(cm.points.reduce((s, p) => s + p.expected, 0) + cm.noDueExpected, d.kpis.cash!.expected, period.mode);
  }
  // Client Mix theo Tier = đúng thẻ Client.
  const d = buildRadarDashboard(planViewFor(P("quarter")));
  assert.deepEqual(
    d.charts.tierMix.map((p) => [p.tier, p.target, p.actual]),
    (["A", "B", "C"] as const).map((t) => [t, d.kpis.clients.target[t], d.kpis.clients.actual![t]]),
  );
});

test("Doanh thu theo tháng: tổng giữ ĐÚNG cách tính khối D cũ (gộp theo VAT%), lệch làm tròn dồn vào tháng cuối", () => {
  const rows = [
    { date: "2026-01-02", amountExVat: 5, vatRate: 10 },
    { date: "2026-02-03", amountExVat: 5, vatRate: 10 },
  ];
  const r = revenueOfDays(rows);
  assert.equal(r.total, revenueGrossOf([{ amountExVat: 10, vatRate: 10 }])); // 11
  assert.equal(r.total, 11);
  assert.deepEqual(r.byMonth, { "2026-01": 6, "2026-02": 5 });
  const big = revenueOfDays(REVENUE_ROWS);
  assert.equal(big.total, revenueGrossOf([
    { amountExVat: 100_000_005 + 300_000_007 + 10_000_001, vatRate: 10 },
    { amountExVat: 200_000_003, vatRate: 8 },
    { amountExVat: 50_000_000, vatRate: 0 },
  ]));
  assert.equal(Object.values(big.byMonth).reduce((s, v) => s + v, 0), big.total);
  assert.deepEqual(revenueOfDays([]), { total: 0, byMonth: {} });
});

// ---------- Mục 7 / 9: thiếu nguồn, Revenue = 0, lỗi từng khối ----------

test("Mục 7: chưa gán Nhóm CEO → Staff Cost «Chưa có dữ liệu» (không phải 0); Profit Margin vẫn tính + ghi nhóm thiếu", () => {
  const d = buildRadarDashboard(planViewFor(P("month"), { assigned: ["SALARY"] }));
  assert.deepEqual(d.kpis.staff.cost, { kind: "missing" });
  assert.equal(d.kpis.staff.pct, null);
  assert.equal(d.kpis.staff.ok, null);
  assert.deepEqual(d.kpis.staff.missingGroups, ["INSURANCE"]);
  assert.equal(d.kpis.margin.profit.kind, "value");
  assert.deepEqual(d.kpis.margin.missingGroups, ["INSURANCE"]);
});

test("Mục 9: Revenue = 0 → không tính % (Margin, Staff/Revenue, % đạt) mà «—»; kỳ chưa có Actual → 0 như tab 1", () => {
  const d = buildRadarDashboard(planViewFor(P("month", { month: 3 }), { revenueRows: [] }));
  assert.deepEqual(d.kpis.revenue.actual, { kind: "value", value: 0 });
  assert.equal(d.kpis.revenue.pct, 0);
  assert.equal(d.kpis.margin.pct, null);
  assert.equal(d.kpis.margin.ok, null);
  assert.deepEqual(d.kpis.staff.cost, { kind: "value", value: 0 });
  assert.equal(d.kpis.staff.pct, null);
  // Target = 0 → % đạt "—".
  const zero = { ...BASE_SAVED, tiers: { A: { clients: 0, revenuePerClientMonth: 0 }, B: { clients: 0, revenuePerClientMonth: 0 }, C: { clients: 0, revenuePerClientMonth: 0 } } };
  const view = planViewFor(P("month"));
  view.scenarios.BASE = { ...view.scenarios.BASE, inputs: zero };
  assert.equal(buildRadarDashboard(view).kpis.revenue.pct, null);
});

test("Lỗi ở 1 khối không làm sập cả tab: Finance P&L lỗi → thẻ Revenue / Margin / Staff báo lỗi; khoản thu lỗi → Client / Đã thu báo lỗi", () => {
  const a = buildRadarDashboard(planViewFor(P("quarter"), { actualsError: true }));
  assert.equal(a.kpis.revenue.actual.kind, "error");
  assert.ok(a.kpis.revenue.target !== null); // Target vẫn hiện
  assert.equal(a.kpis.margin.profit.kind, "error");
  assert.equal(a.kpis.staff.cost.kind, "error");
  assert.equal(a.charts.revenueMonthly, null);
  assert.ok(a.kpis.cash !== null);
  assert.ok(a.kpis.clients.actual !== null);
  const c = buildRadarDashboard(planViewFor(P("quarter"), { cashError: true }));
  assert.equal(c.kpis.clients.actual, null);
  assert.equal(c.kpis.clients.actualTotal, null);
  assert.equal(c.kpis.cash, null);
  assert.equal(c.charts.cashMonthly, null);
  assert.ok(c.charts.tierMix.every((p) => p.actual === null));
  assert.equal(c.kpis.revenue.actual.kind, "value");
});

test("Mục 12: ngưỡng Profit Margin / Staff Cost lấy từ Cài đặt Radar; ô trống → 30%; so đạt / vượt", () => {
  assert.equal(RADAR_DEFAULT_THRESHOLD_PCT, 30);
  assert.equal(thresholdPctOf(null), 30);
  assert.equal(thresholdPctOf(Number.NaN), 30);
  assert.equal(thresholdPctOf(18), 18);
  const d = buildRadarDashboard(planViewFor(P("month")));
  assert.equal(d.kpis.margin.threshold, 25);
  assert.equal(d.kpis.staff.threshold, 35);
  assert.equal(d.kpis.margin.ok, d.kpis.margin.pct! >= 25);
  assert.equal(d.kpis.staff.ok, d.kpis.staff.pct! <= 35);
  const blank = buildRadarDashboard(planViewFor(P("month"), { settings: { profitMarginTarget: Number.NaN, headcountBudgetPct: undefined } }));
  assert.equal(blank.kpis.margin.threshold, 30);
  assert.equal(blank.kpis.staff.threshold, 30);
});

// ---------- Việc cần CEO xử lý ----------

const alert = (o: Partial<RadarTodoAlertInput> & Pick<RadarTodoAlertInput, "key">): RadarTodoAlertInput => ({
  type: "INVOICE_OVERDUE",
  severity: "LOW",
  seen: false,
  title: o.key,
  href: `/finance#${o.key}`,
  ...o,
});

test("Việc cần CEO xử lý: hộp Chờ CEO duyệt + cảnh báo chưa xem (bỏ Chờ duyệt quá hạn — không đếm 2 lần), mức cao trước; trống → «Không có việc»", () => {
  const approvals = {
    count: 7,
    items: Array.from({ length: 7 }, (_, i) => ({ id: `task:${i}`, kind: "task" as const, title: `Việc ${i}`, code: `OGS-${i}`, href: `/t/${i}` })),
  };
  const todo = buildRadarTodo({
    approvals,
    alerts: [
      alert({ key: "a", severity: "LOW" }),
      alert({ key: "b", severity: "HIGH", type: "BUDGET_BURN" }),
      alert({ key: "c", severity: "HIGH", type: "APPROVAL_WAIT" }),
      alert({ key: "d", severity: "MEDIUM", seen: true }),
      alert({ key: "e", severity: "MEDIUM" }),
    ],
  });
  assert.equal(todo.approvals!.count, 7);
  assert.equal(todo.approvals!.items.length, RADAR_TODO_LIMIT);
  assert.equal(todo.approvals!.items[0].href, "/t/0");
  assert.deepEqual(
    todo.alerts!.items.map((a) => a.key),
    ["b", "e", "a"],
  );
  assert.equal(todo.alerts!.count, 3);
  assert.equal(todo.empty, false);
  assert.equal(buildRadarTodo({ approvals: { count: 0, items: [] }, alerts: [alert({ key: "x", seen: true })] }).empty, true);
  // Cảnh báo lỗi → khối cảnh báo báo lỗi, không coi là "không có việc".
  const err = buildRadarTodo({ approvals: { count: 0, items: [] }, alerts: null });
  assert.equal(err.alerts, null);
  assert.equal(err.empty, false);
});

// ---------- AC4: nhớ lựa chọn tắt hiệu ứng ----------

test("AC4: tắt hiệu ứng radar → lưu theo người xem; tải lại đọc lại vẫn tắt; chưa chọn → bật", () => {
  assert.equal(radarFxKey("u1"), "ogs.ceo.radarFx.v1:u1");
  assert.notEqual(radarFxKey("u1"), radarFxKey("u2"));
  assert.equal(radarFxOn(RADAR_FX_OFF), false);
  assert.equal(radarFxOn(RADAR_FX_ON), true);
  assert.equal(radarFxOn(null), true);
  assert.equal(radarFxOn("lạ"), true);
  const header = read("src/components/ceo/radar/radar-header.tsx");
  assert.ok(header.includes("localStorage.setItem(key, next ? RADAR_FX_ON : RADAR_FX_OFF)"));
  assert.ok(header.includes("radarFxOn(readStored(key))"));
  // Máy bật «giảm chuyển động» → vòng quét đứng yên (CSS chung Tab 2). OGS-380: nút Làm mới chuyển sang phần đầu chung, icon xoay cũng tắt.
  assert.match(read("src/components/ceo/radar/ceo-mockup.css"), /@media \(prefers-reduced-motion: reduce\) \{\s*\.ceo-mock \.cp-sweep \{\s*animation: none;/);
  assert.match(read("src/components/ceo/ceo-refresh-button.tsx"), /motion-reduce:animate-none/);
});

// ---------- AC2 / AC5: nối dây ----------

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

test("AC2: tab 2 không có ô nhập; khung Cài đặt Radar nằm cuối tab 1, gập sẵn, vẫn lưu được", () => {
  const files = ["radar-view.tsx", "ceo-radar-tab.tsx", "radar-charts.tsx", "radar-header.tsx"];
  for (const f of files) {
    assert.doesNotMatch(read(`src/components/ceo/radar/${f}`), /<input|<textarea|<select|SliderField|CustomSelect|RadarSettingsPanel|DmyDatePicker/, f);
  }
  const plan = read("src/components/ceo/radar/plan-screen.tsx");
  const settingsAt = plan.indexOf("<RadarSettingsPanel");
  const blockE = plan.indexOf('block(\n            "E"');
  assert.ok(blockE > 0 && settingsAt > blockE, "Cài đặt Radar sau khối E");
  // Gập sẵn: không truyền open (RadarCollapsible mặc định đóng).
  const settings = read("src/components/ceo/radar/radar-settings.tsx");
  assert.match(settings, /<RadarCollapsible title=\{t\("title"\)\} aside=/);
  assert.doesNotMatch(settings.slice(settings.indexOf("<RadarCollapsible")).split("\n")[0], /\bopen=/);
  assert.ok(settings.includes('fetch("/api/v1/ceo/radar/settings"'));
  // Tab 1 dùng ĐÚNG hàm tính + kịch bản mặc định mà tab 2 dùng.
  assert.ok(plan.includes("planScenarioResult(drafts[k], radar.settings, year)"));
  assert.ok(plan.includes("useState<RadarScenarioKind>(PLAN_DEFAULT_SCENARIO)"));
  assert.doesNotMatch(plan, /computeScenario\(/);
});

test("AC5: API tab 2 kiểm quyền CEO Radar ở dòng đầu, chỉ GET; tab 2 kiểm quyền trước khi nạp; loader gọi cổng quyền + loadPlanView", () => {
  const route = read("src/app/api/v1/ceo/radar/route.ts");
  const body = route.slice(route.indexOf("export const GET = "));
  assert.match(body.slice(body.indexOf("=>") + 2).trim().split("\n")[1].trim(), /^await assertCeoRadar\(session\);$/);
  assert.ok(route.includes("loadRadarDashboard("));
  assert.doesNotMatch(route, /export const (POST|PUT|PATCH|DELETE)/);
  const tab = read("src/components/ceo/radar/ceo-radar-tab.tsx");
  const gate = tab.indexOf("await canUseCeoRadar(session)");
  assert.ok(gate > 0 && tab.indexOf("loadRadarDashboard(") > gate);
  assert.match(tab, /<NoAccessScreen \/>/);
  const server = read("src/lib/ceo/radar-server.ts");
  const fn = server.slice(server.indexOf("export async function loadRadarDashboard"));
  assert.match(fn.split("\n")[1].trim(), /^await assertCeoRadar\(session\);$/);
  assert.match(fn.split("\n")[2].trim(), /^return buildRadarDashboard\(await loadPlanView\(session, period\)\);$/);
});
