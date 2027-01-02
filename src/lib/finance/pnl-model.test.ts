import { test } from "node:test";
import assert from "node:assert/strict";
import { finMessages } from "./pnl-i18n";
import {
  EMPTY_FILTERS,
  buildPnlReport,
  checkTotals,
  currentMonthPeriod,
  exportFileName,
  formatCell,
  hasAnyFilter,
  hasContractFilter,
  marginCell,
  parsePeriodKey,
  parsePnlFilters,
  parsePnlPeriod,
  periodChoices,
  periodKeyOfKind,
  periodLabel,
  planOf,
  PNL_ROW_KEYS,
  PNL_STRONG_ROWS,
  pctOfRevenue,
  pnlExportMatrix,
  pnlKpis,
  pnlLineOfExpense,
  actualsOf,
  expenseInPnl,
  DELIVERY_COST_CENTER,
  pnlLockState,
  pnlQuery,
  rowLabel,
  toCsv,
  variance,
  type PnlCell,
  type PnlExpenseFact,
  type PnlPlanFact,
  type PnlReport,
  type PnlRow,
} from "./pnl-model";

const M = 1_000_000;
const vi = finMessages("vi");
const en = finMessages("en");
const num = (v: number): PnlCell => ({ t: "num", v });
const rowOf = (r: PnlReport, key: string): PnlRow => r.rows.find((x) => x.key === key)!;

// ---------- Kỳ ----------

test("parsePeriodKey: tháng / quý / năm → các tháng + khoảng ngày; lạ → null", () => {
  const m = parsePeriodKey("2026-10")!;
  assert.deepEqual([m.kind, m.months, m.from, m.toExclusive], ["month", ["2026-10"], "2026-10-01", "2026-11-01"]);
  const dec = parsePeriodKey("2026-12")!;
  assert.equal(dec.toExclusive, "2027-01-01");
  const q = parsePeriodKey("2026-Q4")!;
  assert.deepEqual([q.kind, q.months, q.from, q.toExclusive], ["quarter", ["2026-10", "2026-11", "2026-12"], "2026-10-01", "2027-01-01"]);
  const q1 = parsePeriodKey("2026-Q1")!;
  assert.deepEqual(q1.months, ["2026-01", "2026-02", "2026-03"]);
  const y = parsePeriodKey("2026")!;
  assert.deepEqual([y.kind, y.months.length, y.from, y.toExclusive], ["year", 12, "2026-01-01", "2027-01-01"]);
  for (const bad of ["2026-13", "2026-Q5", "26", "2026-1", "", null, 2026, "1999", "2026-10; drop"]) assert.equal(parsePeriodKey(bad), null, String(bad));
});

test("parsePnlPeriod: mặc định = tháng hiện tại theo giờ VN", () => {
  // 31/10/2026 20:00 UTC = 01/11/2026 03:00 giờ VN.
  const now = new Date("2026-10-31T20:00:00Z");
  assert.equal(parsePnlPeriod(undefined, now).key, "2026-11");
  assert.equal(parsePnlPeriod("xyz", now).key, "2026-11");
  assert.equal(parsePnlPeriod("2026-Q3", now).key, "2026-Q3");
  assert.equal(currentMonthPeriod(now).kind, "month");
});

test("OGS-286: parsePnlPeriod — link cũ trỏ kỳ trước 2026 → kỳ đầu tiên hợp lệ cùng loại", () => {
  const now = new Date("2026-10-31T20:00:00Z");
  assert.equal(parsePnlPeriod("2025-12", now).key, "2026-01");
  assert.equal(parsePnlPeriod("2025-Q4", now).key, "2026-Q1");
  assert.equal(parsePnlPeriod("2024", now).key, "2026");
  assert.equal(parsePnlPeriod("2026-02", now).key, "2026-02");
  assert.equal(parsePeriodKey("2025-12")?.key, "2025-12", "đọc kỳ (nhãn / khoá kỳ cũ) vẫn nhận năm cũ");
});

