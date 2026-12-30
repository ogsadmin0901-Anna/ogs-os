// node:test — chạy: node --import tsx --test src/lib/ceo/ceo-clients-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { customerListCodec } from "@/lib/crm/customer-list-query";
import { ceoPeriodRange, parseCeoPeriodValue, type CeoPeriod } from "@/lib/ceo/ceo-period-model";
import { buildClientStats, grossAmount, type RadarCashItem } from "@/lib/ceo/radar-model";
import { buildClientCashflow, revenueOfDays, tiersOf, type CashflowExpenseFact, type CashflowInvoiceFact, type PlanView } from "@/lib/ceo/radar-plan-model";
import {
  EMPTY_CLIENT_FILTER,
  FILTER_NONE,
  buildClientPortfolio,
  buildPipeline,
  clientFilterOptions,
  clientStatusHref,
  contractEndOf,
  contributionSlices,
  dealPhaseOf,
  filterClientRows,
  firstSpaceId,
  moneySourceOf,
  barRatios,
  marginRatioOf,
  riskLevelOf,
  risksOf,
  searchClientRows,
  type ClientTableRow,
  type LegacyStatusItem,
  type PortfolioContractFact,
  type PortfolioCustomerFact,
  type PortfolioDealFact,
  type PortfolioMoneySource,
} from "@/lib/ceo/ceo-clients-model";

const TODAY = "2026-12-28";
const SPACES = [
  { id: "s2", createdAt: 2000 },
  { id: "s1", createdAt: 1000 },
];
const CATALOG: LegacyStatusItem[] = [
  { id: "st-pitch", spaceId: "s1", name: "Pitching" },
  { id: "st-deal", spaceId: "s1", name: "Dealing contract" },
  { id: "st-active", spaceId: "s1", name: "Active" },
  { id: "st-sign", spaceId: "s1", name: "Sign off" },
  { id: "st-pending", spaceId: "s1", name: "Pending" },
  { id: "st-cancel", spaceId: "s1", name: "Cancel" },
  { id: "x-active", spaceId: "s2", name: "Active" },
];
const period = (ky: string): CeoPeriod => parseCeoPeriodValue(ky, TODAY)!;
const rangeOf = (ky: string) => ceoPeriodRange(period(ky));

const cust = (id: string, status: string, o: Partial<PortfolioCustomerFact> = {}): PortfolioCustomerFact => ({
  id,
  spaceId: "s1",
  name: `Khách ${id}`,
  code: null,
  status,
  picId: null,
  picName: null,
  createdYmd: "2025-06-01",
  brands: [],
  ...o,
});

const build = (o: {
  customers: PortfolioCustomerFact[];
  money?: PortfolioMoneySource | null;
  canViewMoney?: boolean;
  deals?: PortfolioDealFact[];
  contracts?: PortfolioContractFact[] | null;
  ky?: string;
}) =>
  buildClientPortfolio({
    customers: o.customers,
    deals: o.deals ?? [],
    contracts: o.contracts === undefined ? [] : o.contracts,
    money: o.money === undefined ? null : o.money,
    canViewMoney: o.canViewMoney ?? true,
    catalog: CATALOG,
    spaces: SPACES,
    range: rangeOf(o.ky ?? "2026"),
    today: TODAY,
  });

const money = (rows: PortfolioMoneySource["rows"], o: Partial<PortfolioMoneySource> = {}): PortfolioMoneySource => ({
  totalRevenue: rows.reduce((s, r) => s + r.recognized, 0),
  rows,
  tiers: {},
  overdueCustomerIds: [],
  ...o,
});

// ---------- AC1: khớp Revenue Actual Tab 1 ở nhiều kỳ ----------

