// node:test — chạy: npx tsx --test src/lib/ceo/radar-plan-model.test.ts
// Tab 1 «Mục tiêu kinh doanh» (OGS-338): khối D P&L Summary (Budget từ kịch bản, Actual theo luật P&L Finance + Nhóm CEO), khối E Client
// Cashflow (1 dòng / khách, cọc / thu hộ riêng), Mô phỏng 01–03, nối dây quyền (trang / API / action). Toàn bộ số là SỐ GIẢ.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_RADAR_INSURANCE, DEFAULT_SCENARIO_INPUTS, computeScenario, type RadarCashItem, type RadarPeriod } from "./radar-model";
import {
  PLAN_PNL_KEYS,
  buildClientCashflow,
  buildPlanPnl,
  periodBudget,
  planActualsOf,
  planBudgetYear,
  planScenariosOf,
  revenueGrossOf,
  scenarioDirty,
  type PlanExpenseFact,
} from "./radar-plan-model";
import { PAYROLL_CATEGORY_ID, assignedCeoGroups } from "../finance/finance-catalog";

const P = (mode: RadarPeriod["mode"], extra: Partial<RadarPeriod> = {}): RadarPeriod => ({
  mode,
  year: 2026,
  quarter: 1,
  month: 1,
  asOf: "2026-12-28",
  ...extra,
});

const exp = (amountExVat: number, o: Partial<PlanExpenseFact> = {}): PlanExpenseFact => ({
  amountExVat,
  vatRate: 0,
  categoryId: "fincat_ga",
  hasContract: false,
  ceoGroup: null,
  subCategoryCategoryId: null,
  ...o,
});
const payroll = (amountExVat: number, ceoGroup: PlanExpenseFact["ceoGroup"]) =>
  exp(amountExVat, { categoryId: "fincat_payroll", ceoGroup, subCategoryCategoryId: "fincat_payroll" });

// ---------- Khối D ----------

test("AC3: chưa gán Sub-category nào → Lương / Bảo hiểm 'Chưa có dữ liệu' (null, không phải 0); Lợi nhuận vẫn tính + ghi chú thiếu", () => {
  const a = planActualsOf({ revenue: 1_000, expenses: [payroll(300, null), exp(100, { categoryId: "fincat_cogs" })], assignedGroups: [] });
  assert.equal(a.salary, null);
  assert.equal(a.insurance, null);
  assert.equal(a.other, 300); // Payroll chưa gán nhóm → Chi phí khác
  assert.equal(a.direct, 100);
  assert.equal(a.profit, 600);
  assert.deepEqual(a.missingGroups, ["SALARY", "INSURANCE"]);
  const rows = buildPlanPnl({ result: computeScenario(DEFAULT_SCENARIO_INPUTS, DEFAULT_RADAR_INSURANCE, null), months: 12, actuals: a });
  const ins = rows.find((r) => r.key === "INSURANCE")!;
  assert.deepEqual(ins.actual, { kind: "missing" });
  assert.equal(ins.diff, null);
  assert.equal(ins.actualPct, null);
  const profit = rows.find((r) => r.key === "PROFIT")!;
  assert.deepEqual(profit.actual, { kind: "value", value: 600 });
  assert.deepEqual(profit.missingGroups, ["SALARY", "INSURANCE"]);
});

test("AC4: FIN gán Sub-category X = Lương → Actual Lương = tổng chi của X; nhóm trên Sub-category ngoài Payroll bị bỏ qua", () => {
  const a = planActualsOf({
    revenue: 2_000,
    expenses: [
      payroll(500, "SALARY"),
      payroll(200, "SALARY"),
      payroll(80, null),
      // Sub-category không thuộc Payroll mà có nhóm (dữ liệu lạ) → theo dòng P&L.
      exp(40, { ceoGroup: "SALARY", subCategoryCategoryId: "fincat_ga" }),
    ],
    assignedGroups: ["SALARY"],
  });
  assert.equal(a.salary, 700);
  assert.equal(a.insurance, null);
  assert.equal(a.other, 120);
  assert.equal(a.expenseTotal, 820);
  assert.equal(a.profit, 1_180);
  assert.deepEqual(a.missingGroups, ["INSURANCE"]);
  // Nhóm đã gán nhưng kỳ không có khoản chi → 0 thật (khác "Chưa có dữ liệu").
  assert.equal(planActualsOf({ revenue: 0, expenses: [], assignedGroups: ["SALARY", "INSURANCE"] }).insurance, 0);
});