test("periodKeyOfKind / periodChoices / periodLabel", () => {
  const p = parsePeriodKey("2026-11")!;
  assert.equal(periodKeyOfKind("quarter", p), "2026-Q4");
  assert.equal(periodKeyOfKind("year", p), "2026");
  assert.equal(periodKeyOfKind("month", parsePeriodKey("2026-Q2")!), "2026-04");
  const now = new Date("2026-12-10T03:00:00Z");
  const months = periodChoices("month", now);
  assert.equal(months[0], "2027-12");
  assert.ok(months.includes("2026-12") && months.includes("2026-01"));
  assert.equal(months.at(-1), "2026-01", "OGS-286: không có tháng trước 01/2026");
  assert.deepEqual(periodChoices("year", now), ["2027", "2026"]);
  assert.deepEqual(periodChoices("quarter", now).at(-1), "2026-Q1");
  assert.deepEqual(periodChoices("year", new Date("2029-06-10T03:00:00Z")), ["2030", "2029", "2028", "2027"]);
  assert.equal(periodChoices("month", now, "2031-05")[0], "2031-05", "kỳ đang chọn ngoài khoảng vẫn có");
  assert.ok(!periodChoices("month", now, "2019-05").includes("2019-05"), "kỳ đang chọn trước 2026 không hiện");
  assert.equal(periodLabel("2026-10", "vi", vi), "10/2026");
  assert.equal(periodLabel("2026-10", "en", en), "Oct 2026");
  assert.equal(periodLabel("2026-Q4", "vi", vi), "Quý 4/2026");
  assert.equal(periodLabel("2026-Q4", "en", en), "Q4 2026");
  assert.equal(periodLabel("2026", "vi", vi), "2026");
});

// ---------- Bộ lọc ----------

test("parsePnlFilters: giá trị lạ bị bỏ; hasContractFilter / hasAnyFilter; pnlQuery", () => {
  const f = parsePnlFilters({ customer: "c1", project: "bad id!", service: "s1", source: "  ", channel: "PMAX", cc: "CC02" });
  assert.deepEqual(f, { customerId: "c1", projectId: null, serviceId: "s1", leadSource: null, cc: "CC02", client: null, brand: null });
  // OGS-201: Client / Brand của bộ lọc chung — id hoặc "none" (Không gắn); có thì là lọc theo hợp đồng (KH "Chưa có").
  const scoped = parsePnlFilters({ client: "none", brand: "b1" });
  assert.equal(scoped.client, "none");
  assert.equal(scoped.brand, "b1");
  assert.equal(hasContractFilter(scoped), true);
  assert.equal(pnlQuery("2026-10", scoped, { tab: "pnl" }), "tab=pnl&period=2026-10&client=none&brand=b1");
  assert.equal(parsePnlFilters({ source: " PMAX " }).leadSource, "PMAX");
  assert.equal(parsePnlFilters({ source: "Giới thiệu" }).leadSource, "Giới thiệu");
  assert.equal(parsePnlFilters({ source: "x".repeat(101) }).leadSource, null);
  assert.equal(parsePnlFilters({ source: "a\u0000b" }).leadSource, null);
  assert.equal(parsePnlFilters({ cc: "cc01" }).cc, null);
  assert.equal(hasContractFilter(EMPTY_FILTERS), false);
  assert.equal(hasAnyFilter({ ...EMPTY_FILTERS, cc: "CC01" }), true);
  assert.equal(hasContractFilter({ ...EMPTY_FILTERS, cc: "CC01" }), false);
  assert.equal(hasContractFilter({ ...EMPTY_FILTERS, leadSource: "PMAX" }), true);
  assert.equal(pnlQuery("2026-10", { ...EMPTY_FILTERS, leadSource: "Giới thiệu" }), "period=2026-10&source=Gi%E1%BB%9Bi+thi%E1%BB%87u");
  assert.equal(pnlQuery("2026-10", { ...EMPTY_FILTERS, cc: "CC01" }, { tab: "pnl" }), "tab=pnl&period=2026-10&cc=CC01");
});

// ---------- Công thức ----------

const plan3: PnlPlanFact[] = [
  ...["2026-09", "2026-10", "2026-11"].flatMap((month) => [
    { month, lineKey: "REVENUE", amount: 100 * M },
    { month, lineKey: "COGS", amount: 40 * M },
    { month, lineKey: "STAFF", amount: 0 },
    { month, lineKey: "SALES", amount: 10 * M },
    { month, lineKey: "GA", amount: 20 * M },
    { month, lineKey: "DA", amount: 0 },
  ]),
  { month: "2026-09", lineKey: "CIT", amount: 5 * M },
  { month: "2026-11", lineKey: "CIT", amount: 5 * M },
];