/** Hoá đơn giả (tiền trước VAT có số lẻ để tạo lệch làm tròn VAT giữa khối D và E). */
const INVOICES: { customerId: string | null; issueDate: string; amountExVat: number; vatRate: number; revenueType: string }[] = [
  { customerId: "k1", issueDate: "2026-01-15", amountExVat: 100_000_000.4, vatRate: 8, revenueType: "REVENUE" },
  { customerId: "k1", issueDate: "2026-03-10", amountExVat: 50_000_000.3, vatRate: 8, revenueType: "REVENUE" },
  { customerId: "k1", issueDate: "2026-03-11", amountExVat: 20_000_000.3, vatRate: 8, revenueType: "REVENUE" },
  { customerId: "k2", issueDate: "2026-04-02", amountExVat: 80_000_000.45, vatRate: 10, revenueType: "REVENUE" },
  { customerId: "k2", issueDate: "2026-05-20", amountExVat: 33_333_333.33, vatRate: 10, revenueType: "REVENUE" },
  { customerId: "k3", issueDate: "2026-06-30", amountExVat: 12_345_678.9, vatRate: 0, revenueType: "REVENUE" },
  { customerId: null, issueDate: "2026-03-05", amountExVat: 7_000_000.5, vatRate: 10, revenueType: "REVENUE" },
  { customerId: "k4", issueDate: "2026-11-30", amountExVat: 41_000_000.35, vatRate: 8, revenueType: "REVENUE" },
  { customerId: "k1", issueDate: "2026-03-12", amountExVat: 9_000_000, vatRate: 10, revenueType: "DEPOSIT" }, // không phải doanh thu
  { customerId: "k2", issueDate: "2027-01-05", amountExVat: 60_000_000, vatRate: 8, revenueType: "REVENUE" },
];
const EXPENSES: CashflowExpenseFact[] = [
  { customerId: "k1", customerName: "Khách k1", date: "2026-03-15", gross: 30_000_000, paid: 30_000_000 },
  { customerId: "k2", customerName: "Khách k2", date: "2026-04-15", gross: 200_000_000, paid: 0 },
];
const ITEMS: RadarCashItem[] = [
  { customerId: "k1", customerName: "Khách k1", kind: "SERVICE", status: "RECEIVED", amount: 120_000_000, date: "2026-03-20", dueDate: null },
  { customerId: "k2", customerName: "Khách k2", kind: "SERVICE", status: "EXPECTED", amount: 60_000_000, date: "2026-04-25", dueDate: "2026-04-25" },
];

/** Dựng PlanView như radar-server.ts: khối D = loadPlanActuals (groupBy ngày + VAT% → revenueOfDays), khối E = loadClientCashflow. */
function tab1(ky: string): PlanView {
  const p = period(ky);
  const r = ceoPeriodRange(p);
  const inRange = INVOICES.filter((i) => i.issueDate >= r.from && i.issueDate <= r.to);
  const groups = new Map<string, { date: string; vatRate: number; amountExVat: number }>();
  for (const i of inRange.filter((x) => x.revenueType === "REVENUE")) {
    const k = `${i.issueDate}|${i.vatRate}`;
    const g = groups.get(k) ?? { date: i.issueDate, vatRate: i.vatRate, amountExVat: 0 };
    g.amountExVat += i.amountExVat;
    groups.set(k, g);
  }
  const d = revenueOfDays([...groups.values()]);
  const invoices: CashflowInvoiceFact[] = inRange.map((i) => ({
    customerId: i.customerId,
    customerName: i.customerId ? `Khách ${i.customerId}` : null,
    revenueType: i.revenueType,
    issueDate: i.issueDate,
    gross: grossAmount(i.amountExVat, i.vatRate),
  }));
  const clients = buildClientStats(ITEMS, p, { A: 100_000_000, B: 50_000_000 });
  const cashflow = buildClientCashflow({ period: p, invoices, expenses: EXPENSES, cashItems: ITEMS, brands: {}, tiers: tiersOf({ ...clients }) });
  return { actuals: { revenue: d.total }, cashflow, radar: { clients } } as unknown as PlanView;
}

const CUSTOMERS = [
  cust("k1", "ACTIVE", { picId: "u1", picName: "An", brands: ["Nhãn X", "Nhãn Y"] }),
  cust("k2", "PAUSED", { picId: "u2", picName: "Bình", brands: ["Nhãn Z"] }),
  cust("k3", "ACTIVE", { picId: "u1", picName: "An" }),
  cust("k5", "PITCHING"),
];

