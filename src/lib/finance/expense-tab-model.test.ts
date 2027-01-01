import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EXPENSE_TABLE_COLUMNS,
  FO_EXPENSE_COLUMNS,
  SHEET04_NAME,
  approvalAfterEdit,
  buildBudgetLines,
  canAddPayment,
  cleanRejectReason,
  daysOverdueOf,
  expenseKpis,
  expenseStatusCode,
  expenseStatusMatches,
  foExpenseExportRow,
  foExpenseRecord,
  isBudgetPeriod,
  moneyChanged,
  withholdingsAfterEdit,
  outstandingOf,
  paymentProblem,
  projectCcLabel,
  type FoExpenseSource,
} from "./expense-tab-model";

const TODAY = "2026-12-30";

test("OGS-403 bảng Khoản chi: đúng 12 cột theo thứ tự spec, Mã EXP cuối", () => {
  assert.deepEqual(EXPENSE_TABLE_COLUMNS, [
    "vendor", "description", "projectCc", "category", "exVat", "vat", "gross", "paid", "outstanding", "due", "status", "code",
  ]);
  assert.equal(projectCcLabel({ projectName: "Dự án A", costCenterCode: "CC01" }), "Dự án A");
  assert.equal(projectCcLabel({ projectName: null, costCenterCode: "CC01" }), "CC01");
  assert.equal(projectCcLabel({ projectName: null, costCenterCode: null }), null);
});

test("OGS-403 Status: Chờ duyệt / Từ chối → Đã TT → Quá hạn → TT một phần → Chưa TT", () => {
  const base = { approvalStatus: "DA_DUYET" as const, gross: 100, paid: 0, dueDate: null };
  assert.equal(expenseStatusCode({ ...base, approvalStatus: "CHO_DUYET", paid: 100 }, TODAY), "CHO_DUYET");
  assert.equal(expenseStatusCode({ ...base, approvalStatus: "TU_CHOI", dueDate: "2026-01-01" }, TODAY), "TU_CHOI");
  assert.equal(expenseStatusCode({ ...base, paid: 100, dueDate: "2026-01-01" }, TODAY), "PAID");
  assert.equal(expenseStatusCode({ ...base, paid: 40, dueDate: "2026-12-29" }, TODAY), "OVERDUE");
  assert.equal(expenseStatusCode({ ...base, paid: 40, dueDate: TODAY }, TODAY), "PARTIAL");
  assert.equal(expenseStatusCode({ ...base, paid: 40 }, TODAY), "PARTIAL");
  assert.equal(expenseStatusCode(base, TODAY), "UNPAID");
  assert.equal(expenseStatusMatches("OVERDUE", "OVERDUE"), true);
  assert.equal(expenseStatusMatches("OVERDUE", "PAID"), false);
  assert.equal(expenseStatusMatches(null, "PAID"), true);
  assert.equal(expenseStatusMatches("XYZ", "PAID"), true);
  assert.equal(daysOverdueOf({ dueDate: "2026-12-20", outstanding: 1 }, TODAY), 10);
  assert.equal(daysOverdueOf({ dueDate: "2026-12-20", outstanding: 0 }, TODAY), 0);
  assert.equal(outstandingOf({ gross: 100, paid: 120 }), 0);
});

test("OGS-403 KPI: chỉ khoản Đã duyệt; Quá hạn = Σ Còn phải trả của khoản quá hạn", () => {
  const k = expenseKpis([
    { approvalStatus: "DA_DUYET", gross: 100, paid: 100, status: "PAID" },
    { approvalStatus: "DA_DUYET", gross: 200, paid: 50, status: "OVERDUE" },
    { approvalStatus: "DA_DUYET", gross: 300, paid: 0, status: "UNPAID" },
    { approvalStatus: "CHO_DUYET", gross: 999, paid: 0, status: "CHO_DUYET" },
    { approvalStatus: "TU_CHOI", gross: 999, paid: 0, status: "TU_CHOI" },
  ]);
  assert.deepEqual(k, { total: 600, paid: 150, outstanding: 450, overdue: 150, count: 3 });
});