test("Actual chia dòng theo luật P&L Finance: Chi phí trực tiếp (COGS / khoản chi cũ gắn hợp đồng), còn lại Chi phí khác", () => {
  const a = planActualsOf({
    revenue: 0,
    expenses: [
      exp(10, { categoryId: "fincat_cogs" }),
      exp(20, { categoryId: null, hasContract: true }),
      exp(30, { categoryId: null, hasContract: false }),
      exp(40, { categoryId: "fincat_sales" }),
      payroll(50, "INSURANCE"),
    ],
    assignedGroups: ["INSURANCE"],
  });
  assert.equal(a.direct, 30);
  assert.equal(a.other, 70);
  assert.equal(a.insurance, 50);
  assert.equal(a.profit, -150);
});

test("Budget năm từ kịch bản: các dòng cộng / trừ ra đúng Profit; Budget kỳ = năm × tháng ÷ 12; kỳ không có tháng → '—'", () => {
  const r = computeScenario(DEFAULT_SCENARIO_INPUTS, DEFAULT_RADAR_INSURANCE, 17_000_000_000);
  const b = planBudgetYear(r);
  const costs = b.SALARY! + b.INSURANCE! + b.COMMISSION! + b.DIRECT! + b.OTHER!;
  assert.ok(Math.abs(b.REVENUE! - costs - b.PROFIT!) < 1e-6);
  assert.equal(b.REVENUE, r.revenueYear);
  assert.equal(periodBudget(1_200, 3), 300);
  assert.equal(periodBudget(1_200, 1), 100);
  assert.equal(periodBudget(1_200, 0), null);
  assert.equal(periodBudget(null, 12), null);
});

test("AC1: kéo số khách / lương / commission → Budget D đổi ngay, Actual giữ nguyên", () => {
  const actuals = planActualsOf({ revenue: 5_000, expenses: [payroll(1_000, "SALARY")], assignedGroups: ["SALARY"] });
  const before = buildPlanPnl({ result: computeScenario(DEFAULT_SCENARIO_INPUTS, DEFAULT_RADAR_INSURANCE, null), months: 3, actuals });
  const more = {
    ...DEFAULT_SCENARIO_INPUTS,
    tiers: { ...DEFAULT_SCENARIO_INPUTS.tiers, A: { ...DEFAULT_SCENARIO_INPUTS.tiers.A, clients: 10 } },
    roles: { ...DEFAULT_SCENARIO_INPUTS.roles, seniorExec: { ...DEFAULT_SCENARIO_INPUTS.roles.seniorExec, gross: 30_000_000 } },
    commission: { ...DEFAULT_SCENARIO_INPUTS.commission, pct: 5 },
  };
  const after = buildPlanPnl({ result: computeScenario(more, DEFAULT_RADAR_INSURANCE, null), months: 3, actuals });
  for (const key of ["REVENUE", "SALARY", "COMMISSION"] as const) {
    const b = before.find((r) => r.key === key)!;
    const a = after.find((r) => r.key === key)!;
    assert.notEqual(a.budgetYear, b.budgetYear, key);
    assert.notEqual(a.budgetPeriod, b.budgetPeriod, key);
    assert.deepEqual(a.actual, b.actual, key);
  }
  assert.deepEqual(
    before.map((r) => r.key),
    [...PLAN_PNL_KEYS],
  );
});