test("AC1: tổng doanh thu của tab (gồm «Chưa gắn khách») = Revenue Actual Tab 1 ở mọi kỳ — kể cả lệch làm tròn VAT, khách ngoài CRM", () => {
  for (const ky of ["2026", "2026-q1", "2026-q2", "2026-03", "2026-11", "2026-ytd", "2027", "2027-ytd"]) {
    const plan = tab1(ky);
    const p = build({ customers: CUSTOMERS, money: moneySourceOf(plan, []), ky });
    const actual = plan.actuals!.revenue;
    assert.equal(p.totalRevenue, actual, ky);
    const statusSum = p.status.rows.reduce((s, r) => s + (r.revenue ?? 0), 0) + (p.unassignedRevenue ?? 0);
    assert.equal(Math.round(statusSum * 100), Math.round(actual * 100), `${ky}: bảng trạng thái + Chưa gắn khách`);
    const tableSum = p.table.reduce((s, r) => s + (r.revenue ?? 0), 0) + (p.unassignedRevenue ?? 0);
    assert.equal(Math.round(tableSum * 100), Math.round(actual * 100), `${ky}: bảng khách + Chưa gắn khách`);
    for (const chart of [p.charts.byClient, p.charts.byPic, p.charts.byTier]) {
      assert.equal(Math.round(chart.reduce((s, x) => s + x.amount, 0) * 100), Math.round(actual * 100), `${ky}: biểu đồ cộng = tổng`);
    }
    // Doanh thu từng khách = Doanh thu ghi nhận của khối E Client Cashflow.
    for (const r of p.table) {
      const e = plan.cashflow!.rows.find((x) => x.customerId === r.id);
      assert.equal(r.revenue, e ? e.recognized : null, `${ky}: ${r.id}`);
    }
  }
  // Kỳ có hoá đơn số lẻ: lệch làm tròn dồn vào «Chưa gắn khách» (k4 không có trong CRM cũng vào đây).
  const q1 = build({ customers: CUSTOMERS, money: moneySourceOf(tab1("2026-q1"), []), ky: "2026-q1" });
  assert.ok(q1.unassignedRevenue !== null && q1.unassignedRevenue > 7_000_000, "hoá đơn chưa gắn khách");
  const nov = build({ customers: CUSTOMERS, money: moneySourceOf(tab1("2026-11"), []), ky: "2026-11" });
  assert.equal(nov.unassignedRevenue, nov.totalRevenue, "khách k4 không có trong CRM → Chưa gắn khách");
});

test("AC1 / Mục 9: kỳ chưa tới (2027 YTD) → mọi số 0 / trống, không lỗi", () => {
  const p = build({ customers: CUSTOMERS, money: moneySourceOf(tab1("2027-ytd"), []), ky: "2027-ytd", deals: [{ workStatus: "TODO", stageName: "Pitching", stagePhase: "LEAD", value: 5 }] });
  assert.equal(p.period.empty, true);
  assert.equal(p.totalRevenue, 0);
  assert.deepEqual([p.kpis.active, p.kpis.newClients, p.kpis.pipeline.count, p.kpis.pipeline.value, p.kpis.top5Share], [0, 0, 0, 0, null]);
  assert.deepEqual(p.charts.byClient, []);
  assert.ok(p.table.every((r) => r.revenue === null));
});

test("Mục 9: khối D hoặc E của Tab 1 báo lỗi → không có số tiền («Chưa có dữ liệu»), tab vẫn dựng", () => {
  const plan = tab1("2026");
  assert.equal(moneySourceOf({ ...plan, actuals: null }, []), null);
  assert.equal(moneySourceOf({ ...plan, cashflow: null }, []), null);
  const p = build({ customers: CUSTOMERS, money: null });
  assert.equal(p.money, "error");
  assert.equal(p.totalRevenue, null);
  assert.ok(p.table.every((r) => r.revenue === null && r.margin === null && r.tier === null));
  assert.equal(p.kpis.top5Share, null);
  assert.equal(p.status.total.count, 4, "vẫn có số khách");
});