test("OGS-403 AC3 Budget: budget 50 tr, thực chi 30 tr → còn lại 20 tr; vượt → âm; chưa nhập budget → trống", () => {
  const lines = buildBudgetLines({
    periods: ["2026-12"],
    centers: [
      { id: "b", code: "CC02", name: "Sales" },
      { id: "a", code: "CC01", name: "Marketing" },
      { id: "c", code: "CC03", name: "Không dùng" },
    ],
    budgets: [
      { costCenterId: "a", period: "2026-12", amount: 50_000_000, note: null },
      { costCenterId: "b", period: "2026-11", amount: 9, note: null },
    ],
    actuals: [
      { costCenterId: "a", period: "2026-12", gross: 20_000_000 },
      { costCenterId: "a", period: "2026-12", gross: 10_000_000 },
      { costCenterId: "b", period: "2026-12", gross: 5_000_000 },
    ],
  });
  assert.deepEqual(lines.map((l) => [l.costCenterCode, l.period, l.budget, l.actual, l.remaining]), [
    ["CC01", "2026-12", 50_000_000, 30_000_000, 20_000_000],
    ["CC02", "2026-12", null, 5_000_000, null],
  ]);
  const over = buildBudgetLines({
    periods: ["2026-12"],
    centers: [{ id: "a", code: "CC01", name: "M" }],
    budgets: [{ costCenterId: "a", period: "2026-12", amount: 10, note: "x" }],
    actuals: [{ costCenterId: "a", period: "2026-12", gross: 15 }],
  });
  assert.equal(over[0].remaining, -5);
  assert.equal(isBudgetPeriod("2026-12"), true);
  assert.equal(isBudgetPeriod("2026-13"), false);
  assert.equal(isBudgetPeriod("2026-1"), false);
});

test("OGS-403 đợt chi: chặn khoản chưa duyệt, tiền ≤ 0, vượt số còn phải trả", () => {
  const ok = { approvalStatus: "DA_DUYET" as const, gross: 100, paid: 60 };
  assert.equal(paymentProblem(ok, 40), null);
  // OGS-432 (G2): cho vượt tối đa 1 ₫ do làm tròn; vượt 2 ₫ vẫn chặn.
  assert.equal(paymentProblem(ok, 41), null);
  assert.equal(paymentProblem(ok, 42), "overOutstanding");
  assert.equal(paymentProblem(ok, 0), "amountPositive");
  assert.equal(paymentProblem({ ...ok, approvalStatus: "CHO_DUYET" }, 10), "notApproved");
  assert.equal(paymentProblem({ ...ok, approvalStatus: "TU_CHOI" }, 10), "notApproved");
  assert.equal(canAddPayment(ok), true);
  assert.equal(canAddPayment({ ...ok, paid: 100 }), false);
  assert.equal(canAddPayment({ ...ok, approvalStatus: "CHO_DUYET" }), false);
});

test("OGS-403 duyệt: sửa tiền khoản Đã duyệt → Chờ duyệt; khoản Từ chối sửa / gửi lại → Chờ duyệt; lý do từ chối bắt buộc", () => {
  assert.equal(moneyChanged({ amountExVat: 100, vatRate: 10 }, { amountExVat: 100, vatRate: 8 }), true);
  assert.equal(moneyChanged({ amountExVat: 100, vatRate: 10 }, { amountExVat: 100, vatRate: 10 }), false);
  assert.deepEqual(approvalAfterEdit("DA_DUYET", true), { status: "CHO_DUYET", action: "SUA_TIEN" });
  assert.deepEqual(approvalAfterEdit("DA_DUYET", false), { status: "DA_DUYET", action: null });
  assert.deepEqual(approvalAfterEdit("TU_CHOI", false), { status: "CHO_DUYET", action: "GUI_DUYET" });
  assert.deepEqual(approvalAfterEdit("CHO_DUYET", true), { status: "CHO_DUYET", action: "SUA_TIEN" });
  assert.equal(cleanRejectReason("   "), null);
  assert.equal(cleanRejectReason(undefined), null);
  assert.equal(cleanRejectReason("  Sai số tiền "), "Sai số tiền");
});