test("% Revenue theo cột; Doanh thu = 0 → '—'; Chênh lệch = Actual − Budget kỳ; lỗi đọc Finance → Actual 'error', Budget vẫn có", () => {
  const result = computeScenario(DEFAULT_SCENARIO_INPUTS, DEFAULT_RADAR_INSURANCE, null);
  const zero = buildPlanPnl({ result, months: 12, actuals: planActualsOf({ revenue: 0, expenses: [exp(10)], assignedGroups: [] }) });
  assert.equal(zero.find((r) => r.key === "OTHER")!.actualPct, null);
  assert.equal(zero.find((r) => r.key === "REVENUE")!.actualPct, null);
  const rows = buildPlanPnl({ result, months: 12, actuals: planActualsOf({ revenue: 1_000, expenses: [exp(250)], assignedGroups: [] }) });
  const other = rows.find((r) => r.key === "OTHER")!;
  assert.equal(other.actualPct, 25);
  assert.equal(other.diff, 250 - other.budgetPeriod!);
  assert.equal(rows.find((r) => r.key === "REVENUE")!.budgetYearPct, 100);
  // Commission chưa có nguồn Actual.
  assert.deepEqual(rows.find((r) => r.key === "COMMISSION")!.actual, { kind: "missing" });
  const failed = buildPlanPnl({ result, months: 12, actuals: null });
  for (const r of failed) {
    assert.deepEqual(r.actual, { kind: "error" });
    assert.equal(r.diff, null);
  }
  assert.equal(failed[0].budgetYear, result.revenueYear);
});

test("Cơ sở tiền D: Actual GỒM VAT như Budget; Lương / Bảo hiểm không cộng VAT (khớp P&L Finance — AC4)", () => {
  assert.equal(revenueGrossOf([{ amountExVat: 1_000, vatRate: 10 }, { amountExVat: 500, vatRate: 8 }, { amountExVat: 200, vatRate: 0 }]), 1_100 + 540 + 200);
  assert.equal(revenueGrossOf([]), 0);
  const a = planActualsOf({
    revenue: 2_200,
    expenses: [
      exp(1_000, { categoryId: "fincat_cogs", vatRate: 10 }),
      exp(100, { vatRate: 8 }),
      { ...payroll(700, "SALARY"), vatRate: 10 }, // VAT% nhập nhầm trên khoản lương → bỏ qua
      { ...payroll(90, "INSURANCE"), vatRate: 10 },
    ],
    assignedGroups: ["SALARY", "INSURANCE"],
  });
  assert.equal(a.direct, 1_100);
  assert.equal(a.other, 108);
  assert.equal(a.salary, 700);
  assert.equal(a.insurance, 90);
  assert.equal(a.profit, 2_200 - 1_100 - 108 - 700 - 90);
});

test("Đúng kế hoạch (số Tài chính khớp Budget, có VAT) → Chênh lệch ≈ 0 ở Doanh thu, Lương, Bảo hiểm, Chi phí trực tiếp, Chi phí khác", () => {
  const result = computeScenario(DEFAULT_SCENARIO_INPUTS, DEFAULT_RADAR_INSURANCE, null);
  const months = 3;
  const y = planBudgetYear(result);
  const per = (k: keyof typeof y) => periodBudget(y[k], months)!;
  const actuals = planActualsOf({
    // Hoá đơn dịch vụ VAT 8%: tiền trước VAT = Budget ÷ 1,08.
    revenue: revenueGrossOf([{ amountExVat: per("REVENUE") / 1.08, vatRate: 8 }]),
    expenses: [
      { ...payroll(per("SALARY"), "SALARY"), vatRate: 10 },
      payroll(per("INSURANCE"), "INSURANCE"),
      exp(per("DIRECT") / 1.1, { categoryId: "fincat_cogs", vatRate: 10 }),
      exp(per("OTHER"), { vatRate: 0 }),
    ],
    assignedGroups: ["SALARY", "INSURANCE"],
  });
  const rows = buildPlanPnl({ result, months, actuals });
  for (const key of ["REVENUE", "SALARY", "INSURANCE", "DIRECT", "OTHER"] as const) {
    const r = rows.find((x) => x.key === key)!;
    assert.ok(r.diff !== null && Math.abs(r.diff) <= 1, `${key}: ${r.diff}`);
  }
  // Commission chưa có nguồn Actual → Lợi nhuận Actual chỉ lệch đúng phần Commission kế hoạch.
  const profit = rows.find((x) => x.key === "PROFIT")!;
  assert.ok(Math.abs(profit.diff! - per("COMMISSION")) <= 5, String(profit.diff));
});