// ---------- AC2: nhiều nhãn chỉ 1 dòng ----------

test("AC2: khách nhiều nhãn (và id trùng) chỉ 1 dòng, doanh thu tính 1 lần ở bảng và biểu đồ", () => {
  const dup = [...CUSTOMERS, cust("k1", "ACTIVE", { brands: ["Nhãn X"] })];
  const p = build({ customers: dup, money: money([{ customerId: "k1", recognized: 300, totalOut: 100 }, { customerId: null, recognized: 50, totalOut: 0 }]) });
  assert.equal(p.table.filter((r) => r.id === "k1").length, 1);
  const k1 = p.table.find((r) => r.id === "k1")!;
  assert.deepEqual(k1.brands, ["Nhãn X", "Nhãn Y"]);
  assert.equal(k1.revenue, 300);
  assert.equal(k1.margin, 200, "Margin = doanh thu − chi phí gắn hợp đồng");
  assert.equal(p.charts.byClient.filter((s) => s.key === "k1").length, 1);
  assert.equal(p.charts.byClient.find((s) => s.key === "k1")!.amount, 300);
  assert.equal(p.status.total.count, 4);
  assert.equal(p.totalRevenue, 350);
});

// ---------- AC3: link hồ sơ CRM ----------

test("AC3: mỗi dòng mở đúng hồ sơ CRM của khách (space của khách)", () => {
  const p = build({ customers: [cust("k1", "ACTIVE", { spaceId: "s2" }), cust("k 2", "ACTIVE")] });
  // OGS-356: link thẳng Client 360 (không qua chuyển hướng của link cũ /customers/<id>).
  assert.equal(p.table.find((r) => r.id === "k1")!.href, "/spaces/s2/customers?tab=client&customer=k1");
  assert.equal(p.table.find((r) => r.id === "k 2")!.href, "/spaces/s1/customers?tab=client&customer=k+2");
});

// ---------- AC4: lọc ----------

test("AC4: lọc Brand / PIC / Tier / Status — chỉ còn khách khớp MỌI điều kiện; «chưa có» lọc được", () => {
  const p = build({
    customers: CUSTOMERS,
    money: money([{ customerId: "k1", recognized: 500, totalOut: 0 }, { customerId: "k2", recognized: 100, totalOut: 0 }], { tiers: { k1: "A", k2: "C" } }),
  });
  const ids = (f: Partial<typeof EMPTY_CLIENT_FILTER>) => filterClientRows(p.table, { ...EMPTY_CLIENT_FILTER, ...f }).map((r) => r.id).sort();
  assert.deepEqual(ids({}), ["k1", "k2", "k3", "k5"]);
  assert.deepEqual(ids({ brand: "Nhãn Y" }), ["k1"]);
  assert.deepEqual(ids({ brand: FILTER_NONE }), ["k3", "k5"]);
  assert.deepEqual(ids({ pic: "u1" }), ["k1", "k3"]);
  assert.deepEqual(ids({ pic: FILTER_NONE }), ["k5"]);
  assert.deepEqual(ids({ tier: "A" }), ["k1"]);
  assert.deepEqual(ids({ tier: FILTER_NONE }), ["k3", "k5"]);
  assert.deepEqual(ids({ status: "ACTIVE" }), ["k1", "k3"]);
  assert.deepEqual(ids({ status: "ACTIVE", pic: "u1", brand: "Nhãn X" }), ["k1"]);
  assert.deepEqual(ids({ status: "PAUSED", pic: "u1" }), []);
  const o = clientFilterOptions(p.table);
  assert.deepEqual(o.brands, ["Nhãn X", "Nhãn Y", "Nhãn Z"]);
  assert.deepEqual(o.pics, [{ id: "u1", name: "An" }, { id: "u2", name: "Bình" }]);
  assert.equal(o.noBrand, true);
  assert.equal(o.noPic, true);
});

