// node:test — chạy: npx tsx --test src/lib/ceo/radar-model.test.ts
// CEO Radar (OGS-303): kỳ, target, Performance (Đã thu / Dự thu / Cọc), Actual Client + Tier, khách theo tháng, công thức kịch bản
// (4 ô tóm tắt), lưu có phiên bản / bấm 2 lần, luật quyền (CEO qua, Admin bị chặn). Toàn bộ số là SỐ GIẢ.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_RADAR_SETTINGS,
  DEFAULT_SCENARIO_INPUTS,
  buildClientStats,
  buildMonthly,
  buildPerformance,
  computeScenario,
  decideSave,
  grossAmount,
  insuranceOf,
  outstandingOf,
  parseRadarPeriod,
  periodRange,
  periodTarget,
  placeExpectedDate,
  radarAccessAllowed,
  radarScenarioInputsSchema,
  radarSettingsSaveSchema,
  settingsFromRow,
  tierOf,
  type RadarCashItem,
  type RadarPeriod,
  type RadarScenarioInputs,
} from "./radar-model";
import { DEFAULT_ROLE_GRANTS, EXPLICIT_ONLY_PERMISSIONS } from "@/lib/rbac/catalog";
import { hasPermission, type UserGrants } from "@/lib/rbac/permission-model";
import { isSystemCeo } from "@/lib/data-hub/data-hub-ceo-model";

const TODAY = "2026-12-27";
const P = (mode: RadarPeriod["mode"], year: 2026 | 2027 = 2026, extra: Partial<RadarPeriod> = {}): RadarPeriod => ({
  mode,
  year,
  quarter: 1,
  month: 1,
  asOf: TODAY,
  ...extra,
});
const item = (over: Partial<RadarCashItem>): RadarCashItem => ({
  customerId: "c1",
  customerName: "Khách 1",
  kind: "SERVICE",
  status: "RECEIVED",
  amount: 1_000_000,
  date: "2026-03-10",
  dueDate: null,
  ...over,
});
const targets = { "2027": 17_000_000_000 };

// ---------- Kỳ / target ----------

test("OGS-337 parseRadarPeriod: đọc ?ky= của bộ chọn kỳ chung; thiếu / lạ / năm ngoài 2026–2027 → Năm của hôm nay", () => {
  assert.deepEqual(parseRadarPeriod({}, TODAY), { mode: "year", year: 2026, quarter: 4, month: 12, asOf: TODAY });
  assert.equal(parseRadarPeriod({ ky: "x" }, TODAY).mode, "year");
  assert.equal(parseRadarPeriod({ ky: "2030" }, TODAY).year, 2026);
  // Tham số cũ của bộ chọn riêng (?mode=range) không còn tác dụng.
  assert.equal(parseRadarPeriod({ mode: "range" }, TODAY).mode, "year");
  assert.deepEqual(parseRadarPeriod({ ky: "2027-q2" }, TODAY), { mode: "quarter", year: 2027, quarter: 2, month: 4, asOf: TODAY });
  assert.equal(parseRadarPeriod({ ky: "2026-13" }, TODAY).mode, "year");
  assert.equal(parseRadarPeriod({ ky: "2026-ytd" }, TODAY).mode, "ytd");
});

test("periodRange: năm / quý / tháng / YTD (01/01 → hôm nay; năm chưa tới → rỗng)", () => {
  assert.deepEqual(periodRange(P("year", 2027)).from, "2027-01-01");
  assert.equal(periodRange(P("year", 2027)).to, "2027-12-31");
  const q = periodRange(P("quarter", 2026, { quarter: 1 }));
  assert.deepEqual([q.from, q.to, q.months], ["2026-01-01", "2026-03-31", ["2026-01", "2026-02", "2026-03"]]);
  assert.equal(periodRange(P("month", 2026, { month: 2 })).to, "2026-02-28");
  const ytd = periodRange(P("ytd", 2026));
  assert.deepEqual([ytd.from, ytd.to, ytd.months.length], ["2026-01-01", TODAY, 12]);
  assert.deepEqual(periodRange(P("ytd", 2027)).months, []);
});

