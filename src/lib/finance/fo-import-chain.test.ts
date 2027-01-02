import { test } from "node:test";
import assert from "node:assert/strict";
import { FO_EXPENSE_COLUMNS, bankPaymentsOverAmount, expensePayableOf, fxFeeAmountOf, outstandingOf, paymentProblem, pnlExpenseAmountOf, type FoExpenseColumn } from "./expense-tab-model";
import { locateSheet04, planSheet04Import, type Sheet04Lookups } from "./expense-sheet04-model";
import { buildSheet05, locateFoSheet05, sheet05Key, SHEET05_COLUMNS, type Sheet05Source } from "./bank-sheet05-model";
import { buildSheet06A, buildSheet06B, locateSheet06, monthInputsOf, SHEET06A_COLUMNS, SHEET06B_COLUMNS, type MatchSource } from "./bank-sheet06-model";
import { planFoImport, type FoLookups } from "./bank-fo-sheet-model";
import { bankBalanceOf, bankFlowsByMonth } from "./bank-balance-model";
import { parseRevenueType } from "./invoice-sheet03-model";

// OGS-432 — chuỗi nhập file FO giả đúng cột (G3): 03 → 04 → CEO duyệt → 05 + 06. Kiểm AC1 (không bị chặn bởi thuế TNCN, phí ngoại tệ, lệch
// 1 ₫, trả một phần, 1 BNK trả nhiều khoản chi), AC2 (Thu / Chi từng tháng 01–11/2026 = Bảng B của file giả, 12/2026 chưa có dữ liệu), AC3
// (nhập lại không thêm dòng), AC4 / AC5 (Còn phải trả = 0 sau khi nhập ngân hàng). Số giả — đối chiếu số thật do người OGS làm sau.

type Row04 = Partial<Record<FoExpenseColumn, string>>;
type Row05 = Partial<Record<(typeof SHEET05_COLUMNS)[number], string>>;
type Row06A = Partial<Record<(typeof SHEET06A_COLUMNS)[number], string>>;
type Row06B = Partial<Record<(typeof SHEET06B_COLUMNS)[number], string>>;

const table = <C extends string>(name: string, cols: readonly C[], rows: Partial<Record<C, string>>[]) => [[name], [""], [""], [...cols], ...rows.map((r) => cols.map((c) => r[c] ?? ""))];

function sheet06Table(a: Row06A[], b: Row06B[]): string[][] {
  const header = [...SHEET06A_COLUMNS, "Sai số tiền cho phép VND", "Sai lệch ngày cho phép", "", ...SHEET06B_COLUMNS];
  const out: string[][] = [["06 Bank Reconciliation"], [""], [""], header];
  for (let i = 0; i < Math.max(a.length, b.length, 1); i++) {
    out.push([...SHEET06A_COLUMNS.map((c) => a[i]?.[c] ?? ""), i === 0 ? "1" : "", i === 0 ? "7" : "", "", ...SHEET06B_COLUMNS.map((c) => b[i]?.[c] ?? "")]);
  }
  return out;
}

// ---------- File giả ----------

const exp = (code: string, date: string, amount: number, over: Row04 = {}): Row04 => ({
  Transaction_ID: code,
  "Vendor / Paid for": "NCC Giả",
  "Cost Center": "CC01",
  "Expense Category": "COGS/Direct Cost",
  "Sub-category": "Freelancer",
  "Expense Date": date,
  "Amount before VAT (gồm PIT)": String(amount),
  "VAT %": "0",
  "Approval Status": "Approved",
  ...over,
});

const FILE_04: Row04[] = [
  exp("EXP-2026-0001", "2026-01-10", 10_000_000, { "PIT %": "0.1" }), // thuế TNCN 10% → phải trả 9.000.000
  exp("EXP-2026-0002", "2026-02-05", 1_000_000, { "FX Fee %": "0.033" }), // phí ngoại tệ 3,3% → 1.033.000, trả cùng ngày
  exp("EXP-2026-0003", "2026-03-03", 500_000), // trả 500.001 (lệch 1 ₫)
  exp("EXP-2026-0004", "2026-04-01", 2_000_000), // trả một phần 1.500.000
  exp("EXP-2026-0005", "2026-05-02", 1_000_000), // 2 khoản cùng 1 BNK 3.000.000
  exp("EXP-2026-0006", "2026-05-02", 2_000_000),
  exp("EXP-2026-0007", "2026-06-01", 1_000_000, { "Expense Category": "G&A", "Sub-category": "PIT" }), // nộp thuế TNCN — dòng PIT riêng
  exp("EXP-2026-0008", "2026-07-01", 800_000, { "Approval Status": "" }), // FO trống → CEO duyệt từng khoản
];

