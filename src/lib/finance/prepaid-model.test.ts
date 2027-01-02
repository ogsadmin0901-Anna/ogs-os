import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addMonths,
  isPrepaidAccount,
  isPrepaidPlan,
  normalizePrepaid,
  PREPAID_MAX_MONTHS,
  prepaidAmountInRange,
  prepaidEndMonth,
  prepaidMonths,
  prepaidPnlFact,
  prepaidRangeText,
  prepaidSlices,
} from "./prepaid-model";
import { buildPnlReport, EMPTY_FILTERS, expensePnlLineLabel, formatCell, parsePeriodKey, type PnlExpenseFact } from "./pnl-model";
import { finMessages } from "./pnl-i18n";
import {
  OGS448_ALL_PREPAID_PLANS,
  OGS448_FO_GA_2026,
  OGS448_FO_PREPAID_2026,
  OGS448_FO_PREPAID_T10_T12,
  OGS448_FO_PREPAID_T1_T9,
  OGS448_GA_TOLERANCE,
} from "@/lib/import/data-fix-ogs448";

// OGS-448 (Anna chốt 02/01/2027 18:48): phân bổ chi phí trả trước vào Chi phí G&A từng tháng.

test("addMonths / prepaidEndMonth: qua năm, số âm", () => {
  assert.equal(addMonths("2026-10", 3), "2027-01");
  assert.equal(addMonths("2026-01", -1), "2025-12");
  assert.equal(prepaidEndMonth("2026-10", 36), "2029-09");
  assert.equal(prepaidEndMonth("2026-01", 1), "2026-01");
});

test("Replus 20.280.000 ÷ 36 tháng từ 10/2026: 2026 có 3 phần 563.333,33 (không làm tròn từng tháng), tổng 36 tháng = đúng số tiền", () => {
  const p = { amount: 20_280_000, months: 36, startMonth: "2026-10" };
  const y2026 = prepaidSlices(p, "2026-01", "2026-12");
  assert.deepEqual(y2026.map((s) => s.month), ["2026-10", "2026-11", "2026-12"]);
  assert.ok(Math.abs(y2026[0].amount - 563_333.333) < 0.001);
  assert.equal(Math.round(prepaidAmountInRange(p, "2026-01", "2026-12")), 1_690_000);
  assert.equal(Math.round(prepaidAmountInRange(p, "2000-01", "2100-12")), 20_280_000);
  assert.equal(prepaidSlices(p, "2029-10", "2030-12").length, 0);
  assert.deepEqual(prepaidSlices(p, "2026-11", "2026-11").map((s) => s.month), ["2026-11"]);
});

test("Lịch không đủ (thiếu / sai số tháng hoặc tháng bắt đầu) → không phân bổ", () => {
  assert.equal(isPrepaidPlan({ months: null, startMonth: "2026-10" }), false);
  assert.equal(isPrepaidPlan({ months: 0, startMonth: "2026-10" }), false);
  assert.equal(isPrepaidPlan({ months: 12, startMonth: null }), false);
  assert.equal(isPrepaidPlan({ months: 12, startMonth: "2026-13" }), false);
  assert.equal(isPrepaidPlan({ months: 1.5, startMonth: "2026-10" }), false);
  assert.equal(isPrepaidPlan({ months: 12, startMonth: "2026-10" }), true);
  assert.deepEqual(prepaidSlices({ amount: 100, months: 0, startMonth: "2026-10" }, "2026-01", "2026-12"), []);
  assert.deepEqual(prepaidMonths({ months: null, startMonth: null }), []);
  assert.deepEqual(prepaidMonths({ months: 3, startMonth: "2026-11" }), ["2026-11", "2026-12", "2027-01"]);
});

test("normalizePrepaid: trống / 0 = bỏ phân bổ; tháng bắt đầu trống = tháng của Ngày chi; ngoài 1–120 hoặc tháng sai → lỗi", () => {
  assert.deepEqual(normalizePrepaid({ months: null, startMonth: "2026-10" }, "2026-10-12"), { ok: true, months: null, startMonth: null });
  assert.deepEqual(normalizePrepaid({ months: 0, startMonth: null }, "2026-10-12"), { ok: true, months: null, startMonth: null });
  assert.deepEqual(normalizePrepaid({ months: 36, startMonth: "" }, "2026-10-12"), { ok: true, months: 36, startMonth: "2026-10" });
  assert.deepEqual(normalizePrepaid({ months: 36, startMonth: "2026-11" }, "2026-10-12"), { ok: true, months: 36, startMonth: "2026-11" });
  assert.equal(normalizePrepaid({ months: PREPAID_MAX_MONTHS + 1, startMonth: null }, "2026-10-12").ok, false);
  assert.equal(normalizePrepaid({ months: -1, startMonth: null }, "2026-10-12").ok, false);
  assert.equal(normalizePrepaid({ months: 12, startMonth: "10/2026" }, "2026-10-12").ok, false);
});