const expenses: PnlExpenseFact[] = [
  { amountExVat: 30 * M, hasContract: true, ccCode: "CC01", categoryId: null }, // cũ, gắn HĐ → trực tiếp
  { amountExVat: 10 * M, hasContract: true, ccCode: null, categoryId: null }, // cũ, gắn HĐ, thiếu CC → trực tiếp
  { amountExVat: 12 * M, hasContract: false, ccCode: "CC02", categoryId: "fincat_sales" },
  { amountExVat: 20 * M, hasContract: false, ccCode: "CC04", categoryId: "fincat_ga" },
  { amountExVat: 5 * M, hasContract: false, ccCode: null, categoryId: null }, // cũ, không HĐ → G&A
  { amountExVat: 3 * M, hasContract: true, ccCode: "CC01", categoryId: "fincat_ga" }, // có Category → theo Category, không theo HĐ
  { amountExVat: 2 * M, hasContract: false, ccCode: "CC03", categoryId: "fincat_payroll" },
];

const ROW_ORDER = ["REVENUE", "COGS", "GROSS", "MARGIN", "STAFF", "SALES", "GA", "EBITDA", "DA", "PBT", "CIT", "NPAT"];

test("pnlLineOfExpense: Category quyết định dòng; khoản chi cũ: gắn HĐ → trực tiếp, còn lại → G&A", () => {
  assert.equal(pnlLineOfExpense({ hasContract: false, categoryId: "fincat_cogs" }), "COGS");
  assert.equal(pnlLineOfExpense({ hasContract: true, categoryId: "fincat_payroll" }), "STAFF");
  assert.equal(pnlLineOfExpense({ hasContract: true, categoryId: "fincat_sales" }), "SALES");
  assert.equal(pnlLineOfExpense({ hasContract: true, categoryId: "fincat_ga" }), "GA");
  assert.equal(pnlLineOfExpense({ hasContract: true, categoryId: null }), "COGS");
  assert.equal(pnlLineOfExpense({ hasContract: false, categoryId: null }), "GA");
});

test("OGS-250: dòng đúng thứ tự Mockup / sheet 08, không còn dòng CC / Chưa phân loại; dòng đậm = 5 dòng tổng", () => {
  assert.deepEqual([...PNL_ROW_KEYS], ROW_ORDER);
  assert.deepEqual([...PNL_STRONG_ROWS].sort(), ["EBITDA", "GROSS", "NPAT", "PBT", "REVENUE"]);
  assert.deepEqual(
    PNL_ROW_KEYS.map((k) => rowLabel(k, vi)),
    [
      "Doanh thu dịch vụ",
      "Chi phí trực tiếp",
      "Lãi gộp",
      "Biên lãi gộp (%)",
      "Chi phí nhân sự (không gồm delivery)",
      "Chi phí bán hàng",
      "Chi phí G&A",
      "EBITDA",
      "Khấu hao (D&A)",
      "Lợi nhuận trước thuế",
      "Thuế TNDN",
      "Lợi nhuận sau thuế",
    ],
  );
});