// ---------- AC5: thẻ KPI ----------

test("AC5 / Mục 6: KPI Active, Khách mới, Pipeline, Tập trung Top 5 («—» khi tổng = 0)", () => {
  const customers = [
    ...CUSTOMERS,
    cust("k6", "ACTIVE", { createdYmd: "2026-03-01" }),
    cust("k7", "ACTIVE", { createdYmd: "2026-12-28" }),
    cust("k8", "INACTIVE"),
  ];
  const rows = ["k1", "k2", "k3", "k5", "k6", "k7"].map((id, i) => ({ customerId: id, recognized: (i + 1) * 100, totalOut: 0 }));
  const p = build({ customers, money: money([...rows, { customerId: null, recognized: 900, totalOut: 0 }]) });
  assert.equal(p.kpis.active, 4);
  assert.equal(p.kpis.newClients, 2);
  // Top 5 = 600 + 500 + 400 + 300 + 200 (không tính «Chưa gắn khách» 900) ÷ tổng 3000.
  assert.equal(p.kpis.top5Share, 2000 / 3000);
  assert.equal(build({ customers, money: money([]) }).kpis.top5Share, null, "tổng 0 → —");
  assert.equal(build({ customers, ky: "2026-q1" }).kpis.newClients, 1, "Khách mới theo kỳ");
});

test("Mục 8: không có finance.view → không số tiền nào (Revenue, Margin, Tier, Pipeline, Top 5, nợ quá hạn), vẫn có số khách", () => {
  const p = build({
    customers: CUSTOMERS,
    canViewMoney: false,
    money: money([{ customerId: "k1", recognized: 500, totalOut: 0 }], { overdueCustomerIds: ["k1"] }),
    deals: [{ workStatus: "TODO", stageName: "Pitching", stagePhase: "LEAD", value: 1000 }],
  });
  assert.equal(p.money, "noPermission");
  assert.equal(p.totalRevenue, null);
  assert.equal(p.kpis.pipeline.value, null);
  assert.equal(p.kpis.pipeline.count, 1);
  assert.ok(p.charts.pipeline.every((x) => x.value === null));
  assert.ok(p.table.every((r) => r.revenue === null && r.tier === null && !r.risks.includes("overdue")));
  assert.ok(p.status.rows.every((r) => r.revenue === null));
  assert.equal(p.status.total.count, 4);
});

// ---------- Pipeline ----------

test("Pipeline: gộp 4 pha Lead / Qualified / Won / Lost; KPI = Deal chưa Thắng / Thua, không trọng số", () => {
  const deals: PortfolioDealFact[] = [
    { workStatus: "TODO", stageName: "Pitching", stagePhase: "LEAD", value: 100 },
    { workStatus: "IN_PROGRESS", stageName: "Dealing contract", stagePhase: "QUALIFIED", value: 200 },
    { workStatus: "TODO", stageName: "Pending", stagePhase: "LEAD", value: 50 }, // tên chuẩn → Qualified
    { workStatus: "TODO", stageName: "Sign off", stagePhase: "WON", value: 400 },
    { workStatus: "TODO", stageName: "Cancel", stagePhase: "LOST", value: 30 },
    { workStatus: "TODO", stageName: "Đàm phán giá", stagePhase: "QUALIFIED", value: 70 }, // stage tự thêm
    { workStatus: "TODO", stageName: null, stagePhase: null, value: null }, // chưa có stage → Lead
    { workStatus: "CANCELLED", stageName: "Pitching", stagePhase: "LEAD", value: 999 }, // Deal Hủy
    { workStatus: "DONE", stageName: "Pitching", stagePhase: "LEAD", value: 888 }, // việc đóng, stage mở
    { workStatus: "TODO", stageName: "Thua giá", stagePhase: null, value: 5 }, // stage cũ không pha → Lost theo tên
  ];
  assert.equal(dealPhaseOf(deals[2]), "QUALIFIED");
  assert.equal(dealPhaseOf(deals[7]), null);
  assert.equal(dealPhaseOf(deals[8]), null);
  assert.equal(dealPhaseOf(deals[9]), "LOST");
  assert.deepEqual(buildPipeline(deals, true), [
    { phase: "LEAD", count: 2, value: 100 },
    { phase: "QUALIFIED", count: 3, value: 320 },
    { phase: "WON", count: 1, value: 400 },
    { phase: "LOST", count: 2, value: 35 },
  ]);
  const p = build({ customers: [], deals });
  assert.deepEqual(p.kpis.pipeline, { count: 5, value: 420 });
});