const bank = (id: string, date: string, inOut: "in" | "out", amount: number, fee = 0): Row05 => ({
  Bank_Txn_ID: id,
  "Transaction Date": date,
  "Reference Number": `FT${id.slice(-4)}`,
  "Money In": inOut === "in" ? String(amount) : "0",
  "Money Out": inOut === "out" ? String(amount) : "0",
  Phí: fee ? String(fee) : "",
  "Bank Account (auto)": "TCB 1903",
});

const FILE_05: Row05[] = [
  bank("BNK-2026-0001", "2026-01-12", "out", 9_000_000, 11_000),
  bank("BNK-2026-0002", "2026-01-20", "in", 50_000_000),
  bank("BNK-2026-0003", "2026-02-05", "out", 1_033_000),
  bank("BNK-2026-0004", "2026-03-04", "out", 500_001),
  bank("BNK-2026-0005", "2026-04-10", "out", 1_500_000),
  bank("BNK-2026-0006", "2026-05-03", "out", 3_000_000, 5_500),
  bank("BNK-2026-0007", "2026-06-05", "out", 1_000_000),
  bank("BNK-2026-0008", "2026-08-15", "in", 20_000_000),
  bank("BNK-2026-0009", "2026-11-30", "out", 800_000),
];

const mat = (id: string, bankId: string, docType: string, docId: string, amount: number): Row06A => ({ Match_ID: id, Bank_Txn_ID: bankId, "Doc Type": docType, Doc_ID: docId, "Amount matched": String(amount), "Nguồn khớp": "Thủ công" });
const FILE_06A: Row06A[] = [
  mat("MAT-0001", "BNK-2026-0001", "EXP", "EXP-2026-0001", 9_000_000),
  mat("MAT-0002", "BNK-2026-0002", "INV", "INV-2026-001", 50_000_000),
  mat("MAT-0003", "BNK-2026-0003", "EXP", "EXP-2026-0002", 1_033_000),
  mat("MAT-0004", "BNK-2026-0004", "EXP", "EXP-2026-0003", 500_001),
  mat("MAT-0005", "BNK-2026-0005", "EXP", "EXP-2026-0004", 1_500_000),
  mat("MAT-0006", "BNK-2026-0006", "EXP", "EXP-2026-0005", 1_000_000),
  mat("MAT-0007", "BNK-2026-0006", "EXP", "EXP-2026-0006", 2_000_000),
  mat("MAT-0008", "BNK-2026-0007", "EXP", "EXP-2026-0007", 1_000_000),
];

/** Bảng B giả: 11 tháng 01–11/2026 (tháng 12 FO chưa có dữ liệu ngân hàng) — số sao kê = tổng sheet 05 của tháng. */
const MONTHS = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
function expectedB(month: string) {
  const rows = FILE_05.filter((r) => r["Transaction Date"]!.startsWith(month));
  const credit = rows.reduce((s, r) => s + Number(r["Money In"]), 0);
  const debit = rows.reduce((s, r) => s + Number(r["Money Out"]), 0);
  const fee = rows.reduce((s, r) => s + Number(r.Phí || 0), 0);
  return { credit, debit, fee };
}
let opening = 100_000_000;
const FILE_06B: Row06B[] = MONTHS.map((m) => {
  const e = expectedB(m);
  const close = opening + e.credit - e.debit - e.fee;
  const row = { Tháng: m, "Opening (sao kê)": String(opening), "Tổng ghi có (sao kê)": String(e.credit), "Tổng ghi nợ (sao kê, chưa gồm phí)": String(e.debit), "Closing (sao kê)": String(close) };
  opening = close;
  return row;
});