test("buildPnlReport: DT / trực tiếp / Lãi gộp / Biên / nhân sự / bán hàng / G&A / EBITDA / PBT / NPAT (tháng)", () => {
  const r = buildPnlReport({ period: parsePeriodKey("2026-10")!, filters: EMPTY_FILTERS, invoices: [{ amountExVat: 90 * M, revenueType: "REVENUE" }, { amountExVat: 40 * M, revenueType: "REVENUE" }], expenses, plan: plan3 });
  assert.deepEqual(r.rows.map((x) => x.key), ROW_ORDER);
  assert.deepEqual(rowOf(r, "REVENUE").actual, num(130 * M));
  assert.deepEqual(rowOf(r, "COGS").actual, num(40 * M));
  assert.deepEqual(rowOf(r, "GROSS").actual, num(90 * M));
  const margin = rowOf(r, "MARGIN").actual;
  assert.ok(margin.t === "num" && Math.abs(margin.v - (90 / 130) * 100) < 1e-9);
  assert.deepEqual(rowOf(r, "STAFF").actual, num(2 * M));
  assert.deepEqual(rowOf(r, "SALES").actual, num(12 * M));
  assert.deepEqual(rowOf(r, "GA").actual, num(28 * M));
  assert.deepEqual(rowOf(r, "EBITDA").actual, num((90 - 2 - 12 - 28) * M));
  // OGS-406: D&A / Thuế TNDN chưa có nguồn số → N/A (không ghi 0); PBT / NPAT chưa trừ 2 khoản đó.
  assert.deepEqual(rowOf(r, "DA").actual, { t: "na" });
  assert.deepEqual(rowOf(r, "DA").actualPct, { t: "na" });
  assert.deepEqual(rowOf(r, "PBT").actual, num(48 * M));
  assert.deepEqual(rowOf(r, "CIT").actual, { t: "na" });
  assert.deepEqual(rowOf(r, "NPAT").actual, num(48 * M));
  assert.equal(r.actuals.da, null);
  assert.equal(r.actuals.cit, null);
  // Tổng 4 dòng chi phí = tổng khoản chi.
  assert.equal(r.actuals.expenseTotal, 82 * M);
  assert.equal(r.empty, false);

  // Kế hoạch T10: thiếu Thuế TNDN → KH N/A, % đạt + chênh lệch + % DT KH đều N/A; NPAT KH N/A; PBT KH có.
  assert.deepEqual(rowOf(r, "CIT").plan, { t: "missing" });
  assert.deepEqual(rowOf(r, "CIT").pct, { t: "na" });
  assert.deepEqual(rowOf(r, "CIT").diff, { t: "na" });
  assert.deepEqual(rowOf(r, "CIT").planPct, { t: "na" });
  assert.deepEqual(rowOf(r, "GROSS").plan, num(60 * M));
  assert.deepEqual(rowOf(r, "EBITDA").plan, num(30 * M));
  assert.deepEqual(rowOf(r, "PBT").plan, num(30 * M));
  assert.deepEqual(rowOf(r, "NPAT").plan, { t: "missing" });
  // KH PBT đã trừ D&A, TT chưa trừ (D&A N/A) → Chênh lệch + % đạt PBT / NPAT N/A (không so 2 số khác cách tính); % DT vẫn có.
  assert.deepEqual(rowOf(r, "PBT").diff, { t: "na" });
  assert.deepEqual(rowOf(r, "PBT").pct, { t: "na" });
  assert.deepEqual(rowOf(r, "NPAT").diff, { t: "na" });
  assert.deepEqual(rowOf(r, "NPAT").pct, { t: "na" });
  assert.deepEqual(rowOf(r, "PBT").planPct, num(30));
  // Doanh thu: chênh lệch + % đạt.
  assert.deepEqual(rowOf(r, "REVENUE").diff, num(30 * M));
  assert.deepEqual(rowOf(r, "REVENUE").pct, num(130));
  // KH = 0 → % sử dụng N/A, chênh lệch vẫn tính.
  assert.deepEqual(rowOf(r, "STAFF").pct, { t: "na" });
  assert.deepEqual(rowOf(r, "STAFF").diff, num(2 * M));
  // Biên gộp KH = 60 / 100; chênh lệch theo điểm %; % DT + % đạt không áp dụng ("—").
  assert.deepEqual(rowOf(r, "MARGIN").plan, num(60));
  const mDiff = rowOf(r, "MARGIN").diff;
  assert.ok(mDiff.t === "num" && Math.abs(mDiff.v - ((90 / 130) * 100 - 60)) < 1e-9);
  assert.deepEqual([rowOf(r, "MARGIN").planPct, rowOf(r, "MARGIN").actualPct, rowOf(r, "MARGIN").pct], [{ t: "blank" }, { t: "blank" }, { t: "blank" }]);
  assert.equal(rowOf(r, "MARGIN").pctKind, null);
  // OGS-406: % Doanh thu từng cột — DT = 100%, Chi phí trực tiếp KH 40/100, TT 40/130.
  assert.deepEqual(rowOf(r, "REVENUE").planPct, num(100));
  assert.deepEqual(rowOf(r, "REVENUE").actualPct, num(100));
  assert.deepEqual(rowOf(r, "COGS").planPct, num(40));
  const cogsPct = rowOf(r, "COGS").actualPct;
  assert.ok(cogsPct.t === "num" && Math.abs(cogsPct.v - (40 / 130) * 100) < 1e-9);
  // % đạt (doanh thu / lợi nhuận) và % sử dụng (chi phí) cùng công thức TT / KH.
  assert.deepEqual(rowOf(r, "COGS").pct, num(100));
  assert.equal(rowOf(r, "COGS").pctKind, "usage");
  assert.equal(rowOf(r, "REVENUE").pctKind, "achieve");
  assert.equal(rowOf(r, "EBITDA").pctKind, "achieve");
  assert.deepEqual(rowOf(r, "EBITDA").pct, num((48 / 30) * 100));
  // Dòng chi phí đánh dấu cost (chênh lệch dương là xấu).
  assert.deepEqual(r.rows.filter((x) => x.cost).map((x) => x.key), ["COGS", "STAFF", "SALES", "GA", "DA", "CIT"]);
});