test("periodTarget: quý ÷ 4; tháng ÷ 12; YTD = target × số tháng đã qua ÷ 12, năm chưa tới → null; chưa đặt → null", () => {
  assert.equal(periodTarget(P("year", 2027), targets), 17_000_000_000);
  assert.equal(periodTarget(P("quarter", 2027), targets), 4_250_000_000);
  assert.equal(periodTarget(P("month", 2027), { "2027": 12_000_000 }), 1_000_000);
  assert.equal(periodTarget(P("year", 2026), targets), null);
  assert.equal(periodTarget(P("ytd", 2026, { asOf: "2026-03-15" }), { "2026": 12_000_000 }), 3_000_000);
  assert.equal(periodTarget(P("ytd", 2027), targets), null);
});

// ---------- Tiền ----------

test("tiền gồm VAT, PIT = trước VAT + VAT (PIT không trừ); còn phải thu không âm", () => {
  assert.equal(grossAmount(10_000_000, 10), 11_000_000);
  assert.equal(grossAmount(10_000_000, 0), 10_000_000);
  assert.equal(outstandingOf(10_000_000, 10, 4_000_000), 7_000_000);
  assert.equal(outstandingOf(10_000_000, 10, 12_000_000), 0);
});

test("placeExpectedDate: có hạn trong tương lai → hạn; quá hạn / chưa có hạn → hôm nay", () => {
  assert.equal(placeExpectedDate("2027-02-01", TODAY), "2027-02-01");
  assert.equal(placeExpectedDate("2026-10-01", TODAY), TODAY);
  assert.equal(placeExpectedDate(null, TODAY), TODAY);
});

// ---------- AC2: Performance ----------

const ITEMS: RadarCashItem[] = [
  // Đã thu = Σ chặng về OGS trong kỳ (Dịch vụ + Cọc).
  item({ status: "RECEIVED", amount: 100_000_000, date: "2026-03-10" }),
  item({ status: "RECEIVED", amount: 50_000_000, date: "2026-11-05", kind: "DEPOSIT", customerId: "c3", customerName: "Khách 3" }),
  // Dự thu Dịch vụ (AR): có hạn trong tương lai (2027), quá hạn (đặt về hôm nay), chưa có hạn (đặt về hôm nay, cột riêng).
  item({ status: "EXPECTED", amount: 30_000_000, date: "2027-02-01", dueDate: "2027-02-01", customerId: "c2", customerName: "Khách 2" }),
  item({ status: "EXPECTED", amount: 20_000_000, date: TODAY, dueDate: "2026-11-20" }),
  item({ status: "EXPECTED", amount: 10_000_000, date: TODAY, dueDate: null }),
  // Cọc chưa thu = hoá đơn DEPOSIT đã xuất − đã thu.
  item({ status: "EXPECTED", amount: 5_000_000, date: TODAY, dueDate: null, kind: "DEPOSIT", customerId: "c3", customerName: "Khách 3" }),
];

test("AC2: Đã thu, Dự thu Dịch vụ, dòng Cọc riêng, Tổng thu = Đã thu + Dự thu; % so target; còn thiếu", () => {
  const p = buildPerformance(ITEMS, P("year", 2026), { "2026": 17_000_000_000 }, TODAY);
  assert.equal(p.received, 150_000_000);
  assert.equal(p.expectedService, 30_000_000);
  assert.equal(p.expectedDeposit, 5_000_000);
  assert.equal(p.total, 185_000_000);
  assert.equal(p.target, 17_000_000_000);
  assert.ok(Math.abs(p.totalPct! - (185 / 17000) * 100) < 1e-9);
  assert.equal(p.shortfall, 17_000_000_000 - 185_000_000);
});