// ---------- HĐ hết hạn / Risk ----------

test("HĐ hết hạn = ngày kết thúc gần nhất của HĐ còn hiệu lực; Risk: nợ quá hạn, HĐ hết hạn ≤ 30 ngày, Tạm hoãn", () => {
  const contracts: PortfolioContractFact[] = [
    { customerId: "k1", status: "Đang thực hiện", endYmd: "2027-03-01" },
    { customerId: "k1", status: "Đã ký", endYmd: "2027-01-20" },
    { customerId: "k1", status: "Hủy", endYmd: "2027-01-01" }, // không còn hiệu lực
    { customerId: "k1", status: "Đã ký", endYmd: "2026-12-01" }, // đã qua
    { customerId: "k3", status: "Đang nghiệm thu", endYmd: "2027-06-30" },
    { customerId: "k5", status: "Đang review HD", endYmd: "2027-01-05" }, // chưa ký
  ];
  const ends = contractEndOf(contracts, TODAY);
  assert.equal(ends.get("k1"), "2027-01-20");
  assert.equal(ends.get("k3"), "2027-06-30");
  assert.equal(ends.has("k5"), false);
  assert.deepEqual(risksOf({ status: "ACTIVE", contractEnd: "2027-01-27", overdue: false, today: TODAY }), ["expiring"], "đúng 30 ngày");
  assert.deepEqual(risksOf({ status: "ACTIVE", contractEnd: "2027-01-28", overdue: false, today: TODAY }), []);
  assert.deepEqual(risksOf({ status: "PAUSED", contractEnd: null, overdue: true, today: TODAY }), ["overdue", "paused"]);
  const p = build({ customers: CUSTOMERS, contracts, money: money([], { overdueCustomerIds: ["k3"] }) });
  const row = (id: string) => p.table.find((r) => r.id === id)!;
  assert.deepEqual(row("k1").risks, ["expiring"]);
  assert.deepEqual(row("k2").risks, ["paused"]);
  assert.deepEqual(row("k3").risks, ["overdue"]);
  assert.equal(row("k5").contractEnd, null);
  assert.equal(build({ customers: CUSTOMERS, contracts: null }).contractsError, true);
  assert.deepEqual(p.riskUnchecked, [], "đủ dữ liệu → xét đủ 3 điều");
});

test("Risk chưa xét được (không quyền tiền / Finance lỗi / không đọc được nợ / hợp đồng lỗi) → không hiện «Thấp»", () => {
  const contracts = [{ customerId: "k1", status: "Đã ký", endYmd: "2027-06-30" }];
  assert.deepEqual(build({ customers: CUSTOMERS, contracts, canViewMoney: false }).riskUnchecked, ["overdue"], "không quyền tiền");
  assert.deepEqual(build({ customers: CUSTOMERS, contracts, money: null }).riskUnchecked, ["overdue"], "Finance lỗi");
  assert.deepEqual(build({ customers: CUSTOMERS, contracts, money: money([], { overdueCustomerIds: null }) }).riskUnchecked, ["overdue"], "không đọc được nợ quá hạn");
  assert.deepEqual(build({ customers: CUSTOMERS, contracts: null, money: money([]) }).riskUnchecked, ["expiring"], "hợp đồng lỗi");
  assert.deepEqual(build({ customers: CUSTOMERS, contracts: null, money: null }).riskUnchecked, ["overdue", "expiring"]);
  assert.equal(riskLevelOf([], ["overdue"]), "unknown");
  assert.equal(riskLevelOf([], ["expiring"]), "unknown");
  assert.equal(riskLevelOf(["paused"], ["overdue"]), "medium", "có cờ thì vẫn theo cờ, ghi thêm «chưa xét»");
  assert.equal(riskLevelOf([], []), "low");
});

