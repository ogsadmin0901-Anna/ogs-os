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
  pnlExportMatrix,
  pnlQuery,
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

test("periodKeyOfKind / periodChoices / periodLabel", () => {
  const p = parsePeriodKey("2026-11")!;
  assert.equal(periodKeyOfKind("quarter", p), "2026-Q4");
  assert.equal(periodKeyOfKind("year", p), "2026");
  assert.equal(periodKeyOfKind("month", parsePeriodKey("2026-Q2")!), "2026-04");
  const now = new Date("2026-12-10T03:00:00Z");
  const months = periodChoices("month", now);
  assert.equal(months[0], "2027-12");
  assert.ok(months.includes("2026-12") && months.includes("2024-01"));
  assert.deepEqual(periodChoices("year", now), ["2027", "2026", "2025", "2024"]);
  assert.equal(periodChoices("month", now, "2019-05")[0], "2019-05");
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
    { month, lineKey: "CC:CC01", amount: 0 },
    { month, lineKey: "CC:CC02", amount: 10 * M },
    { month, lineKey: "CC:CC04", amount: 20 * M },
  ]),
  { month: "2026-09", lineKey: "CC:CC03", amount: 5 * M },
  { month: "2026-11", lineKey: "CC:CC03", amount: 5 * M },
];

const expenses: PnlExpenseFact[] = [
  { amountExVat: 30 * M, hasContract: true, ccCode: "CC01" },
  { amountExVat: 10 * M, hasContract: true, ccCode: null }, // gắn HĐ, thiếu CC → vẫn vào Giá vốn
  { amountExVat: 12 * M, hasContract: false, ccCode: "CC02" },
  { amountExVat: 20 * M, hasContract: false, ccCode: "CC04" },
  { amountExVat: 5 * M, hasContract: false, ccCode: null }, // chưa phân loại
];

test("buildPnlReport: Doanh thu / Giá vốn / CC / Chưa phân loại / Lãi gộp / Biên / Lợi nhuận (tháng)", () => {
  const r = buildPnlReport({ period: parsePeriodKey("2026-10")!, filters: EMPTY_FILTERS, invoices: [{ amountExVat: 90 * M, revenueType: "REVENUE" }, { amountExVat: 40 * M, revenueType: "REVENUE" }], expenses, plan: plan3 });
  assert.deepEqual(r.rows.map((x) => x.key), ["REVENUE", "COGS", "GROSS", "MARGIN", "CC:CC01", "CC:CC02", "CC:CC03", "CC:CC04", "UNCLASSIFIED", "PROFIT"]);
  assert.deepEqual(rowOf(r, "REVENUE").actual, num(130 * M));
  assert.deepEqual(rowOf(r, "COGS").actual, num(40 * M));
  assert.deepEqual(rowOf(r, "GROSS").actual, num(90 * M));
  const margin = rowOf(r, "MARGIN").actual;
  assert.ok(margin.t === "num" && Math.abs(margin.v - (90 / 130) * 100) < 1e-9);
  assert.deepEqual(rowOf(r, "CC:CC01").actual, num(0)); // khoản CC01 gắn HĐ → Giá vốn, không vào dòng CC
  assert.deepEqual(rowOf(r, "CC:CC02").actual, num(12 * M));
  assert.deepEqual(rowOf(r, "UNCLASSIFIED").actual, num(5 * M));
  assert.deepEqual(rowOf(r, "PROFIT").actual, num((90 - 12 - 20 - 5) * M));
  // Tổng các dòng chi phí + Giá vốn = tổng khoản chi.
  assert.equal(r.actuals.expenseTotal, 77 * M);
  assert.equal(r.empty, false);

  // Kế hoạch T10: thiếu CC03 → dòng CC03 "Chưa có", % đạt + chênh lệch trống; Lợi nhuận KH "Chưa có"; Lãi gộp KH có.
  assert.deepEqual(rowOf(r, "CC:CC03").plan, { t: "missing" });
  assert.deepEqual(rowOf(r, "CC:CC03").pct, { t: "blank" });
  assert.deepEqual(rowOf(r, "CC:CC03").diff, { t: "blank" });
  assert.deepEqual(rowOf(r, "GROSS").plan, num(60 * M));
  assert.deepEqual(rowOf(r, "PROFIT").plan, { t: "missing" });
  // Doanh thu: chênh lệch + % đạt.
  assert.deepEqual(rowOf(r, "REVENUE").diff, num(30 * M));
  assert.deepEqual(rowOf(r, "REVENUE").pct, num(130));
  // KH = 0 → % đạt "—", chênh lệch vẫn tính.
  assert.deepEqual(rowOf(r, "CC:CC01").pct, { t: "na" });
  assert.deepEqual(rowOf(r, "CC:CC01").diff, num(0));
  // Chưa phân loại không có dòng KH → "—".
  assert.deepEqual(rowOf(r, "UNCLASSIFIED").plan, { t: "na" });
  // Biên gộp KH = 60 / 100.
  assert.deepEqual(rowOf(r, "MARGIN").plan, num(60));
});