// ---------- Danh mục Ogs OS giả ----------

const LK04: Sheet04Lookups = {
  expenseCodes: new Set(),
  costCenters: [{ id: "cc1", code: "CC01", name: "Brand" }],
  categories: [
    { id: "fincat_cogs", code: "COGS", name: "COGS/Direct Cost" },
    { id: "fincat_ga", code: "GA", name: "G&A" },
  ],
  subCategories: [
    { id: "s_free", categoryId: "fincat_cogs", name: "Freelancer", accountCode: "6323" },
    { id: "s_pit", categoryId: "fincat_ga", name: "PIT", accountCode: "3335" },
  ],
  projects: new Map(),
  vendors: [],
  lockedMonths: new Set(),
};

function plan04(lk: Sheet04Lookups = LK04) {
  const located = locateSheet04(new Map([["04 Expense & Payment", table("04 Expense & Payment", FO_EXPENSE_COLUMNS, FILE_04)]]));
  assert.ok(located.ok);
  return planSheet04Import(located.rows, lk);
}

function foFile() {
  const sheets = new Map([
    ["05 Bank Transactions", table("05 Bank Transactions", SHEET05_COLUMNS, FILE_05)],
    ["06 Bank Reconciliation", sheet06Table(FILE_06A, FILE_06B)],
  ]);
  const s05 = locateFoSheet05(sheets);
  const s06 = locateSheet06(sheets);
  assert.ok(s05.ok && s06.ok);
  return { sheet05: s05.rows, sheet06A: s06.a, sheet06B: s06.b };
}

/** Sau khi lưu sheet 04 + CEO duyệt (toàn bộ đã Đã duyệt), chưa có đợt chi. `paid` = đợt chi đã có (lần nhập ngân hàng trước). */
function bankLookups(created: ReturnType<typeof plan04>, state: { banks?: Sheet05Source[]; matches?: MatchSource[]; paid?: Map<string, number>; bankPaid?: Map<string, number> } = {}): FoLookups {
  const payable = new Map(created.rows.map((r) => [r.code.toUpperCase(), r.payable ?? 0]));
  const banks = state.banks ?? [];
  const sheet = [...buildSheet05(banks, null, new Map()).values()];
  const matches = buildSheet06A(state.matches ?? []);
  const statementRows = buildSheet06B(
    FILE_06B.map((b) => ({ month: b.Tháng!, opening: Number(b["Opening (sao kê)"]), totalCredit: Number(b["Tổng ghi có (sao kê)"]), totalDebit: Number(b["Tổng ghi nợ (sao kê, chưa gồm phí)"]), closing: Number(b["Closing (sao kê)"]) })),
    [],
  );
  return {
    sheet05: {
      byCode: new Map(sheet.map((r) => [String(r.Bank_Txn_ID).toUpperCase(), r])),
      byKey: new Map(sheet.map((r) => [sheet05Key(String(r["Transaction Date"]), r["Reference Number"] as string | null, Number(r["Money In"]), Number(r["Money Out"])), String(r.Bank_Txn_ID)])),
      lockedMonths: new Set(),
    },
    bankDates: new Map(sheet.map((r) => [String(r.Bank_Txn_ID).toUpperCase(), String(r["Transaction Date"])])),
    matches: new Map(matches.map((m) => [m.code.toUpperCase(), { record: m.record, legacy: m.legacy }])),
    invoiceCodes: new Set(["INV-2026-001"]),
    expenseCodes: new Set(payable.keys()),
    unapprovedExpenseCodes: new Set(),
    expenseMoney: new Map(
      created.creates.map((c) => [c.code.toUpperCase(), { payable: payable.get(c.code.toUpperCase())!, paid: state.paid?.get(c.code) ?? 0, date: c.date, fx: (c.fxFeeAmount ?? 0) > 0 }]),
    ),
    bankPayments: new Map(banks.filter((b) => b.direction === "OUT").map((b) => [b.code.toUpperCase(), { amount: b.amount, allocated: state.bankPaid?.get(b.code) ?? 0 }])),
    statements: state.banks ? new Map(statementRows.filter((m) => m.hasStatement).map((m) => [m.month, monthInputsOf(m.record)])) : new Map(),
    lockedMonths: new Set(),
  };
}