test("buildPnlReport: tháng đủ Kế hoạch → NPAT KH = DT − trực tiếp − nhân sự − bán hàng − G&A − D&A − Thuế", () => {
  const r = buildPnlReport({ period: parsePeriodKey("2026-09")!, filters: EMPTY_FILTERS, invoices: [], expenses: [], plan: plan3 });
  assert.deepEqual(rowOf(r, "NPAT").plan, num((100 - 40 - 0 - 10 - 20 - 0 - 5) * M));
  assert.equal(r.empty, true);
  assert.deepEqual(rowOf(r, "REVENUE").actual, num(0)); // không có số → 0 ở Thực tế
  assert.deepEqual(rowOf(r, "MARGIN").actual, { t: "na" }); // DT = 0 → N/A
  // Spec mục 9: kỳ không có doanh thu → mọi % DT thực tế N/A (KH vẫn có % vì DT KH > 0).
  for (const row of r.rows) assert.notEqual(row.actualPct.t, "num", row.key);
  assert.deepEqual(rowOf(r, "GA").planPct, num(20));
});

test("Kế hoạch quý / năm: cộng khi đủ mọi tháng, thiếu tháng nào → Chưa có", () => {
  const q = parsePeriodKey("2026-Q4")!; // T10–T12: T12 không có số
  assert.deepEqual(planOf("REVENUE", q.months, plan3), { t: "missing" });
  const q3 = parsePeriodKey("2026-Q3")!; // T7–T9: T7, T8 không có số
  assert.deepEqual(planOf("REVENUE", q3.months, plan3), { t: "missing" });
  assert.deepEqual(planOf("REVENUE", ["2026-09", "2026-10", "2026-11"], plan3), num(300 * M));
  assert.deepEqual(planOf("CIT", ["2026-09", "2026-10", "2026-11"], plan3), { t: "missing" });
  const r = buildPnlReport({ period: q, filters: EMPTY_FILTERS, invoices: [{ amountExVat: 1, revenueType: "REVENUE" }], expenses: [], plan: plan3 });
  for (const row of r.rows) assert.notEqual(row.plan.t, "num", row.key);
});

test("Lọc khách / dự án / dịch vụ / kênh → Kế hoạch N/A mọi dòng, % đạt / chênh lệch N/A", () => {
  const r = buildPnlReport({
    period: parsePeriodKey("2026-09")!,
    filters: { ...EMPTY_FILTERS, customerId: "c1" },
    invoices: [{ amountExVat: 50 * M, revenueType: "REVENUE" }],
    expenses: [{ amountExVat: 10 * M, hasContract: true, ccCode: "CC01", categoryId: null }],
    plan: plan3,
  });
  for (const row of r.rows) {
    assert.deepEqual(row.plan, { t: "missing" }, row.key);
    if (row.key !== "MARGIN") assert.deepEqual([row.pct, row.diff, row.planPct], [{ t: "na" }, { t: "na" }, { t: "na" }], row.key);
  }
  assert.deepEqual(rowOf(r, "COGS").actual, num(10 * M));
});

test("Lọc Cost Center → chỉ 4 dòng chi phí từ khoản chi có số Thực tế (của CC đó), các ô khác '—'", () => {
  const r = buildPnlReport({ period: parsePeriodKey("2026-10")!, filters: { ...EMPTY_FILTERS, cc: "CC02" }, invoices: [{ amountExVat: 90 * M, revenueType: "REVENUE" }], expenses, plan: plan3 });
  const NA = { t: "na" };
  for (const row of r.rows) {
    if (["COGS", "STAFF", "SALES", "GA"].includes(row.key)) {
      assert.deepEqual(row.actual, num(row.key === "SALES" ? 12 * M : 0), row.key);
      assert.deepEqual([row.plan, row.diff, row.pct], [NA, NA, NA], row.key);
    } else {
      assert.deepEqual([row.plan, row.actual, row.diff], [NA, NA, NA], row.key);
      if (row.key !== "MARGIN") assert.deepEqual(row.pct, NA, row.key);
    }
    // DT không tính theo CC → % DT N/A (Biên lãi gộp: không áp dụng).
    if (row.key !== "MARGIN") assert.deepEqual([row.planPct, row.actualPct], [NA, NA], row.key);
  }
});