// ---------- Biểu đồ ----------

test("Biểu đồ: Top 5 kèm %, phần còn lại «Khác», «Chưa gắn khách» riêng; PIC / Tier gộp đúng; tổng 0 → % null", () => {
  const items = ["a", "b", "c", "d", "e", "f", "g"].map((k, i) => ({ key: k, kind: "item" as const, label: k, amount: (7 - i) * 10 }));
  const s = contributionSlices(items, 20, 300);
  assert.deepEqual(s.map((x) => x.key), ["a", "b", "c", "d", "e", "__other__", "__unassigned__"]);
  assert.equal(s[5].amount, 20 + 10);
  assert.equal(s[0].ratio, 70 / 300);
  assert.ok(contributionSlices(items, 0, 0).every((x) => x.ratio === null));
  const p = build({
    customers: CUSTOMERS,
    money: money([{ customerId: "k1", recognized: 500, totalOut: 0 }, { customerId: "k3", recognized: 100, totalOut: 0 }, { customerId: "k5", recognized: 50, totalOut: 0 }], { tiers: { k1: "A" } }),
  });
  assert.deepEqual(p.charts.byPic.map((x) => [x.kind, x.label, x.amount]), [["item", "An", 600], ["noPic", null, 50]]);
  assert.deepEqual(p.charts.byTier.map((x) => [x.key, x.amount]), [["A", 500], ["__none__", 150]]);
});

// ---------- Bảng 5 trạng thái ----------

test("Bảng trạng thái: đủ 6 dòng (OGS-356 thêm Đang đàm phán HĐ), «Chưa có trạng thái» khi n > 0; link danh sách khách đã lọc", () => {
  const p = build({ customers: [...CUSTOMERS, cust("k9", "LEGACY")], money: money([{ customerId: "k1", recognized: 300, totalOut: 0 }]) });
  assert.deepEqual(p.status.rows.map((r) => r.key), ["PITCHING", "NEGOTIATING", "ACTIVE", "PAUSED", "INACTIVE", "CANCELLED", "none"]);
  assert.deepEqual(p.status.rows.map((r) => r.count), [1, 0, 2, 1, 0, 0, 1]);
  assert.equal(p.status.rows[2].revenue, 300);
  assert.equal(p.status.rows.at(-1)!.href, null);
  assert.equal(firstSpaceId(SPACES), "s1");
  const href = (key: string) => p.status.rows.find((r) => r.key === key)?.href ?? null;
  assert.equal(href("ACTIVE"), "/spaces/s1/customers?st=st-active,st-sign");
  assert.equal(href("PITCHING"), "/spaces/s1/customers?st=st-pitch,st-deal,none");
  assert.equal(href("INACTIVE"), null);
  // Khách "Dealing contract" cũ vẫn tính Đang chào dịch vụ — không mục cũ nào ánh xạ sang Đang đàm phán HĐ.
  assert.equal(href("NEGOTIATING"), null);
  const codec = customerListCodec({ showSales: false, picIds: new Set(), sourceIds: new Set(), statusIds: new Set(CATALOG.map((c) => c.id)) });
  assert.deepEqual(codec.parse(new URLSearchParams("st=st-active,st-sign")).status, ["st-active", "st-sign"]);
  assert.equal(clientStatusHref("CANCELLED", "s2", CATALOG), null);
});

// ---------- Giao diện theo mockup (Anna 28/12) ----------