test("sheet 03: loại theo chữ đầu — Dịch vụ… / Đặt cọc… / Deposit… nhận được, chữ khác báo lỗi (AC8)", () => {
  assert.equal(parseRevenueType("Dịch vụ Tháng 12-fixed fee"), "REVENUE");
  assert.equal(parseRevenueType("  dịch  vụ Tháng 11 "), "REVENUE");
  assert.equal(parseRevenueType("Deposit T10"), "DEPOSIT");
  assert.equal(parseRevenueType("Đặt cọc đợt 1"), "DEPOSIT");
  assert.equal(parseRevenueType("Stragetic Plan"), null);
  assert.equal(parseRevenueType(""), null);
  assert.equal(parseRevenueType("Thu nhập tài chính"), "FINANCIAL_INCOME");
});

test("AC1 sheet 04: 8 dòng FO lưu được (7 Approved + 1 trống), không sinh thêm khoản nộp thuế", () => {
  const p = plan04();
  // Cảnh báo = nhà cung cấp "NCC Giả" chưa có → tạo mới 1 lần cho cả 8 dòng (vẫn lưu).
  assert.deepEqual(p.counts, { NEW: 0, WARN: 8, SKIP: 0, ERROR: 0, foApproved: 7, foOther: 1 });
  assert.equal(p.creates.length, FILE_04.length);
  assert.equal(p.vendors.length, 1);
  const withVendor = plan04({ ...LK04, vendors: [{ id: "v1", code: "VEN001", name: "ncc giả" }] });
  assert.equal(withVendor.counts.NEW, 8);
  assert.equal(withVendor.vendors.length, 0);
});

test("AC1 + AC4 + AC5: nhập 05 + 06 sau khi duyệt — không bị chặn; Còn phải trả = 0 (trừ khoản trả một phần)", () => {
  const p04 = plan04();
  const plan = planFoImport(foFile(), bankLookups(p04));
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(plan.counts, { "05": { new: 9, dup: 0, error: 0 }, "06A": { new: 8, dup: 0, error: 0 }, "06B": { new: 11, dup: 0, error: 0 } });
  // Đợt chi sẽ tạo = Amount matched của từng dòng EXP → Còn phải trả theo công thức dùng chung.
  const payable = new Map(p04.rows.map((r) => [r.code, r.payable ?? 0]));
  const paid = new Map<string, number>();
  for (const m of plan.creates.matches) if (m.docType === "EXP") paid.set(m.docCode, (paid.get(m.docCode) ?? 0) + m.amount);
  const left = (code: string) => outstandingOf({ gross: payable.get(code)!, paid: paid.get(code) ?? 0 });
  assert.equal(left("EXP-2026-0001"), 0, "thuế TNCN: phải trả 9.000.000, đã trả 9.000.000");
  assert.equal(left("EXP-2026-0002"), 0, "phí ngoại tệ 3,3%: 1.033.000");
  assert.equal(left("EXP-2026-0003"), 0, "lệch 1 ₫ → Còn phải trả 0");
  assert.equal(left("EXP-2026-0004"), 500_000, "trả một phần: còn đúng phần còn lại");
  assert.equal(left("EXP-2026-0005"), 0);
  assert.equal(left("EXP-2026-0006"), 0);
  assert.equal(paymentProblem({ approvalStatus: "DA_DUYET", gross: 500_000, paid: 0 }, 500_001), null);
  assert.equal(paymentProblem({ approvalStatus: "DA_DUYET", gross: 500_000, paid: 0 }, 500_002), "overOutstanding");
});