// ---------- Khối E ----------

const cash = (o: Partial<RadarCashItem>): RadarCashItem => ({
  customerId: "c1",
  customerName: "Khách 1",
  kind: "SERVICE",
  status: "RECEIVED",
  amount: 0,
  date: "2026-03-10",
  dueDate: null,
  ...o,
});

test("AC2 / AC7: mỗi khách 1 dòng (nhiều hợp đồng / brand không đếm trùng); cọc, thu hộ cột riêng; chưa gắn khách xếp cuối; tổng khớp", () => {
  const cf = buildClientCashflow({
    period: P("quarter", { quarter: 1 }),
    invoices: [
      { customerId: "c1", customerName: "Khách 1", revenueType: "REVENUE", issueDate: "2026-01-05", gross: 110 },
      { customerId: "c1", customerName: "Khách 1", revenueType: "REVENUE", issueDate: "2026-02-05", gross: 220 },
      { customerId: "c1", customerName: "Khách 1", revenueType: "DEPOSIT", issueDate: "2026-02-06", gross: 50 },
      { customerId: "c1", customerName: "Khách 1", revenueType: "COLLECTION_3388", issueDate: "2026-03-01", gross: 30 },
      { customerId: "c1", customerName: "Khách 1", revenueType: "FINANCIAL_INCOME", issueDate: "2026-03-01", gross: 999 },
      // Ngoài kỳ / không ngày → bỏ.
      { customerId: "c1", customerName: "Khách 1", revenueType: "REVENUE", issueDate: "2026-04-01", gross: 1_000 },
      { customerId: "c1", customerName: "Khách 1", revenueType: "REVENUE", issueDate: null, gross: 1_000 },
      { customerId: "c2", customerName: "Khách 2", revenueType: "REVENUE", issueDate: "2026-03-20", gross: 500 },
      { customerId: null, customerName: null, revenueType: "REVENUE", issueDate: "2026-03-20", gross: 70 },
    ],
    expenses: [
      { customerId: "c1", customerName: "Khách 1", date: "2026-01-10", gross: 40, paid: 40 },
      { customerId: "c1", customerName: "Khách 1", date: "2026-03-10", gross: 15, paid: 0 },
      { customerId: "c2", customerName: "Khách 2", date: "2026-05-10", gross: 99, paid: 99 },
    ],
    cashItems: [
      cash({ amount: 100 }),
      cash({ amount: 60, status: "EXPECTED", date: "2026-03-28", dueDate: "2026-03-28" }),
      cash({ amount: 25, kind: "DEPOSIT" }), // cọc không vào Đã thu
      cash({ customerId: "c2", customerName: "Khách 2", amount: 500, date: "2026-03-25" }),
    ],
    brands: { c1: ["Brand A", "Brand B"] },
    tiers: { c1: "A" },
  });
  assert.deepEqual(
    cf.rows.map((r) => r.customerId),
    ["c2", "c1", null],
  );
  const c1 = cf.rows.find((r) => r.customerId === "c1")!;
  assert.equal(c1.recognized, 330);
  assert.equal(c1.deposit, 50);
  assert.equal(c1.collection, 30);
  assert.equal(c1.received, 100);
  assert.equal(c1.expected, 60);
  assert.equal(c1.totalIn, 160);
  assert.equal(c1.spent, 40);
  assert.equal(c1.toSpend, 15);
  assert.equal(c1.totalOut, 55);
  assert.deepEqual(c1.brands, ["Brand A", "Brand B"]);
  assert.equal(c1.tier, "A");
  const c2 = cf.rows.find((r) => r.customerId === "c2")!;
  assert.equal(c2.tier, null);
  assert.equal(c2.spent, 0); // khoản chi ngoài kỳ
  assert.equal(cf.rows.at(-1)!.recognized, 70);
  assert.equal(cf.total.recognized, 900);
  assert.equal(cf.total.received, 600);
  assert.equal(cf.total.deposit, 50);
});