test("OGS-337 AC4: Radar đổi số theo kỳ chung (kể cả YTD); số từng năm không đổi", () => {
  const y26 = buildPerformance(ITEMS, P("year", 2026), targets, TODAY);
  const y27 = buildPerformance(ITEMS, P("year", 2027), targets, TODAY);
  const ytd26 = buildPerformance(ITEMS, P("ytd", 2026, { asOf: "2026-06-30" }), targets, TODAY);
  const ytd27 = buildPerformance(ITEMS, P("ytd", 2027), targets, TODAY);
  const q1 = buildPerformance(ITEMS, P("quarter", 2026, { quarter: 1 }), targets, TODAY);
  assert.equal(y26.total, 185_000_000);
  assert.equal(y27.total, 30_000_000);
  // YTD tới 30/06/2026: chỉ khoản tháng 3 (100 tr) — khoản tháng 11 / hôm nay chưa tới.
  assert.equal(ytd26.total, 100_000_000);
  // Năm chưa tới → không có dữ liệu, % N/A.
  assert.equal(ytd27.total, 0);
  assert.equal(ytd27.target, null);
  assert.equal(ytd27.totalPct, null);
  assert.equal(q1.total, 100_000_000);
  // Cột Actual 2026 / 2027 giữ nguyên dù đang chọn kỳ nào.
  for (const p of [y26, y27, ytd26, ytd27, q1]) assert.deepEqual(p.years.map((y) => y.total), [185_000_000, 30_000_000]);
});

test("AC2 / mục 9: khoản không có hạn vào nhóm 'Chưa có hạn', vẫn cộng vào Dự thu; chưa có target → % N/A", () => {
  const p = buildPerformance(ITEMS, P("year", 2026), {}, TODAY);
  const noDue = p.aging.find((a) => a.key === "NO_DUE")!;
  assert.equal(noDue.total, 15_000_000);
  assert.equal(noDue.count, 2);
  const overdue = p.aging.find((a) => a.key === "OVERDUE_31_60")!; // hạn 20/11 → quá 37 ngày
  assert.equal(overdue.total, 20_000_000);
  assert.equal(p.aging.reduce((s, a) => s + a.total, 0), p.expectedService + p.expectedDeposit);
  assert.equal(p.totalPct, null);
  assert.equal(p.shortfall, null);
});

// ---------- AC3: Actual Client / Tier ----------

test("tierOf: theo ngưỡng A / B trong cài đặt", () => {
  const t = { A: 100, B: 50 };
  assert.equal(tierOf(100, t), "A");
  assert.equal(tierOf(99, t), "B");
  assert.equal(tierOf(50, t), "B");
  assert.equal(tierOf(1, t), "C");
});

test("AC3: mỗi khách tính 1 lần, không tính cọc; bình quân = tổng thu Dịch vụ ÷ số tháng có thu; chỉ có cọc → Unclassified", () => {
  const items: RadarCashItem[] = [
    item({ customerId: "a", customerName: "An", amount: 120_000_000, date: "2026-01-10" }),
    item({ customerId: "a", customerName: "An", amount: 80_000_000, date: "2026-01-20" }),
    item({ customerId: "a", customerName: "An", amount: 100_000_000, date: "2026-02-10" }),
    // Khoản "Chưa có hạn" cộng vào tổng nhưng không thêm tháng.
    item({ customerId: "a", customerName: "An", amount: 20_000_000, date: TODAY, status: "EXPECTED", dueDate: null }),
    // Cọc của khách a không tính vào bình quân.
    item({ customerId: "a", customerName: "An", amount: 999_000_000, date: "2026-03-01", kind: "DEPOSIT" }),
    item({ customerId: "b", customerName: "Bình", amount: 60_000_000, date: "2026-05-10" }),
    item({ customerId: "c", customerName: "Chi", amount: 10_000_000, date: "2026-06-10" }),
    // Khách chỉ có cọc → Chưa phân loại.
    item({ customerId: "d", customerName: "Dung", amount: 40_000_000, date: "2026-06-10", kind: "DEPOSIT" }),
    // Không gắn khách → không tính.
    item({ customerId: null, customerName: null, amount: 70_000_000, date: "2026-06-10" }),
  ];
  const s = buildClientStats(items, P("year", 2026), { A: 100_000_000, B: 50_000_000 });
  assert.equal(s.actual, 3);
  assert.equal(s.unclassified, 1);
  assert.equal(s.cashflowClients, 4);
  const an = s.rows.find((r) => r.id === "a")!;
  assert.equal(an.total, 320_000_000);
  assert.equal(an.months, 2);
  assert.equal(an.avgMonthly, 160_000_000);
  assert.equal(an.tier, "A");
  assert.equal(s.rows.find((r) => r.id === "b")!.tier, "B");
  assert.equal(s.rows.find((r) => r.id === "c")!.tier, "C");
  assert.deepEqual(s.tiers, { A: 1, B: 1, C: 1 });
  // Đổi ngưỡng trong cài đặt → đổi Tier.
  assert.equal(buildClientStats(items, P("year", 2026), { A: 200_000_000, B: 5_000_000 }).tiers.A, 0);
});