test("Mockup: pill Risk Thấp / Vừa / Cao theo lý do; Margin %; thanh ngang theo mục lớn nhất", () => {
  assert.equal(riskLevelOf([]), "low");
  assert.equal(riskLevelOf(["expiring"]), "medium");
  assert.equal(riskLevelOf(["paused"]), "medium");
  assert.equal(riskLevelOf(["overdue"]), "high");
  assert.equal(riskLevelOf(["expiring", "paused"]), "high");
  assert.equal(marginRatioOf(200, 50), 0.25);
  assert.equal(marginRatioOf(200, -50), -0.25);
  assert.equal(marginRatioOf(0, 0), null);
  assert.equal(marginRatioOf(null, null), null);
  assert.deepEqual(barRatios([500, 250, 0]), [1, 0.5, 0]);
  assert.deepEqual(barRatios([]), []);
  assert.deepEqual(barRatios([0, 0]), [0, 0]);
});

test("Mockup: ô «Tìm client, brand, PIC» khớp tên / mã / nhãn / PIC, bỏ dấu, không phân biệt hoa thường", () => {
  const base = { spaceId: "s1", href: "", picId: null, status: "ACTIVE" as const, tier: null, revenue: null, margin: null, contractEnd: null, risks: [] };
  const rows: ClientTableRow[] = [
    { ...base, id: "a", name: "Công ty Đông Á", code: "DA01", brands: ["Sữa Tươi"], picName: "Lan" },
    { ...base, id: "b", name: "Beta", code: null, brands: [], picName: "Đức Minh" },
  ];
  assert.deepEqual(searchClientRows(rows, "dong a").map((r) => r.id), ["a"]);
  assert.deepEqual(searchClientRows(rows, "da01").map((r) => r.id), ["a"]);
  assert.deepEqual(searchClientRows(rows, "sua").map((r) => r.id), ["a"]);
  assert.deepEqual(searchClientRows(rows, "duc").map((r) => r.id), ["b"]);
  assert.deepEqual(searchClientRows(rows, "  ").map((r) => r.id), ["a", "b"]);
  assert.deepEqual(searchClientRows(rows, "zzz"), []);
});

// ---------- Nối dây ----------

test("Không viết luật doanh thu thứ hai: máy chủ lấy số từ Tab 1; trang nối kỳ chung (AC6) + Suspense theo kỳ + finance.view", () => {
  const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
  const server = read("src/lib/ceo/ceo-clients-server.ts");
  assert.match(server, /loadPlanViewWithOverdue\(session, period\)/);
  assert.doesNotMatch(server, /finInvoice|amountExVat|revenueType/, "không tự đọc hoá đơn");
  assert.match(server, /canViewMoney \? soft\(/, "chỉ đọc tiền khi có finance.view");
  const radar = read("src/lib/ceo/radar-server.ts");
  const fn = radar.slice(radar.indexOf("export async function loadPlanViewWithOverdue"));
  assert.match(fn.split("\n").slice(1, 6).join("\n"), /\{\n\s*await assertCeoRadar\(session\);/);
  const page = read("src/app/(dashboard)/ceo/page.tsx");
  // OGS-380: phần đầu chung (Kỳ báo cáo + Làm mới) vẽ ngay ngoài Suspense — Kỳ chỉ hiện 1 lần, phần số tải sau.
  const clientsAt = page.indexOf('if (tab === "clients")');
  const block = page.slice(clientsAt, page.indexOf("\n  }\n", clientsAt));
  assert.ok(block.indexOf('hero("clients", t("hero.tieuDe"), t("hero.moTa"))') > 0);
  assert.ok(block.indexOf('hero("clients"') < block.indexOf("<Suspense"), "phần đầu trước Suspense");
  const view = read("src/components/ceo/ceo-clients-view.tsx");
  assert.doesNotMatch(view, /function Hero|data-ceo-clients-hero|kyBaoCao|kyLabel|CeoRefreshButton/, "không còn phần đầu cũ / dòng Kỳ lặp");
  assert.match(page, /<Suspense key=\{shell\.period\} fallback=\{<CeoClientsSkeleton/);
  assert.match(page, /<CeoClientsTab session=\{session\} period=\{period\} today=\{today\} canViewMoney=\{finance\.canView\}/);
});