test("TK 242 nhận theo Account override hoặc Sub-category", () => {
  assert.equal(isPrepaidAccount("242", null), true);
  assert.equal(isPrepaidAccount(" 242 ", null), true);
  assert.equal(isPrepaidAccount(null, "242"), true);
  assert.equal(isPrepaidAccount("334", "6428"), false);
  assert.equal(isPrepaidAccount(null, null), false);
});

test("AC7 (spec v3): 4 khoản của bảng phân bổ sheet 08 (Replus + Esign + Misa HĐĐT + AMIS TNCN) → T1–T9 +139.444, T10–T12 +702.778, cả năm +3.363.333; G&A 2026 = 62.732.031 + 3.363.333 = 66.095.364", () => {
  const vi = finMessages("vi");
  const plans = OGS448_ALL_PREPAID_PLANS.map((p) => ({ amount: p.amount, months: p.months, startMonth: p.startMonth, ccCode: "CC04" }));
  // Từng khoản (số mỗi tháng như bảng FO, làm tròn riêng).
  assert.deepEqual(
    plans.map((p) => Math.round(p.amount / p.months)),
    [563_333, 69_028, 60_417, 10_000],
  );
  const inRange = (from: string, to: string) => plans.reduce((s, p) => s + prepaidAmountInRange(p, from, to), 0);
  for (let m = 1; m <= 12; m++) {
    const mk = `2026-${String(m).padStart(2, "0")}`;
    const want = m <= 9 ? OGS448_FO_PREPAID_T1_T9 : OGS448_FO_PREPAID_T10_T12;
    // G5: cộng từng khoản làm tròn riêng lệch tối đa 1 đồng / tháng; số không làm tròn ra đúng số FO.
    assert.equal(Math.round(inRange(mk, mk)), want, mk);
    assert.ok(Math.abs(plans.reduce((s, p) => s + Math.round(prepaidAmountInRange(p, mk, mk)), 0) - want) <= 1, mk);
  }
  assert.ok(Math.abs(inRange("2026-01", "2026-12") - OGS448_FO_PREPAID_2026) <= OGS448_GA_TOLERANCE);
  const slicesOf = (from: string, to: string): PnlExpenseFact[] =>
    plans.flatMap((p) => prepaidSlices(p, from, to).map((s) => prepaidPnlFact({ amount: s.amount, ccCode: p.ccCode })));
  const ga = (periodKey: string, base: PnlExpenseFact[] = []) => {
    const period = parsePeriodKey(periodKey)!;
    const r = buildPnlReport({ period, filters: EMPTY_FILTERS, invoices: [], expenses: [...base, ...slicesOf(period.months[0], period.months.at(-1)!)], plan: [] });
    return r.rows.find((x) => x.key === "GA")!.actual;
  };
  for (const m of ["01", "05", "09"]) assert.equal(formatCell(ga(`2026-${m}`), "money", "vi", vi), "139.444");
  for (const m of ["10", "11", "12"]) assert.equal(formatCell(ga(`2026-${m}`), "money", "vi", vi), "702.778");
  const base: PnlExpenseFact[] = [{ amountExVat: 62_732_031, hasContract: false, ccCode: "CC04", categoryId: "fincat_ga" }];
  assert.equal(formatCell(ga("2026", base), "money", "vi", vi), "66.095.364");
  assert.ok(Math.abs(62_732_031 + inRange("2026-01", "2026-12") - OGS448_FO_GA_2026) <= OGS448_GA_TOLERANCE);
  // Phần phân bổ luôn vào G&A, kể cả khi khoản gắn hợp đồng / Category khác; giữ CC cho bộ lọc Trung tâm chi phí.
  assert.deepEqual(prepaidPnlFact({ amount: 10, ccCode: "CC02" }), { amountExVat: 10, hasContract: false, ccCode: "CC02", categoryId: "fincat_ga" });
});

test("Ô Dòng P&L: khoản trả trước có lịch → «Chi phí G&A · phân bổ 36 tháng (10/2026 – 09/2029)»; không lịch → theo Category; không lên P&L → null", () => {
  const vi = finMessages("vi");
  const en = finMessages("en");
  const base = { inPnl: true, contractId: null, categoryId: "fincat_ga", costCenterCode: "CC04" };
  assert.equal(expensePnlLineLabel({ ...base, prepaidMonths: 36, prepaidStartMonth: "2026-10" }, vi), "Chi phí G&A · phân bổ 36 tháng (10/2026 – 09/2029)");
  assert.match(expensePnlLineLabel({ ...base, prepaidMonths: 36, prepaidStartMonth: "2026-10" }, en)!, /spread over 36 months \(10\/2026 – 09\/2029\)/);
  assert.equal(expensePnlLineLabel({ ...base, categoryId: "fincat_sales" }, vi), vi.rows.SALES);
  assert.equal(expensePnlLineLabel({ ...base, inPnl: false, prepaidMonths: 36, prepaidStartMonth: "2026-10" }, vi), null);
  assert.deepEqual(prepaidRangeText({ months: 12, startMonth: "2026-01" }), { from: "01/2026", to: "12/2026" });
});