test("variance / marginCell / pctOfRevenue", () => {
  assert.deepEqual(variance({ t: "missing" }, num(5)), { diff: { t: "na" }, pct: { t: "na" } });
  assert.deepEqual(variance(num(10), { t: "na" }), { diff: { t: "na" }, pct: { t: "na" } });
  assert.deepEqual(pctOfRevenue(num(30), num(120)), num(25));
  assert.deepEqual(pctOfRevenue(num(30), num(0)), { t: "na" });
  assert.deepEqual(pctOfRevenue(num(30), { t: "missing" }), { t: "na" });
  assert.deepEqual(pctOfRevenue({ t: "missing" }, num(100)), { t: "na" });
  assert.deepEqual(variance(num(0), num(5)), { diff: num(5), pct: { t: "na" } });
  assert.deepEqual(variance(num(10), num(5)), { diff: num(-5), pct: num(50) });
  assert.deepEqual(variance({ t: "na" }, num(5)), { diff: { t: "na" }, pct: { t: "na" } });
  assert.deepEqual(marginCell(num(10), num(0)), { t: "na" });
  assert.deepEqual(marginCell({ t: "missing" }, num(10)), { t: "missing" });
  assert.deepEqual(marginCell(num(-5), num(10)), num(-50));
});

test("checkTotals: khớp / lệch", () => {
  const r = buildPnlReport({ period: parsePeriodKey("2026-10")!, filters: EMPTY_FILTERS, invoices: [{ amountExVat: 130 * M, revenueType: "REVENUE" }], expenses, plan: [] });
  const ok = checkTotals(r.actuals, 130 * M, 82 * M);
  assert.equal(ok.revenue.ok && ok.expense.ok, true);
  const bad = checkTotals(r.actuals, 131 * M, 70 * M);
  assert.deepEqual([bad.revenue.ok, bad.revenue.diff, bad.expense.ok, bad.expense.diff], [false, -1 * M, false, 12 * M]);
});

test("OGS-182 AC2: hóa đơn Đặt cọc 100 triệu + Thu hộ (TK 3388) 50 triệu không cộng vào Doanh thu, Lãi gộp, lợi nhuận", () => {
  const invoices = [
    { amountExVat: 130 * M, revenueType: "REVENUE" },
    { amountExVat: 100 * M, revenueType: "DEPOSIT" },
    { amountExVat: 50 * M, revenueType: "COLLECTION_3388" },
  ];
  const r = buildPnlReport({ period: parsePeriodKey("2026-10")!, filters: EMPTY_FILTERS, invoices, expenses, plan: plan3 });
  assert.equal(r.actuals.revenue, 130 * M);
  const actual = (key: string) => r.rows.find((x) => x.key === key)!.actual;
  assert.deepEqual(actual("REVENUE"), { t: "num", v: 130 * M });
  assert.deepEqual(actual("GROSS"), { t: "num", v: 130 * M - 40 * M });
  // Kiểm tổng so với tổng hóa đơn loại Doanh thu (pnl-queries lọc revenueType = REVENUE) → khớp.
  assert.equal(checkTotals(r.actuals, 130 * M, 82 * M).revenue.ok, true);
  // Chỉ có Đặt cọc / Thu hộ → Doanh thu 0, kỳ vẫn có dữ liệu.
  const onlyDeposit = buildPnlReport({ period: parsePeriodKey("2026-10")!, filters: EMPTY_FILTERS, invoices: invoices.slice(1), expenses: [], plan: [] });
  assert.equal(onlyDeposit.actuals.revenue, 0);
  assert.equal(onlyDeposit.empty, false);
});

// ---------- Hiển thị / xuất ----------

test("formatCell: N/A / — / tiền / % kiểu VN / đpt", () => {
  assert.equal(formatCell({ t: "missing" }, "money", "vi", vi), "N/A");
  assert.equal(formatCell({ t: "missing" }, "money", "en", en), "N/A");
  assert.equal(formatCell({ t: "na" }, "money", "vi", vi), "N/A");
  assert.equal(formatCell({ t: "blank" }, "money", "vi", vi), "—");
  assert.equal(formatCell(num(92.307), "percent", "vi", vi), "92,3%");
  assert.equal(formatCell(num(1_200_000_000), "money", "vi", vi), "1.200.000.000");
  assert.equal(formatCell(num(1234567), "money", "vi", vi), "1.234.567");
  assert.equal(formatCell(num(1234567), "money", "en", en), "1,234,567");
  assert.equal(formatCell(num(5000), "money", "vi", vi, { signed: true }), "+5.000");
  assert.equal(formatCell(num(-5000), "money", "vi", vi, { signed: true }), "-5.000");
  assert.equal(formatCell(num(69.2307), "percent", "vi", vi), "69,2%");
  assert.equal(formatCell(num(69.2307), "percent", "en", en), "69.2%");
  assert.equal(formatCell(num(-1.7), "percent", "vi", vi, { signed: true, points: true }), "-1,7 đpt");
});