test("AC2: Thu / Chi từng tháng 01–11/2026 (Tổng quan = Bảng B sheet 06) khớp file giả; 12/2026 chưa có dữ liệu", () => {
  const plan = planFoImport(foFile(), bankLookups(plan04()));
  const rows = buildSheet06B(
    plan.creates.months.map((m) => ({ month: m.month, ...m.values })),
    plan.creates.bank.map((b) => ({ date: b.date, moneyIn: b.direction === "IN" ? b.amount : 0, moneyOut: b.direction === "OUT" ? b.amount : 0, fee: b.fee ?? 0, feeVat: b.feeVat ?? 0 })),
  );
  const flows = bankFlowsByMonth(rows, MONTHS);
  const mismatch = flows.filter((f) => {
    const e = expectedB(f.month);
    return f.moneyIn !== e.credit || f.totalOut !== e.debit + e.fee;
  });
  assert.deepEqual(mismatch, []);
  // Số sao kê bảng B (Tổng ghi có / ghi nợ) = tổng sheet 05 của tháng.
  for (const m of plan.creates.months) {
    const e = expectedB(m.month);
    assert.equal(m.values.totalCredit, e.credit, m.month);
    assert.equal(m.values.totalDebit, e.debit, m.month);
  }
  const dec = bankBalanceOf(rows, "2026-12");
  assert.equal(dec.hasActivity, false, "Tháng 12/2026 → Chưa có dữ liệu");
});

test("AC3: nhập lại lần hai cùng các file — không thêm dòng, bản xem trước báo số dòng bỏ qua / đã có", () => {
  const p04 = plan04();
  const again04 = plan04({ ...LK04, expenseCodes: new Set(p04.creates.map((c) => c.code.toUpperCase())) });
  assert.equal(again04.creates.length, 0);
  assert.equal(again04.counts.SKIP, FILE_04.length);
  const first = planFoImport(foFile(), bankLookups(p04));
  const banks: Sheet05Source[] = first.creates.bank.map((b) => ({ ...b, id: b.code!, code: b.code!, sourceFile: "fo.xlsx" }));
  const bankCode = new Map(banks.map((b) => [b.code, b]));
  const matches: MatchSource[] = first.creates.matches.map((m) => ({
    id: m.code,
    code: m.code,
    bankId: m.bankCode,
    bankCode: m.bankCode,
    bankDate: bankCode.get(m.bankCode)!.date,
    docType: m.docType,
    docCode: m.docCode,
    docRecordId: m.docCode,
    docDate: null,
    docNeed: null,
    amount: m.amount,
    source: m.source,
    note: m.note,
    legacy: false,
  }));
  const paid = new Map<string, number>();
  const bankPaid = new Map<string, number>();
  for (const m of first.creates.matches) {
    if (m.docType !== "EXP") continue;
    paid.set(m.docCode, (paid.get(m.docCode) ?? 0) + m.amount);
    bankPaid.set(m.bankCode, (bankPaid.get(m.bankCode) ?? 0) + m.amount);
  }
  const second = planFoImport(foFile(), bankLookups(p04, { banks, matches, paid, bankPaid }));
  assert.deepEqual(
    [second.counts["05"].new, second.counts["06A"].new, second.counts["06B"].new],
    [0, 0, 0],
  );
  assert.deepEqual(second.errors, []);
  assert.equal(second.counts["05"].dup, 9);
  assert.equal(second.counts["06A"].dup, 8);
});

test("dòng EXP vượt Còn phải trả > 1 ₫ / BNK gắn vượt số tiền → Lỗi đúng dòng, các dòng khác vẫn lưu", () => {
  const p04 = plan04();
  const file = foFile();
  // OGS-451: trần của BNK-2026-0006 = Money Out 3.000.000 + Phí 5.500 → thêm 10 ₫ vẫn trong phần phí (qua), thêm 5.502 ₫ là vượt.
  const extra = (amount: string) => ({ ...file, sheet06A: [...file.sheet06A, { line: 99, cells: { Match_ID: "MAT-0099", Bank_Txn_ID: "BNK-2026-0006", "Doc Type": "EXP", Doc_ID: "EXP-2026-0004", "Amount matched": amount } }] });
  assert.deepEqual(planFoImport(extra("10"), bankLookups(p04)).errors, []);
  const over = extra("5502");
  const plan = planFoImport(over, bankLookups(p04));
  assert.deepEqual(
    plan.errors.map((e) => [e.key, e.issues.map((i) => i.code).join(",")]),
    [["MAT-0099", "bankOverAllocated"]],
  );
  assert.equal(plan.creates.matches.length, 8, "các dòng hợp lệ vẫn nằm trong kế hoạch lưu");
  const tooMuch = { ...file, sheet06A: file.sheet06A.map((r) => (r.cells.Match_ID === "MAT-0004" ? { ...r, cells: { ...r.cells, "Amount matched": "500002" } } : r)) };
  const p2 = planFoImport(tooMuch, bankLookups(p04));
  assert.equal(p2.errors[0]?.key, "MAT-0004");
  assert.equal(p2.errors[0]?.issues[0].code, "overOutstanding");
});