test("Client Cashflow: kỳ không có gì → không có dòng, tổng 0", () => {
  const cf = buildClientCashflow({ period: P("month", { month: 7 }), invoices: [], expenses: [], cashItems: [cash({ amount: 10 })], brands: {}, tiers: {} });
  assert.equal(cf.rows.length, 0);
  assert.equal(cf.total.totalIn, 0);
});

// ---------- Mô phỏng 01–03 ----------

test("Mô phỏng 01–03: kịch bản chưa lưu lấy thông số Base (phiên bản 0); có thay đổi chưa lưu khi khác bản đã lưu", () => {
  const growth = { ...DEFAULT_SCENARIO_INPUTS, monthsWithRevenue: 10 };
  const s = planScenariosOf([{ kind: "GROWTH", version: 3, updatedAt: "2026-12-01T00:00:00.000Z", inputs: growth }], DEFAULT_SCENARIO_INPUTS);
  assert.equal(s.BASE.version, 0);
  assert.equal(s.CONSERVATIVE.inputs, DEFAULT_SCENARIO_INPUTS);
  assert.equal(s.GROWTH.version, 3);
  assert.equal(s.GROWTH.inputs.monthsWithRevenue, 10);
  assert.equal(scenarioDirty(growth, { ...growth }), false);
  assert.equal(scenarioDirty(growth, { ...growth, directExpensePct: 30 }), true);
});

// ---------- Nối dây quyền ----------

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

test("AC5: API tab 1 kiểm quyền CEO Radar ở dòng đầu; tab 1 kiểm quyền trước khi nạp số; loader gọi cổng quyền", () => {
  const route = read("src/app/api/v1/ceo/radar/plan/route.ts");
  const body = route.slice(route.indexOf("export const GET = "));
  assert.match(body.slice(body.indexOf("=>") + 2).trim().split("\n")[1].trim(), /^await assertCeoRadar\(session\);$/);
  assert.doesNotMatch(route, /export const (POST|PUT|PATCH|DELETE)/);
  const tab = read("src/components/ceo/radar/ceo-plan-tab.tsx");
  const gate = tab.indexOf("await canUseCeoRadar(session)");
  assert.ok(gate > 0 && tab.indexOf("loadPlanView(") > gate);
  const server = read("src/lib/ceo/radar-server.ts");
  const fn = server.slice(server.indexOf("export async function loadPlanView"));
  assert.match(fn.split("\n")[1].trim(), /^await assertCeoRadar\(session\);$/);
  // Actual P&L dùng đúng luật lọc của báo cáo P&L Finance.
  assert.ok(server.includes("PNL_EXPENSE_WHERE"));
  // Lỗi đọc khoản thu Finance không làm sập cả tab: tab 1 đọc mềm, E báo lỗi theo.
  assert.ok(fn.includes("buildRadarFor(period, { softCash: true })"));
  assert.match(fn, /cashError \? Promise\.resolve\(null\)/);
  const page = read("src/app/(dashboard)/ceo/page.tsx");
  assert.match(page, /<CeoPlanTab session=\{session\} period=\{period\} \/>/);
});

test("AC5: chỉ finance.manage đổi được Nhóm CEO; chỉ Sub-category Payroll", () => {
  const src = read("src/actions/finance-expenses.ts");
  const fn = src.slice(src.indexOf("export async function setFinSubCategoryCeoGroup"));
  assert.match(fn.split("\n")[1].trim(), /^const \{ session \} = await requireFinanceManage\(\);$/);
  assert.ok(fn.includes("canHaveCeoGroup(row.categoryId)"));
  const tab = read("src/components/finance/sub-categories-tab.tsx");
  assert.match(tab, /if \(!canManage\) return withWarn\(r, groupLabel\(r\.ceoGroup\)\);/);
  // Gán nhóm mà "Ghi P&L = Không" → cảnh báo ngay trên dòng.
  assert.match(tab, /r\.ceoGroup !== null && !r\.inPnl/);
  // Dải báo phía trên chỉ đếm dòng "Ghi P&L = Có".
  assert.ok(tab.includes("assignedCeoGroups(rows)"));
});