test("khách theo tháng: đếm khách có thu Dịch vụ; Thu theo tháng tách Đã thu / Dự thu; 'Chưa có hạn' đứng riêng", () => {
  const m = buildMonthly(ITEMS, P("year", 2026));
  assert.equal(m.points.length, 12);
  const mar = m.points.find((x) => x.month === "2026-03")!;
  assert.deepEqual([mar.received, mar.expected, mar.clients], [100_000_000, 0, 1]);
  const dec = m.points.find((x) => x.month === "2026-12")!;
  assert.deepEqual([dec.received, dec.expected, dec.clients], [0, 20_000_000, 1]);
  assert.equal(m.noDueExpected, 15_000_000);
  // Tháng 11: chỉ có cọc → 0 khách.
  assert.equal(m.points.find((x) => x.month === "2026-11")!.clients, 0);
});

// ---------- AC4: kịch bản → 4 ô ----------

const INS = DEFAULT_RADAR_SETTINGS.insurance;

test("BH công ty đóng theo trần", () => {
  assert.equal(insuranceOf(10_000_000, INS), 10_000_000 * 0.205 + 10_000_000 * 0.01);
  assert.equal(insuranceOf(200_000_000, INS), 46_800_000 * 0.205 + 106_200_000 * 0.01);
});

const SIMPLE: RadarScenarioInputs = {
  monthsWithRevenue: 10,
  directExpensePct: 20,
  tiers: {
    A: { clients: 2, revenuePerClientMonth: 100_000_000 },
    B: { clients: 1, revenuePerClientMonth: 50_000_000 },
    C: { clients: 0, revenuePerClientMonth: 10_000_000 },
  },
  roles: {
    manager1: { count: 1, gross: 10_000_000, commissionWeight: 1 },
    manager2: { count: 1, gross: 10_000_000, commissionWeight: 3 },
    managerExtra: { count: 0, gross: 0, commissionWeight: 0 },
    seniorExec: { count: 2, gross: 10_000_000, commissionWeight: 1 },
    juniorExec: { count: 0, gross: 0, commissionWeight: 0 },
    intern: { count: 0, gross: 0, commissionWeight: 0 },
    finance: { count: 0, gross: 0, commissionWeight: 0 },
    // CEO có trọng số vẫn KHÔNG nhận commission.
    ceo: { count: 1, gross: 10_000_000, commissionWeight: 5 },
  },
  commission: { base: "REVENUE", pct: 10, managerPoolPct: 40 },
};
const NO_EXTRA = { ...INS, bhxhBhytTnld: 0, bhtn: 0, unionOther: 0, month13: 0 };

test("AC4: Revenue, DT/tháng, chi phí nhân sự, Profit trước thuế, biên LN, % target", () => {
  const r = computeScenario(SIMPLE, NO_EXTRA, 3_000_000_000);
  assert.equal(r.revenueMonthly, 250_000_000);
  assert.equal(r.revenueYear, 2_500_000_000);
  assert.ok(Math.abs(r.avgRevenueMonth - 2_500_000_000 / 12) < 1e-6);
  assert.equal(r.headcount, 5);
  assert.equal(r.grossMonthly, 50_000_000);
  // Quỹ = 250 tr; Manager 100 tr (chia 1:3), Staff 150 tr (2 Senior; CEO không nhận).
  assert.equal(r.managerPoolYear, 100_000_000);
  assert.equal(r.staffPoolYear, 150_000_000);
  assert.equal(r.commissionYear, 250_000_000);
  const ceo = r.roles.find((x) => x.key === "ceo")!;
  assert.equal(ceo.commissionPerPerson, 0);
  assert.equal(r.roles.find((x) => x.key === "manager2")!.commissionPerPerson, 75_000_000 / 12);
  assert.equal(r.roles.find((x) => x.key === "seniorExec")!.commissionPerPerson, 75_000_000 / 12);
  assert.equal(r.headcountCostYear, 50_000_000 * 12 + 250_000_000);
  assert.equal(r.directExpenseYear, 500_000_000);
  assert.equal(r.profit, 2_500_000_000 - 850_000_000 - 500_000_000);
  assert.ok(Math.abs(r.marginPct! - 46) < 1e-9);
  assert.ok(Math.abs(r.headcountPct! - 34) < 1e-9);
  assert.ok(Math.abs(r.targetPct! - (2.5 / 3) * 100) < 1e-9);
  assert.deepEqual(r.targetClients, { A: 2, B: 1, C: 0 });
  assert.equal(r.targetClientTotal, 3);
});