test("pnlExportMatrix + toCsv: đúng dòng / cột đang hiện, số giữ dạng số, có BOM + CRLF", () => {
  const r = buildPnlReport({ period: parsePeriodKey("2026-10")!, filters: EMPTY_FILTERS, invoices: [{ amountExVat: 130 * M, revenueType: "REVENUE" }], expenses, plan: plan3 });
  const m = pnlExportMatrix(r, vi);
  // OGS-406: đúng 7 cột × 12 dòng.
  assert.deepEqual(m[0], ["Chỉ tiêu", "Kế hoạch", "% DT kế hoạch", "Thực tế", "% DT thực tế", "Chênh lệch", "% đạt / sử dụng"]);
  assert.ok(m.every((row) => row.length === 7));
  assert.equal(m.length, 13);
  assert.deepEqual(m[1], ["Doanh thu dịch vụ", 100 * M, 100, 130 * M, 100, 30 * M, 130]);
  assert.deepEqual(m.map((row) => row[0]).slice(1), PNL_ROW_KEYS.map((k) => rowLabel(k, vi)));
  const cit = m.find((row) => row[0] === "Thuế TNDN")!;
  assert.deepEqual(cit.slice(1), ["N/A", "N/A", "N/A", "N/A", "N/A", "N/A"]);
  const cogs = m.find((row) => row[0] === "Chi phí trực tiếp")!;
  assert.deepEqual(cogs.slice(1), [40 * M, 40, 40 * M, 30.8, 0, 100]);
  const margin = m.find((row) => row[0] === "Biên lãi gộp (%)")!;
  assert.deepEqual([margin[2], margin[4], margin[6]], ["", "", ""]);
  const csv = toCsv(m);
  assert.ok(csv.startsWith("\uFEFFChỉ tiêu,Kế hoạch,% DT kế hoạch,Thực tế,% DT thực tế,Chênh lệch,% đạt / sử dụng\r\n"));
  assert.ok(csv.includes("\r\nDoanh thu dịch vụ,100000000,100,130000000,100,30000000,130\r\n"));
  assert.equal(toCsv([["a,b", '"q"', "=SUM(A1)", -5]]), '\uFEFF"a,b","""q""",\'=SUM(A1),-5\r\n');
  // Lọc CC → file cũng chỉ có số Thực tế ở dòng chi phí của CC đó.
  const fc = pnlExportMatrix(buildPnlReport({ period: parsePeriodKey("2026-10")!, filters: { ...EMPTY_FILTERS, cc: "CC04" }, invoices: [], expenses, plan: plan3 }), en);
  assert.deepEqual(fc[1], ["Service revenue", "N/A", "N/A", "N/A", "N/A", "N/A", "N/A"]);
  assert.deepEqual(fc.find((row) => row[0] === "G&A expenses")!.slice(1), ["N/A", "N/A", 20 * M, "N/A", "N/A", "N/A"]);
  assert.equal(exportFileName("2026-Q4", "xlsx"), "bao-cao-dt-cp-ln_2026-Q4.xlsx");
});

test("OGS-406 pnlKpis: 3 thẻ số lấy đúng từ dòng bảng; pnlLockState", () => {
  const r = buildPnlReport({ period: parsePeriodKey("2026-10")!, filters: EMPTY_FILTERS, invoices: [{ amountExVat: 120 * M, revenueType: "REVENUE" }], expenses, plan: plan3 });
  const k = pnlKpis(r);
  assert.deepEqual(k.revenue.value, num(120 * M));
  assert.deepEqual(k.revenue.ofPlan, num(120));
  assert.deepEqual(k.ebitda.value, rowOf(r, "EBITDA").actual);
  assert.deepEqual(k.ebitda.ofRevenue, rowOf(r, "EBITDA").actualPct);
  assert.deepEqual(k.npat.value, rowOf(r, "NPAT").actual);
  // EBITDA = 120 − 40 − 2 − 12 − 28 = 38 → 31,67% DT.
  assert.ok(k.ebitda.ofRevenue.t === "num" && Math.abs(k.ebitda.ofRevenue.v - (38 / 120) * 100) < 1e-9);
  // Không có kế hoạch / doanh thu → N/A.
  const none = pnlKpis(buildPnlReport({ period: parsePeriodKey("2026-12")!, filters: EMPTY_FILTERS, invoices: [], expenses: [], plan: [] }));
  assert.deepEqual([none.revenue.ofPlan, none.ebitda.ofRevenue, none.npat.ofRevenue], [{ t: "na" }, { t: "na" }, { t: "na" }]);
  assert.equal(pnlLockState({ lockedMonths: 0, months: 1 }), "open");
  assert.equal(pnlLockState({ lockedMonths: 1, months: 1 }), "locked");
  assert.equal(pnlLockState({ lockedMonths: 2, months: 3 }), "partial");
  assert.equal(pnlLockState({ lockedMonths: 12, months: 12 }), "locked");
});