test("buildPnlReport: tháng đủ Kế hoạch → Lợi nhuận KH = Lãi gộp − Σ CC", () => {
  const r = buildPnlReport({ period: parsePeriodKey("2026-09")!, filters: EMPTY_FILTERS, invoices: [], expenses: [], plan: plan3 });
  assert.deepEqual(rowOf(r, "PROFIT").plan, num((100 - 40 - 0 - 10 - 5 - 20) * M));
  assert.equal(r.empty, true);
  assert.deepEqual(rowOf(r, "REVENUE").actual, num(0)); // không có số → 0 ở Thực tế
  assert.deepEqual(rowOf(r, "MARGIN").actual, { t: "na" }); // DT = 0 → "—"
});

test("Kế hoạch quý / năm: cộng khi đủ mọi tháng, thiếu tháng nào → Chưa có", () => {
  const q = parsePeriodKey("2026-Q4")!; // T10–T12: T12 không có số
  assert.deepEqual(planOf("REVENUE", q.months, plan3), { t: "missing" });
  const q3 = parsePeriodKey("2026-Q3")!; // T7–T9: T7, T8 không có số
  assert.deepEqual(planOf("REVENUE", q3.months, plan3), { t: "missing" });
  assert.deepEqual(planOf("REVENUE", ["2026-09", "2026-10", "2026-11"], plan3), num(300 * M));
  assert.deepEqual(planOf("CC:CC03", ["2026-09", "2026-10", "2026-11"], plan3), { t: "missing" });
  const r = buildPnlReport({ period: q, filters: EMPTY_FILTERS, invoices: [{ amountExVat: 1, revenueType: "REVENUE" }], expenses: [], plan: plan3 });
  for (const row of r.rows) assert.notEqual(row.plan.t, "num", row.key);
});

test("Lọc khách / dự án / dịch vụ / kênh → Kế hoạch 'Chưa có' mọi dòng, % đạt trống", () => {
  const r = buildPnlReport({
    period: parsePeriodKey("2026-09")!,
    filters: { ...EMPTY_FILTERS, customerId: "c1" },
    invoices: [{ amountExVat: 50 * M, revenueType: "REVENUE" }],
    expenses: [{ amountExVat: 10 * M, hasContract: true, ccCode: "CC01" }],
    plan: plan3,
  });
  for (const row of r.rows) {
    assert.deepEqual(row.plan, { t: "missing" }, row.key);
    assert.deepEqual(row.pct, { t: "blank" }, row.key);
  }
  assert.deepEqual(rowOf(r, "COGS").actual, num(10 * M));
});

test("Lọc Cost Center → chỉ dòng chi phí của CC đó có số, dòng khác '—'", () => {
  const r = buildPnlReport({ period: parsePeriodKey("2026-10")!, filters: { ...EMPTY_FILTERS, cc: "CC02" }, invoices: [{ amountExVat: 90 * M, revenueType: "REVENUE" }], expenses, plan: plan3 });
  for (const row of r.rows) {
    if (row.key === "CC:CC02") {
      assert.deepEqual(row.actual, num(12 * M));
      assert.deepEqual(row.plan, num(10 * M));
      assert.deepEqual(row.pct, num(120));
    } else {
      assert.deepEqual([row.plan, row.actual, row.diff, row.pct], [{ t: "na" }, { t: "na" }, { t: "na" }, { t: "na" }], row.key);
    }
  }
});

test("variance / marginCell", () => {
  assert.deepEqual(variance({ t: "missing" }, num(5)), { diff: { t: "blank" }, pct: { t: "blank" } });
  assert.deepEqual(variance(num(0), num(5)), { diff: num(5), pct: { t: "na" } });
  assert.deepEqual(variance(num(10), num(5)), { diff: num(-5), pct: num(50) });
  assert.deepEqual(variance({ t: "na" }, num(5)), { diff: { t: "na" }, pct: { t: "na" } });
  assert.deepEqual(marginCell(num(10), num(0)), { t: "na" });
  assert.deepEqual(marginCell({ t: "missing" }, num(10)), { t: "missing" });
  assert.deepEqual(marginCell(num(-5), num(10)), num(-50));
});