test("AC4: commission chỉ trừ 1 lần — Profit = Revenue − chi phí cố định − Direct Expense − commission", () => {
  for (const base of ["REVENUE", "PROFIT"] as const) {
    const inputs = { ...DEFAULT_SCENARIO_INPUTS, commission: { ...DEFAULT_SCENARIO_INPUTS.commission, base } };
    const r = computeScenario(inputs, INS, 17_000_000_000);
    const fixedYear = (r.grossMonthly + r.month13Monthly + r.insuranceMonthly + r.unionOtherMonthly) * 12;
    assert.ok(Math.abs(r.headcountCostYear - (fixedYear + r.commissionYear)) < 1e-3, base);
    assert.ok(Math.abs(r.profit - (r.revenueYear - fixedYear - r.directExpenseYear - r.commissionYear)) < 1e-3, base);
    const rolesCostYear = r.roles.reduce((s, x) => s + x.costMonthly, 0) * 12;
    assert.ok(Math.abs(rolesCostYear - r.headcountCostYear) < 1e-3, `${base}: tổng các dòng vai = chi phí nhân sự`);
  }
});

test("AC4: cơ sở Lợi nhuận — quỹ tính trên lợi nhuận trước commission; nhóm không có trọng số → không chi", () => {
  const inputs: RadarScenarioInputs = { ...SIMPLE, commission: { base: "PROFIT", pct: 10, managerPoolPct: 100 } };
  const r = computeScenario(inputs, NO_EXTRA, null);
  const beforeCommission = 2_500_000_000 - 50_000_000 * 12 - 500_000_000;
  assert.equal(r.managerPoolYear, beforeCommission * 0.1);
  assert.equal(r.staffPoolYear, 0);
  const noMgr = computeScenario(
    { ...SIMPLE, roles: { ...SIMPLE.roles, manager1: { ...SIMPLE.roles.manager1, count: 0 }, manager2: { ...SIMPLE.roles.manager2, count: 0 } } },
    NO_EXTRA,
    null,
  );
  assert.equal(noMgr.commissionYear, 150_000_000, "quỹ Manager không ai nhận → không chi");
  assert.equal(r.targetPct, null);
});

test("Revenue = 0 → % chi phí / biên LN là N/A (null)", () => {
  const zero = { ...SIMPLE, tiers: { A: { clients: 0, revenuePerClientMonth: 0 }, B: { clients: 0, revenuePerClientMonth: 0 }, C: { clients: 0, revenuePerClientMonth: 0 } } };
  const r = computeScenario(zero, NO_EXTRA, 1);
  assert.equal(r.marginPct, null);
  assert.equal(r.headcountPct, null);
});

test("kịch bản mặc định là số giả hợp lệ (zod), CEO trọng số 0", () => {
  assert.ok(radarScenarioInputsSchema.safeParse(DEFAULT_SCENARIO_INPUTS).success);
  assert.equal(DEFAULT_SCENARIO_INPUTS.roles.ceo.commissionWeight, 0);
  assert.equal(radarScenarioInputsSchema.safeParse({ ...DEFAULT_SCENARIO_INPUTS, monthsWithRevenue: 13 }).success, false);
});

// ---------- AC5: lưu ----------