test("Mục 7 / 9: nhóm chỉ gán cho Sub-category «Ghi P&L = Không» → vẫn «Chưa có dữ liệu», không phải 0", () => {
  // Salary & Allowance 334 (Ghi P&L = Không) gán Lương → Lương chưa có nguồn.
  assert.deepEqual(assignedCeoGroups([{ ceoGroup: "SALARY", inPnl: false, categoryId: PAYROLL_CATEGORY_ID }]), []);
  assert.deepEqual(
    assignedCeoGroups([
      { ceoGroup: "SALARY", inPnl: false, categoryId: PAYROLL_CATEGORY_ID },
      { ceoGroup: "INSURANCE", inPnl: true, categoryId: PAYROLL_CATEGORY_ID },
      { ceoGroup: "SALARY", inPnl: true, categoryId: "fincat_other" },
      { ceoGroup: null, inPnl: true, categoryId: PAYROLL_CATEGORY_ID },
    ]),
    ["INSURANCE"],
  );
  assert.deepEqual(assignedCeoGroups([{ ceoGroup: "INSURANCE", inPnl: true }, { ceoGroup: "SALARY", inPnl: true }]), ["SALARY", "INSURANCE"]);
  // Khối D: Lương không có nguồn → «Chưa có dữ liệu» + Lợi nhuận ghi «thiếu Lương».
  const a = planActualsOf({ revenue: 1_000, expenses: [], assignedGroups: assignedCeoGroups([{ ceoGroup: "SALARY", inPnl: false }]) });
  assert.equal(a.salary, null);
  // Server đọc nhóm cùng luật (chỉ Sub-category Ghi P&L = Có).
  const server = read("src/lib/ceo/radar-server.ts");
  const fn = server.slice(server.indexOf("async function loadPlanActuals"), server.indexOf("const CASHFLOW_REVENUE_TYPES"));
  assert.match(fn, /db\.finExpenseSubCategory\.findMany\(\{[\s\S]*?ceoGroup: \{ in: \[\.\.\.CEO_GROUPS\] \}, inPnl: true \}/);
});

test("AC5 / AC6: tab 1 không có ô nhập Actual; tab Radar không còn hiện khối A–C", () => {
  for (const file of ["plan-pnl.tsx", "plan-cashflow.tsx"]) assert.doesNotMatch(read(`src/components/ceo/radar/${file}`), /<input|SliderField/, file);
  const radar = read("src/components/ceo/radar/radar-view.tsx");
  for (const c of ["<RadarPerformanceCard", "<RadarTargetClientCard", "<RadarTierCards", "<RadarClientList", "<RadarMonthlyCharts", "RadarModulesSoon"]) {
    assert.ok(!radar.includes(c), c);
  }
  const blocks = read("src/components/ceo/radar/plan-blocks.tsx");
  for (const c of ["<RadarPerformanceCard", "<RadarTargetClientCard", "<RadarTierCards", "<RadarClientList", "<RadarMonthlyCharts"]) assert.ok(blocks.includes(c), c);
});

// ---------- OGS-362: giao diện Tab 1 theo mockup ----------

test("OGS-362 AC1: Tab 1 đúng thứ tự đầu trang → banner → 4 thẻ số → Phân tách rõ → 5 khối gập → dòng nguồn → Mô phỏng → Cài đặt Radar", () => {
  const page = read("src/app/(dashboard)/ceo/page.tsx");
  const goals = page.slice(page.indexOf('if (tab === "goals")'));
  // OGS-380: đầu trang = phần đầu chung của 7 tab (hero(...) → CeoTabHero), ngoài khung `.ceo-plan`, trước phần số.
  const heroAt = goals.indexOf('hero("goals", t("title"), t("desc"))');
  assert.ok(heroAt > 0 && heroAt < goals.indexOf('<div className="ceo-plan">') && heroAt < goals.indexOf("<CeoPlanTab"), "đầu trang (chọn kỳ) trước phần số");
  assert.doesNotMatch(read("src/components/ceo/radar/plan-ui.tsx"), /PlanHero|CeoPeriodBar/);
  assert.doesNotMatch(read("src/components/ceo/radar/plan-tab1.css"), /\.cp-hero|\.cp-period/);
  const plan = read("src/components/ceo/radar/plan-screen.tsx");
  const marks = [
    "<PlanBanner",
    'className="cp-kpis"',
    'className="cp-critical"',
    ...["A", "B", "C", "D", "E"].map((k) => (k === "C" ? 'block("C"' : `block(\n            "${k}"`)),
    'className="cp-source"',
    "data-plan-scenarios",
    "<RadarSettingsPanel",
  ];
  const at = marks.map((m) => plan.indexOf(m));
  at.forEach((i, n) => assert.ok(i > 0, marks[n]));
  for (let n = 1; n < at.length; n++) assert.ok(at[n] > at[n - 1], `${marks[n - 1]} trước ${marks[n]}`);
  assert.equal((plan.match(/<PlanKpi\b/g) ?? []).length, 4, "đúng 4 thẻ số");
  // Đầu khối A–C có dòng «Đang chỉnh: Kịch bản 0x · Tên» theo kịch bản đang chọn.
  assert.ok(plan.includes('editing={key === "A" || key === "B" || key === "C" ? editing : undefined}'));
  assert.ok(plan.includes("<PlanEditing scenario={editLabel(active)} />"));
});

test("OGS-362 AC3 / AC5: tiền Tab 1 đủ chữ số (không rút gọn); kiểu Tab 1 không lọt sang Tab 2", () => {
  for (const file of ["plan-screen.tsx", "plan-blocks.tsx", "plan-pnl.tsx", "plan-cashflow.tsx", "plan-ui.tsx"]) {
    assert.doesNotMatch(read(`src/components/ceo/radar/${file}`), /moneyCompact|\.compact\(/, file);
  }
  // Mảnh radar-*.tsx dùng chung được nhúng vào Tab 1: chỗ nào dùng số rút gọn phải có nhánh đủ chữ số cho Tab 1 (fullMoneyAxis).
  const planFiles = ["plan-screen.tsx", "plan-blocks.tsx", "plan-pnl.tsx", "plan-cashflow.tsx", "plan-ui.tsx"];
  const shared = new Set<string>();
  for (const file of planFiles) {
    for (const m of read(`src/components/ceo/radar/${file}`).matchAll(/from "@\/components\/ceo\/radar\/(radar-[\w-]+)"/g)) {
      if (!m[1].endsWith("-model")) shared.add(m[1]); // *-model.ts là logic thuần, không vẽ số
    }
  }
  // radar-view.tsx là màn Tab 2: Tab 1 chỉ mượn hook usePeriodLabel (không vẽ biểu đồ của Tab 2).
  for (const file of planFiles) {
    for (const m of read(`src/components/ceo/radar/${file}`).matchAll(/import \{([^}]*)\} from "@\/components\/ceo\/radar\/radar-view"/g)) {
      assert.equal(m[1].trim(), "usePeriodLabel", file);
    }
  }
  shared.delete("radar-view");
  for (const name of shared) {
    for (const line of read(`src/components/ceo/radar/${name}.tsx`).split("\n")) {
      if (/moneyCompact|\.compact\b/.test(line) && !line.includes("export") && !line.trim().startsWith("compact:")) {
        assert.match(line, /fullMoneyAxis \? /, `${name}.tsx: số rút gọn lọt vào Tab 1 — ${line.trim()}`);
      }
    }
  }
  assert.ok(read("src/components/ceo/radar/plan-blocks.tsx").includes("targetClients={summary.targetClientTotal} fullMoneyAxis />"));
  // OGS-363: Tab 2 cũng viết tiền đủ chữ số (không còn trục rút gọn) — chi tiết ở radar-tab2-model.test.ts.
  assert.doesNotMatch(read("src/components/ceo/radar/radar-view.tsx"), /formatAxis=\{f\.compact\}/);
  // Kiểu Tab 1 không lọt sang Tab 2: file Tab 2 không nạp / không gắn khung của Tab 1. Tab 2 dùng lớp `cp-*` trong khung riêng `.ceo-mock`
  // (ceo-mockup.css + radar-tab2.css, OGS-363) — không phải `.ceo-plan`.
  for (const file of ["radar-view.tsx", "radar-blocks.tsx", "radar-header.tsx", "ceo-radar-tab.tsx", "radar-charts.tsx"]) {
    assert.doesNotMatch(read(`src/components/ceo/radar/${file}`), /ceo-plan|plan-ui|plan-tab1\.css/, file);
  }
  // Ngược lại: kiểu Tab 2 không lọt sang Tab 1 — file Tab 1 không nạp CSS của Tab 2, mọi lớp CSS Tab 2 chỉ có hiệu lực trong khung Tab 2
  // (`.ceo-mock` cho CSS chung, `.ceo-radar` cho phần riêng; khung Tab 1 chỉ có `.ceo-plan`).
  for (const file of planFiles) {
    assert.doesNotMatch(read(`src/components/ceo/radar/${file}`), /ceo-mockup\.css|radar-tab2\.css/, file);
  }
  for (const file of ["ceo-mockup.css", "radar-tab2.css"]) {
    const tab2Selectors = read(`src/components/ceo/radar/${file}`)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split("}")
      .map((b) => b.split("{")[0].trim())
      .filter((sel) => sel && !sel.startsWith("@") && !/^(to|from|\d+%)$/.test(sel));
    for (const sel of tab2Selectors) for (const part of sel.split(",")) assert.match(part.trim(), /^\.ceo-(mock|radar)\b/, `${file}: ${part.trim()}`);
  }
  assert.ok(read("src/app/(dashboard)/ceo/page.tsx").includes('<div className="ceo-plan">'), "khung Tab 1 không gắn .ceo-mock / .ceo-radar");
  // Mọi lớp mockup chỉ có hiệu lực trong khung .ceo-plan.
  const css = read("src/components/ceo/radar/plan-tab1.css");
  const selectors = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("}")
    .map((b) => b.split("{")[0].trim())
    .filter((sel) => sel && !sel.startsWith("@") && !/^(to|from|\d+%)$/.test(sel));
  for (const sel of selectors) for (const part of sel.split(",")) assert.match(part.trim(), /^\.ceo-plan\b/, part.trim());
  // Ô trống: mặc định vẫn "N/A" (Tab 2); Tab 1 bọc «Chưa có dữ liệu».
  assert.ok(read("src/components/ceo/radar/radar-ui.tsx").includes('useContext(RadarEmptyTextContext) ?? t("na")'));
  assert.ok(read("src/components/ceo/radar/plan-screen.tsx").includes("<RadarEmptyTextContext.Provider value={empty}>"));
});

test("OGS-446: Payroll chưa gán nhóm CEO của CC01 (delivery) → Chi phí trực tiếp như tab P&L; tổng chi / Lợi nhuận = tổng khoản chi P&L", () => {
  const a = planActualsOf({
    revenue: 1_000,
    expenses: [{ ...payroll(300, null), ccCode: "CC01" }, { ...payroll(200, null), ccCode: "CC02" }, { ...payroll(50, "SALARY"), ccCode: "CC01" }],
    assignedGroups: ["SALARY"],
  });
  assert.equal(a.direct, 300);
  assert.equal(a.other, 200);
  assert.equal(a.salary, 50);
  assert.equal(a.expenseTotal, 550);
  assert.equal(a.profit, 450);
});