test("G5: khoản ngoại tệ trả KHÁC ngày ghi chi phí mà số VND lệch → Lỗi chênh lệch tỷ giá, không ghi âm thầm", () => {
  const p04 = plan04();
  const file = foFile();
  const lateFx = {
    ...file,
    sheet05: file.sheet05.map((r) => (r.cells.Bank_Txn_ID === "BNK-2026-0003" ? { ...r, cells: { ...r.cells, "Transaction Date": "2026-02-20", "Money Out": "1040000" } } : r)),
    sheet06A: file.sheet06A.map((r) => (r.cells.Match_ID === "MAT-0003" ? { ...r, cells: { ...r.cells, "Amount matched": "1040000" } } : r)),
  };
  const plan = planFoImport(lateFx, bankLookups(p04));
  assert.deepEqual(
    plan.errors.map((e) => [e.key, e.issues[0].code, e.issues[0].value]),
    [["MAT-0003", "fxDiff", (7_000).toLocaleString("vi-VN")]],
  );
  // Trả khác ngày nhưng đúng số → không lỗi.
  const lateSame = { ...file, sheet05: file.sheet05.map((r) => (r.cells.Bank_Txn_ID === "BNK-2026-0003" ? { ...r, cells: { ...r.cells, "Transaction Date": "2026-02-20" } } : r)) };
  assert.deepEqual(planFoImport(lateSame, bankLookups(p04)).errors, []);
  // Trả một phần khác ngày (chưa đủ Tổng phải trả) → không phải chênh lệch tỷ giá, cho qua như trả một phần.
  const latePartial = {
    ...file,
    sheet05: file.sheet05.map((r) => (r.cells.Bank_Txn_ID === "BNK-2026-0003" ? { ...r, cells: { ...r.cells, "Transaction Date": "2026-02-20", "Money Out": "500000" } } : r)),
    sheet06A: file.sheet06A.map((r) => (r.cells.Match_ID === "MAT-0003" ? { ...r, cells: { ...r.cells, "Amount matched": "500000" } } : r)),
  };
  const partial = planFoImport(latePartial, bankLookups(p04));
  assert.deepEqual(partial.errors, []);
  assert.equal(partial.creates.matches.find((m) => m.code === "MAT-0003")?.amount, 500_000);
});

test("công thức dùng chung: khoản chi cũ (không thuế TNCN / phí) ra số y như trước; 1 BNK nhiều khoản chi tối đa +1 ₫", () => {
  assert.equal(expensePayableOf({ amountExVat: 1_000_000, vatRate: 10 }), 1_100_000);
  assert.equal(expensePayableOf({ amountExVat: 1_000_000, vatRate: 10, pitWithheld: null, fxFeeAmount: null }), 1_100_000);
  assert.equal(expensePayableOf({ amountExVat: 10_000_000, vatRate: 0, pitWithheld: 1_000_000 }), 9_000_000);
  assert.equal(expensePayableOf({ amountExVat: 1_000_000, vatRate: 0, fxFeeAmount: fxFeeAmountOf(1_000_000, 3.3) }), 1_033_000);
  assert.equal(pnlExpenseAmountOf({ amountExVat: 10_000_000 }), 10_000_000, "P&L ghi số trước thuế TNCN");
  assert.equal(pnlExpenseAmountOf({ amountExVat: 1_000_000, fxFeeAmount: 33_000 }), 1_033_000, "phí ngoại tệ nằm trong chi phí của khoản");
  assert.equal(bankPaymentsOverAmount({ amount: 3_000_000, allocated: 1_000_000 }, 2_000_001), false);
  assert.equal(bankPaymentsOverAmount({ amount: 3_000_000, allocated: 1_000_000 }, 2_000_002), true);
});