test("AC5: lưu đúng phiên bản → ghi; bấm Lưu 2 lần (nội dung trùng) → không ghi thêm; phiên bản cũ + nội dung khác → báo tải lại", () => {
  const a = { x: 1, y: { b: 2, a: 1 } };
  assert.equal(decideSave({ currentVersion: 3, sentVersion: 3, current: a, sent: { x: 2 } }), "apply");
  assert.equal(decideSave({ currentVersion: 4, sentVersion: 3, current: a, sent: { y: { a: 1, b: 2 }, x: 1 } }), "same");
  assert.equal(decideSave({ currentVersion: 4, sentVersion: 3, current: a, sent: { x: 9 } }), "conflict");
});

test("cài đặt: mặc định target 2027 = 17 tỷ, biên LN 30%, budget nhân sự 30%; zod chặn % > 100 và ngưỡng A < B", () => {
  const s = settingsFromRow(null);
  assert.equal(s.version, 0);
  assert.equal(s.targets["2027"], 17_000_000_000);
  assert.equal(s.profitMarginTarget, 30);
  assert.equal(s.headcountBudgetPct, 30);
  const ok = { ...DEFAULT_RADAR_SETTINGS, version: 0 };
  assert.ok(radarSettingsSaveSchema.safeParse(ok).success);
  assert.equal(radarSettingsSaveSchema.safeParse({ ...ok, headcountBudgetPct: 101 }).success, false);
  assert.equal(radarSettingsSaveSchema.safeParse({ ...ok, tierThresholds: { A: 1, B: 2 } }).success, false);
  // Ô JSON hỏng trong DB → mặc định của riêng ô đó.
  const row = settingsFromRow({
    targets: "hỏng",
    profitMarginTarget: 25,
    headcountBudgetPct: 35,
    tierThresholds: { A: 9, B: 3 },
    insurance: null,
    roleMapping: {},
    version: 2,
    updatedAt: new Date("2026-12-27T01:00:00Z"),
  });
  assert.deepEqual(row.targets, DEFAULT_RADAR_SETTINGS.targets);
  assert.deepEqual(row.tierThresholds, { A: 9, B: 3 });
  assert.equal(row.profitMarginTarget, 25);
  assert.deepEqual(row.insurance, DEFAULT_RADAR_SETTINGS.insurance);
  assert.equal(row.version, 2);
});

// ---------- AC1: quyền ----------

const grants = (keys: readonly string[], isAdmin = false): UserGrants => ({ isAdmin, isSystem: false, keys: new Set(keys) });

test("AC1: CEO V6.3 (vai ceo + khoá ceo.radar) mở được Radar", () => {
  const key = hasPermission(grants(DEFAULT_ROLE_GRANTS.v63_ceo), "ceo.radar");
  const ceo = isSystemCeo({ agentOrMcp: false, human: true, isSystem: false, v63Role: "ceo" });
  assert.equal(key, true);
  assert.equal(radarAccessAllowed({ systemCeo: ceo, hasRadarKey: key }), true);
});

test("AC1: Admin hệ thống, vai CEO cũ, Finance / People / Manager, bot đều bị chặn", () => {
  assert.ok(EXPLICIT_ONLY_PERMISSIONS.has("ceo.radar"), "quyền chỉ gán — Admin không tự có");
  // Admin: không có khoá (bypass không áp quyền chỉ gán) và không phải CEO V6.3.
  const adminKey = hasPermission(grants([], true), "ceo.radar");
  assert.equal(adminKey, false);
  assert.equal(radarAccessAllowed({ systemCeo: isSystemCeo({ agentOrMcp: false, human: true, isSystem: false, v63Role: null }), hasRadarKey: adminKey }), false);
  // Admin được cấp tay khoá ceo.radar mà không có vai CEO V6.3 → vẫn chặn.
  assert.equal(radarAccessAllowed({ systemCeo: false, hasRadarKey: true }), false);
  for (const role of ["ceo", "v63_fin", "v63_ppl", "v63_mgr", "v63_staff", "v63_finppl"]) {
    assert.equal(hasPermission(grants(DEFAULT_ROLE_GRANTS[role]), "ceo.radar"), false, role);
  }
  // Bot / MCP: không bao giờ là CEO V6.3.
  assert.equal(isSystemCeo({ agentOrMcp: true, human: true, isSystem: false, v63Role: "ceo" }), false);
  assert.equal(isSystemCeo({ agentOrMcp: false, human: false, isSystem: true, v63Role: "ceo" }), false);
});