test("OGS-403 xuất Excel: sheet 04 Expense & Payment đủ 37 cột FO, số tiền theo đợt chi", () => {
  assert.equal(SHEET04_NAME, "04 Expense & Payment");
  assert.equal(FO_EXPENSE_COLUMNS.length, 37);
  assert.equal(new Set(FO_EXPENSE_COLUMNS).size, 37);
  const src: FoExpenseSource = {
    code: "EXP-0001", vendorCode: "V01", vendorName: "NCC A", projectCode: null, costCenterCode: "CC01", accountCode: "6421",
    categoryName: "Vận hành", subCategoryName: "Văn phòng", description: "Thuê VP", date: "2026-12-05", dueDate: "2026-12-20",
    amountExVat: 1_000_000, vatRate: 10, gross: 1_100_000, payable: 1_100_000, pitRate: 0, pitAmount: 0, paid: 400_000, lastPaidDate: "2026-12-10",
    accountOverride: null, fxFeePct: null, fxFeeAmount: null, dataSource: null,
    approvalStatus: "DA_DUYET", status: "OVERDUE", pnlLine: "Chi phí vận hành", paymentBanks: ["BNK-0001", "BNK-0002"], docUrl: null,
    createdByName: "Finance",
  };
  const rec = foExpenseRecord(src);
  assert.equal(rec["VAT Amount (auto)"], 100_000);
  assert.equal(rec["Total Payable (auto)"], 1_100_000);
  assert.equal(rec["Paid Amount"], 400_000);
  assert.equal(rec["Outstanding (auto)"], 700_000);
  assert.equal(rec["Paid Date"], "2026-12-10");
  assert.equal(rec["Approval Status"], "Đã duyệt");
  assert.equal(rec["Bank match (auto)"], "BNK-0001, BNK-0002");
  assert.equal(rec["Accounting Period (auto)"], "2026-12");
  assert.equal(foExpenseExportRow(src).length, 37);
  assert.equal(foExpenseRecord({ ...src, paid: 0 })["Paid Date"], null);
});

test("OGS-432 sửa khoản chi FO: thuế TNCN / phí ngoại tệ tính lại theo số mới; khoản chi nhập tay giữ trống", () => {
  // 10tr → 20tr, PIT 10%: thuế khấu trừ 1tr → 2tr.
  assert.deepEqual(withholdingsAfterEdit({ pitWithheld: 1_000_000, fxFeePct: null, fxFeeAmount: null }, { amountExVat: 20_000_000, vatRate: 0, pitRate: 10 }), {
    pitWithheld: 2_000_000,
    fxFeeAmount: null,
  });
  // PIT về 0 → null (Phải trả = gồm VAT).
  assert.deepEqual(withholdingsAfterEdit({ pitWithheld: 1_000_000, fxFeePct: null, fxFeeAmount: null }, { amountExVat: 10_000_000, vatRate: 0, pitRate: 0 }), {
    pitWithheld: null,
    fxFeeAmount: null,
  });
  // FX Fee 3,3%: tính lại trên gồm VAT mới.
  assert.deepEqual(withholdingsAfterEdit({ pitWithheld: null, fxFeePct: 3.3, fxFeeAmount: 33_000 }, { amountExVat: 2_000_000, vatRate: 10, pitRate: 0 }), {
    pitWithheld: null,
    fxFeeAmount: 72_600,
  });
  // Phí lấy thẳng từ file (không có %) → giữ số cũ.
  assert.deepEqual(withholdingsAfterEdit({ pitWithheld: null, fxFeePct: null, fxFeeAmount: 5_000 }, { amountExVat: 2_000_000, vatRate: 0, pitRate: 0 }), {
    pitWithheld: null,
    fxFeeAmount: 5_000,
  });
  // Khoản chi nhập tay (2 cột trống) có PIT 10% → vẫn trống, Phải trả y như trước.
  assert.deepEqual(withholdingsAfterEdit({ pitWithheld: null, fxFeePct: null, fxFeeAmount: null }, { amountExVat: 10_000_000, vatRate: 0, pitRate: 10 }), {
    pitWithheld: null,
    fxFeeAmount: null,
  });
});