test("OGS-446: Payroll theo Cost Center — CC01 (delivery) → Chi phí trực tiếp; CC02–CC04 / thiếu CC → Chi phí nhân sự; Category khác không đổi", () => {
  assert.equal(DELIVERY_COST_CENTER, "CC01");
  assert.equal(pnlLineOfExpense({ hasContract: false, categoryId: "fincat_payroll", ccCode: "CC01" }), "COGS");
  assert.equal(pnlLineOfExpense({ hasContract: false, categoryId: "fincat_payroll", ccCode: " cc01 " }), "COGS");
  for (const cc of ["CC02", "CC03", "CC04", null]) assert.equal(pnlLineOfExpense({ hasContract: false, categoryId: "fincat_payroll", ccCode: cc }), "STAFF");
  assert.equal(pnlLineOfExpense({ hasContract: false, categoryId: "fincat_ga", ccCode: "CC01" }), "GA");
  assert.equal(pnlLineOfExpense({ hasContract: false, categoryId: "fincat_sales", ccCode: "CC01" }), "SALES");
  const a = actualsOf(
    [{ amountExVat: 1_000, revenueType: "REVENUE" }],
    [
      { amountExVat: 300, hasContract: false, ccCode: "CC01", categoryId: "fincat_payroll" },
      { amountExVat: 200, hasContract: false, ccCode: "CC02", categoryId: "fincat_payroll" },
      { amountExVat: 50, hasContract: false, ccCode: "CC04", categoryId: "fincat_payroll" },
      { amountExVat: 10, hasContract: false, ccCode: "CC03", categoryId: "fincat_ga" },
    ],
  );
  assert.deepEqual([a.cogs, a.staff, a.ga, a.expenseTotal], [300, 250, 10, 560]);
});

test("OGS-446: khoản chi vào P&L = không 'Không ghi P&L', Sub-category Ghi P&L, không phải tiền gửi TK 1281 (Sub-category hoặc Account override)", () => {
  const sub = (inPnl: boolean, accountCode: string) => ({ inPnl, accountCode });
  assert.equal(expenseInPnl({ excludeFromPnl: false, accountOverride: null, subCategory: null }), true);
  assert.equal(expenseInPnl({ excludeFromPnl: false, accountOverride: null, subCategory: sub(true, "334") }), true);
  assert.equal(expenseInPnl({ excludeFromPnl: true, accountOverride: null, subCategory: sub(true, "334") }), false);
  assert.equal(expenseInPnl({ excludeFromPnl: false, accountOverride: null, subCategory: sub(false, "3335") }), false);
  assert.equal(expenseInPnl({ excludeFromPnl: false, accountOverride: null, subCategory: sub(true, "1281") }), false);
  assert.equal(expenseInPnl({ excludeFromPnl: false, accountOverride: "1281", subCategory: null }), false);
});

test("OGS-446: chú thích dưới bảng P&L ghi đủ cách tính (Lương theo CC, CC01 trực tiếp, bỏ 3335 / 3331, tiền gửi không lên P&L) — VI + EN", () => {
  const vi = finMessages("vi").footNote;
  for (const s of ["Chi phí nhân sự lấy từ khoản chi", "CC01", "Chi phí trực tiếp", "3335", "3331", "Tiền gửi / đầu tư", "không lên P&L"]) assert.ok(vi.includes(s), s);
  const en = finMessages("en").footNote;
  for (const s of ["CC01", "Direct costs", "3335", "3331", "1281"]) assert.ok(en.includes(s), s);
});

test("OGS-448: chú thích dưới bảng P&L ghi nguồn lương = khoản chi Lương sheet 04 (không lấy file HR), lệch sheet 08 FO đã chấp nhận — VI + EN", () => {
  const vi = finMessages("vi").footNote;
  for (const s of ["bảng 04", "không lấy từ file lương HR", "bảng 08 FO", "đã được chấp nhận"]) assert.ok(vi.includes(s), s);
  const en = finMessages("en").footNote;
  for (const s of ["sheet 04", "not from the HR payroll file", "FO sheet 08", "accepted"]) assert.ok(en.includes(s), s);
});