// ---------- Nối dây: trang + API kiểm quyền TRƯỚC khi đọc ----------

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

test("AC1: 4 API Radar gọi cổng quyền CEO Radar trước mọi lần đọc / ghi (403 khi không phải CEO)", () => {
  for (const file of [
    "src/app/api/v1/ceo/radar/route.ts",
    "src/app/api/v1/ceo/radar/settings/route.ts",
    "src/app/api/v1/ceo/radar/scenarios/route.ts",
    // OGS-338: tab 1 Mục tiêu kinh doanh.
    "src/app/api/v1/ceo/radar/plan/route.ts",
  ]) {
    const src = read(file);
    const handlers = src.split(/export const (?:GET|PUT) = /).slice(1);
    assert.ok(handlers.length >= 1, file);
    for (const h of handlers) {
      const body = h.slice(h.indexOf("=>") + 2);
      assert.match(body.trim().split("\n")[1].trim(), /^await assertCeoRadar\(session\);$/, `${file}: dòng đầu phải kiểm quyền`);
    }
  }
  const server = read("src/lib/ceo/radar-server.ts");
  // OGS-337: luật quyền nằm ở ceo-access-server.ts (dùng chung cả 7 tab của /ceo).
  const access = read("src/lib/ceo/ceo-access-server.ts");
  assert.match(server, /import \{ canUseCeoRadar \} from "@\/lib\/ceo\/ceo-access-server";/);
  assert.match(access, /isSystemCeoUser\(userId\)/);
  assert.match(access, /can\(userId, "ceo\.radar"\)/);
  assert.match(access, /if \(session\.user\.role === "SYSTEM"\) return false;/);
  assert.match(server, /new RadarError\(RADAR_MSG\.denied, 403\)/);
  // Radar không gọi loadArApAging (cần quyền đối soát) — chỉ dùng lại hàm lọc / tính.
  assert.doesNotMatch(server.replace(/\/\/[^\n]*/g, ""), /loadArApAging|requireFinanceRecon/);
  for (const fn of ["receivableInvoiceWhere(", "receivedLegWhere("]) assert.ok(server.includes(fn), fn);
});

test("AC1 / OGS-337: tab CEO Radar kiểm quyền CEO Radar trước khi nạp số; không phải CEO → màn Không có quyền", () => {
  const page = read("src/app/(dashboard)/ceo/page.tsx");
  assert.match(page, /<CeoRadarTab session=\{session\} period=\{period\} \/>/);
  assert.doesNotMatch(page, /<CeoGoalsTab /);
  const tab = read("src/components/ceo/radar/ceo-radar-tab.tsx");
  const gate = tab.indexOf("await canUseCeoRadar(session)");
  assert.ok(gate > 0);
  // OGS-339: tab 2 nạp số bằng loadRadarDashboard (đúng dữ liệu tab 1).
  assert.ok(tab.indexOf("loadRadarDashboard(") > gate, "nạp số sau cổng quyền");
  // OGS-380: hộp Chờ CEO duyệt đã bỏ — chỉ tab Radar còn đọc danh sách chờ duyệt (giữ số «Việc cần CEO xử lý»), cũng sau cổng quyền.
  assert.ok(tab.indexOf("loadCeoApprovals(session)") > gate, "đọc chờ duyệt sau cổng quyền");
  assert.match(tab, /<NoAccessScreen \/>/);
});

test("AC7: Radar không ghi bảng Tài chính / Nhân sự / Mục tiêu — chỉ ghi 2 bảng của nó + AuditLog", () => {
  const server = read("src/lib/ceo/radar-server.ts");
  const writes = [...server.matchAll(/\b(?:db|tx)\.(\w+)\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/g)].map((m) => m[1]);
  assert.ok(writes.length > 0);
  for (const model of writes) assert.ok(["ceoRadarSetting", "ceoRadarScenario", "auditLog"].includes(model), model);
});