test("checkTotals: khớp / lệch", () => {
  const r = buildPnlReport({ period: parsePeriodKey("2026-10")!, filters: EMPTY_FILTERS, invoices: [{ amountExVat: 130 * M, revenueType: "REVENUE" }], expenses, plan: [] });
  const ok = checkTotals(r.actuals, 130 * M, 77 * M);
  assert.equal(ok.revenue.ok && ok.expense.ok, true);
  const bad = checkTotals(r.actuals, 131 * M, 70 * M);
  assert.deepEqual([bad.revenue.ok, bad.revenue.diff, bad.expense.ok, bad.expense.diff], [false, -1 * M, false, 7 * M]);
});

test("OGS-182 AC2: hóa đơn Đặt cọc 100 triệu + Thu hộ (TK 3388) 50 triệu không cộng vào Doanh thu, Lãi gộp, Lợi nhuận", () => {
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
  assert.equal(checkTotals(r.actuals, 130 * M, 77 * M).revenue.ok, true);
  // Chỉ có Đặt cọc / Thu hộ → Doanh thu 0, kỳ vẫn có dữ liệu.
  const onlyDeposit = buildPnlReport({ period: parsePeriodKey("2026-10")!, filters: EMPTY_FILTERS, invoices: invoices.slice(1), expenses: [], plan: [] });
  assert.equal(onlyDeposit.actuals.revenue, 0);
  assert.equal(onlyDeposit.empty, false);
});

// ---------- Hiển thị / xuất ----------

test("formatCell: Chưa có / — / trống / tiền / % / điểm %", () => {
  assert.equal(formatCell({ t: "missing" }, "money", "vi", vi), "Chưa có");
  assert.equal(formatCell({ t: "missing" }, "money", "en", en), "Not set");
  assert.equal(formatCell({ t: "na" }, "money", "vi", vi), "—");
  assert.equal(formatCell({ t: "blank" }, "money", "vi", vi), "");
  assert.equal(formatCell(num(1234567), "money", "vi", vi), "1.234.567");
  assert.equal(formatCell(num(1234567), "money", "en", en), "1,234,567");
  assert.equal(formatCell(num(5000), "money", "vi", vi, { signed: true }), "+5.000");
  assert.equal(formatCell(num(-5000), "money", "vi", vi, { signed: true }), "-5.000");
  assert.equal(formatCell(num(69.2307), "percent", "vi", vi), "69,2%");
  assert.equal(formatCell(num(69.2307), "percent", "en", en), "69.2%");
  assert.equal(formatCell(num(9.2), "percent", "vi", vi, { signed: true, points: true }), "+9,2 điểm %");
});

test("pnlExportMatrix + toCsv: đúng dòng / cột đang hiện, số giữ dạng số, có BOM + CRLF", () => {
  const r = buildPnlReport({ period: parsePeriodKey("2026-10")!, filters: EMPTY_FILTERS, invoices: [{ amountExVat: 130 * M, revenueType: "REVENUE" }], expenses, plan: plan3 });
  const m = pnlExportMatrix(r, vi);
  assert.deepEqual(m[0], ["Chỉ tiêu", "Kế hoạch", "Thực tế", "Chênh lệch", "% đạt"]);
  assert.equal(m.length, r.rows.length + 1);
  assert.deepEqual(m[1], ["Doanh thu", 100 * M, 130 * M, 30 * M, 130]);
  const cc03 = m.find((row) => String(row[0]).startsWith("Chi phí CC03"))!;
  assert.deepEqual(cc03.slice(1), ["Chưa có", 0, "", ""]);
  const csv = toCsv(m);
  assert.ok(csv.startsWith("\uFEFFChỉ tiêu,Kế hoạch,Thực tế,Chênh lệch,% đạt\r\n"));
  assert.ok(csv.includes("\r\nDoanh thu,100000000,130000000,30000000,130\r\n"));
  assert.equal(toCsv([["a,b", '"q"', "=SUM(A1)", -5]]), '\uFEFF"a,b","""q""",\'=SUM(A1),-5\r\n');
  // Lọc CC → file cũng chỉ có số ở dòng CC đó.
  const fc = pnlExportMatrix(buildPnlReport({ period: parsePeriodKey("2026-10")!, filters: { ...EMPTY_FILTERS, cc: "CC04" }, invoices: [], expenses, plan: plan3 }), en);
  assert.deepEqual(fc[1], ["Revenue", "—", "—", "—", "—"]);
  assert.deepEqual(fc.find((row) => String(row[0]).startsWith("Costs CC04"))!.slice(1), [20 * M, 20 * M, 0, 100]);
  assert.equal(exportFileName("2026-Q4", "xlsx"), "bao-cao-dt-cp-ln_2026-Q4.xlsx");
});
