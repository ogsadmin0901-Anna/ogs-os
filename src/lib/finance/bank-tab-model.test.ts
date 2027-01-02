import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildSheet06B } from "./bank-sheet06-model";
import { SHEET05_COLUMNS, type Sheet05Record } from "./bank-sheet05-model";
import { needsReconPermission, parseFinanceLocation } from "./finance-catalog";
import {
  BANK_DRAWER_GROUPS,
  BANK_TABLE_COLUMNS,
  allocatedOf,
  balanceCheckRows,
  bankAccountsOf,
  bankPeriodMonths,
  bankPeriodOf,
  bankPeriodSummary,
  bankReconStatusOf,
  bankSearchMatches,
  filterBankRows,
  parseBankAccount,
  reconCounts,
  reconQueue,
  suggestionRange,
  suggestMatches,
  unallocatedOf,
  type BankTxnLike,
  type MatchCandidate,
} from "./bank-tab-model";

// OGS-404 — tab Ngân hàng & Đối soát: 4 trạng thái, 4 KPI theo Opening từ FO (không cộng dồn), hàng chờ, gợi ý khớp, gộp tab + quyền.

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

function sheet(over: Partial<Sheet05Record> = {}): Sheet05Record {
  const base = Object.fromEntries(SHEET05_COLUMNS.map((c) => [c, null])) as Sheet05Record;
  return { ...base, ...over };
}

function txn(id: string, over: Partial<BankTxnLike> & { matched?: number } = {}): BankTxnLike {
  const { matched = 0, ...rest } = over;
  return {
    id,
    code: `BNK-2026-${id}`,
    date: "2026-12-10",
    direction: "IN",
    amount: 1_000_000,
    account: "VCB 001",
    counterparty: "Công ty Ánh Dương",
    content: "Thanh toán đợt 1",
    reference: "FT123",
    sheet: sheet({ "Số đã khớp (auto)": matched, "Chứng từ khớp (auto)": matched ? "INV-2026-001" : null }),
    ...rest,
  };
}

test("AC4: 4 trạng thái đối soát theo số đã phân bổ (sai số ±1 ₫)", () => {
  assert.equal(bankReconStatusOf(1_000_000, 1_000_000), "MATCHED");
  assert.equal(bankReconStatusOf(999_999, 1_000_000), "MATCHED");
  assert.equal(bankReconStatusOf(1_000_001, 1_000_000), "MATCHED");
  assert.equal(bankReconStatusOf(0, 1_000_000), "UNMATCHED");
  assert.equal(bankReconStatusOf(400_000, 1_000_000), "PARTIAL");
  assert.equal(bankReconStatusOf(1_200_000, 1_000_000), "OVER");
  // Dòng chỉ có phí (số tiền 0) chưa phân bổ → coi như khớp (giống công thức Matching Status của sheet 05).
  assert.equal(bankReconStatusOf(0, 0), "MATCHED");
});

test("AC4: phân bổ một phần — số đã phân bổ và còn chưa phân bổ đúng; phân bổ vượt → âm", () => {
  const partial = txn("0001", { matched: 300_000 });
  assert.equal(allocatedOf(partial), 300_000);
  assert.equal(unallocatedOf(partial), 700_000);
  assert.equal(unallocatedOf(txn("0002", { matched: 1_250_000 })), -250_000);
  assert.equal(unallocatedOf(txn("0003")), 1_000_000);
});

test("AC6: bảng Giao dịch ĐÚNG 6 cột, Mã BNK cuối; drawer đủ 25 cột sheet 05 đúng thứ tự, không trùng", () => {
  assert.deepEqual([...BANK_TABLE_COLUMNS], ["date", "direction", "counterparty", "amount", "status", "code"]);
  const drawer = BANK_DRAWER_GROUPS.flatMap((g) => [...g.columns]);
  assert.deepEqual(drawer, [...SHEET05_COLUMNS]);
  assert.equal(drawer.length, 25);
});

test("AC2 + OGS-449: KPI theo kỳ — Đầu kỳ = cuối kỳ trước trên OS (kỳ đầu tiên = Opening FO), Ra gồm phí + VAT phí, Cuối = Đầu + Vào − Ra, chênh lệch với Closing sao kê", () => {
  const months = buildSheet06B(
    [
      { month: "2026-11", opening: 100_000_000, totalCredit: null, totalDebit: null, closing: 150_000_000 },
      // 12/2026: Opening từ FO KHÔNG bằng cuối tháng 11 tính lại — OGS-449: bỏ qua, lấy cuối tháng 11 trên OS.
      { month: "2026-12", opening: 200_000_000, totalCredit: null, totalDebit: null, closing: 279_000_000 },
    ],
    [
      { date: "2026-11-05", moneyIn: 60_000_000, moneyOut: 0, fee: 0, feeVat: 0 },
      { date: "2026-12-03", moneyIn: 100_000_000, moneyOut: 0, fee: 0, feeVat: 0 },
      { date: "2026-12-20", moneyIn: 0, moneyOut: 20_000_000, fee: 10_000, feeVat: 1_000 },
    ],
  );
  const nov = bankPeriodSummary(months, "2026-11");
  assert.equal(nov.opening, 100_000_000);
  assert.equal(nov.closing, 160_000_000);
  const dec = bankPeriodSummary(months, "2026-12");
  assert.equal(dec.opening, 160_000_000);
  assert.equal(dec.moneyIn, 100_000_000);
  assert.equal(dec.moneyOut, 20_000_000);
  assert.equal(dec.fees, 11_000);
  assert.equal(dec.totalOut, 20_011_000);
  assert.equal(dec.closing, 160_000_000 + 100_000_000 - 20_011_000);
  assert.equal(dec.statementClosing, 279_000_000);
  // Chênh lệch = Cuối kỳ − Closing sao kê (chỉ báo, không sửa số nào).
  assert.equal(dec.diff, 239_989_000 - 279_000_000);
  // Net cash flow (Vào − Ra) KHÔNG phải số dư.
  assert.notEqual(dec.closing, dec.moneyIn - dec.totalOut);
  // Bảng đối chiếu sao kê từng tháng vẫn theo Opening FO của chính tháng (không đổi).
  assert.equal(balanceCheckRows(months).find((r) => r.month === "2026-12")!.opening, 200_000_000);
});

test("OGS-449 (AC6): tháng chưa có Opening từ FO → Đầu kỳ = cuối tháng trước; tháng chưa có dòng Bảng B vẫn ra số dư, không báo thiếu", () => {
  const months = buildSheet06B(
    [{ month: "2026-11", opening: 100_000_000, totalCredit: null, totalDebit: null, closing: 160_000_000 }],
    [
      { date: "2026-11-05", moneyIn: 60_000_000, moneyOut: 0, fee: 0, feeVat: 0 },
      { date: "2026-12-03", moneyIn: 5_000_000, moneyOut: 0, fee: 0, feeVat: 0 },
    ],
  );
  const dec = bankPeriodSummary(months, "2026-12");
  assert.equal(dec.opening, 160_000_000);
  assert.equal(dec.closing, 165_000_000);
  assert.equal(dec.diff, null);
  assert.equal(dec.moneyIn, 5_000_000);
  // Tháng không có dòng nào trong Bảng B (vd 01/2027).
  assert.deepEqual(bankPeriodSummary(months, "2027-01"), {
    month: "2027-01",
    opening: 165_000_000,
    moneyIn: 0,
    moneyOut: 0,
    fees: 0,
    totalOut: 0,
    closing: 165_000_000,
    statementClosing: null,
    diff: null,
  });
  // Tháng trước kỳ đầu tiên → chưa có.
  assert.equal(bankPeriodSummary(months, "2026-10").opening, null);
});

test("Đối chiếu số dư: mỗi tháng Bảng B 1 dòng (mới trước); thẻ Chênh lệch số dư đếm số kỳ có chênh lệch ≠ 0", () => {
  const months = buildSheet06B(
    [
      { month: "2026-10", opening: 10, totalCredit: null, totalDebit: null, closing: 10 },
      { month: "2026-11", opening: 10, totalCredit: null, totalDebit: null, closing: 15 },
      { month: "2026-12", opening: null, totalCredit: null, totalDebit: null, closing: 99 },
    ],
    [],
  );
  assert.deepEqual(
    balanceCheckRows(months).map((r) => [r.month, r.diff]),
    [
      ["2026-12", null],
      ["2026-11", -5],
      ["2026-10", 0],
    ],
  );
  const rows = [txn("1", { matched: 1_000_000 }), txn("2", { matched: 10 }), txn("3"), txn("4"), txn("5", { matched: 2_000_000 })];
  assert.deepEqual(reconCounts(rows, months), { MATCHED: 1, PARTIAL: 1, UNMATCHED: 2, OVER: 1, diffMonths: 1 });
  // Hàng chờ: Chưa khớp + Khớp một phần (+ phân bổ vượt), giữ thứ tự.
  assert.deepEqual(
    reconQueue(rows).map((r) => r.id),
    ["2", "3", "4", "5"],
  );
});

test("lọc theo Kỳ + Tài khoản + Trạng thái; danh sách tài khoản; ô tìm không phân biệt dấu", () => {
  const rows = [
    txn("1"),
    txn("2", { account: "TCB 002", matched: 1_000_000 }),
    txn("3", { date: "2026-11-30" }),
    txn("4", { account: " VCB 001 ", matched: 200 }),
    txn("5", { account: null }),
  ];
  assert.deepEqual(
    filterBankRows(rows, { month: "2026-12", account: null, status: null }).map((r) => r.id),
    ["1", "2", "4", "5"],
  );
  assert.deepEqual(
    filterBankRows(rows, { month: "2026-12", account: "VCB 001", status: null }).map((r) => r.id),
    ["1", "4"],
  );
  assert.deepEqual(
    filterBankRows(rows, { month: "2026-12", account: null, status: "PARTIAL" }).map((r) => r.id),
    ["4"],
  );
  assert.deepEqual(bankAccountsOf(rows), ["TCB 002", "VCB 001"]);
  assert.equal(parseBankAccount("  VCB 001 "), "VCB 001");
  assert.equal(parseBankAccount(""), null);
  assert.equal(parseBankAccount("x".repeat(101)), null);
  assert.equal(parseBankAccount(["a"]), null);
  assert.ok(bankSearchMatches("anh duong", rows[0]));
  assert.ok(bankSearchMatches("ft123", rows[0]));
  assert.ok(bankSearchMatches("INV-2026-001", rows[1]));
  assert.ok(!bankSearchMatches("không có", rows[0]));
});

test("ô Kỳ: tháng hiện tại lùi về 01/2026, mới trước; kỳ đang chọn = tháng của ngày Từ", () => {
  const months = bankPeriodMonths("2026-03");
  assert.deepEqual(months, ["2026-03", "2026-02", "2026-01"]);
  assert.deepEqual(bankPeriodMonths("2027-01").slice(0, 2), ["2027-01", "2026-12"]);
  assert.equal(bankPeriodMonths("2027-01").length, 13);
  assert.deepEqual(bankPeriodMonths("2026-02", "2026-05"), ["2026-05", "2026-02", "2026-01"]);
  assert.equal(bankPeriodOf("2026-12-15"), "2026-12");
});

test("AC4: gợi ý khớp — cùng số tiền, ngày lệch ≤ 7, đúng chiều, chưa khớp đủ; khớp nhiều–một theo phần còn lại", () => {
  const docs: MatchCandidate[] = [
    { docType: "INV", code: "INV-1", date: "2026-12-08", gross: 1_000_000, matched: 0, name: "A" },
    { docType: "INV", code: "INV-2", date: "2026-12-20", gross: 1_000_000, matched: 0, name: "B" }, // lệch 10 ngày
    { docType: "INV", code: "INV-3", date: "2026-12-10", gross: 900_000, matched: 0, name: "C" }, // khác số tiền
    { docType: "EXP", code: "EXP-1", date: "2026-12-10", gross: 1_000_000, matched: 0, name: "D" }, // sai chiều
    { docType: "INV", code: "INV-4", date: "2026-12-11", gross: 1_000_000, matched: 1_000_000, name: "E" }, // đã khớp đủ
    { docType: "INV", code: "INV-5", date: null, gross: 1_000_000, matched: 0, name: "F" }, // thiếu ngày
    { docType: "INV", code: "INV-6", date: "2026-12-10", gross: 1_000_001, matched: 0, name: "G" }, // ±1 ₫
    // Nhiều–một: hóa đơn 3tr đã khớp 2tr ở giao dịch khác, còn 1tr = số tiền giao dịch này.
    { docType: "INV", code: "INV-7", date: "2026-12-04", gross: 3_000_000, matched: 2_000_000, name: "H" },
  ];
  const base = { date: "2026-12-10", direction: "IN", amount: 1_000_000, allocated: 0, linkedDocCodes: [] as string[] };
  const got = suggestMatches(base, docs);
  assert.deepEqual(
    got.map((s) => [s.code, s.dayGap, s.amount]),
    [
      ["INV-6", 0, 1_000_000],
      ["INV-1", 2, 1_000_000],
      ["INV-7", 6, 1_000_000],
    ],
  );
  // Đã nối với giao dịch này → không gợi ý lại.
  assert.deepEqual(
    suggestMatches({ ...base, linkedDocCodes: ["inv-6"] }, docs).map((s) => s.code),
    ["INV-1", "INV-7"],
  );
  // Một phần: còn 400k chưa phân bổ → chỉ chứng từ còn cần khớp 400k (hoặc tổng = số tiền giao dịch); số ghi = min(2 phần còn lại).
  const partial = suggestMatches({ ...base, allocated: 600_000 }, [...docs, { docType: "INV", code: "INV-8", date: "2026-12-09", gross: 400_000, matched: 0, name: "I" }]);
  assert.deepEqual(
    partial.map((s) => [s.code, s.amount]),
    [
      ["INV-6", 400_000],
      ["INV-8", 400_000],
      ["INV-1", 400_000],
    ],
  );
  // Đã phân bổ đủ → không gợi ý; chiều Ra → khoản chi.
  assert.deepEqual(suggestMatches({ ...base, allocated: 1_000_000 }, docs), []);
  assert.deepEqual(
    suggestMatches({ ...base, direction: "OUT" }, docs).map((s) => s.code),
    ["EXP-1"],
  );
  assert.deepEqual(suggestionRange("2026-12-30"), { from: "2026-12-23", to: "2027-01-06" });
});

test("AC1: 1 tab Ngân hàng & Đối soát — link cũ đúng sub-tab, sub-tab Đối soát cần finance.recon.view", () => {
  assert.deepEqual(parseFinanceLocation("bank"), { tab: "bank", sub: "transactions" });
  assert.deepEqual(parseFinanceLocation("reconciliation"), { tab: "bank", sub: "reconciliation" });
  assert.deepEqual(parseFinanceLocation("bank", "reconciliation"), { tab: "bank", sub: "reconciliation" });
  assert.deepEqual(parseFinanceLocation("bank", "xyz"), { tab: "bank", sub: "transactions" });
  assert.equal(needsReconPermission(parseFinanceLocation("bank")), false);
  assert.equal(needsReconPermission(parseFinanceLocation("reconciliation")), true);
  assert.equal(needsReconPermission(parseFinanceLocation("arap")), true);
  assert.equal(needsReconPermission(parseFinanceLocation("revenue")), false);
});

test("trang: ?tab=reconciliation chuyển hướng sang sub-tab Đối soát; 2 nút FO chỉ tab bank + quyền finance.bank.sheet", () => {
  const page = read("src/app/(dashboard)/finance/page.tsx");
  assert.match(page, /if \(params\.tab === "reconciliation"\) \{[\s\S]*?q\.set\("tab", "bank"\);\n\s*q\.set\("sub", "reconciliation"\);\n\s*redirect\(`\/finance\?\$\{q\.toString\(\)\}`\);/);
  // Chuyển hướng sau khi kiểm finance.view.
  assert.ok(page.indexOf("if (!viewer.canView) forbidden();") < page.indexOf('if (params.tab === "reconciliation")'));
  assert.match(page, /const canBankSheet = loc\.tab === "bank" && \(await canUseFinanceBankSheet\(session\.user\.id\)\);/);
  // Sub-tab Đối soát dựng từ loader tự kiểm finance.recon.view.
  assert.match(page, /if \(loc\.sub === "reconciliation"\) \{[\s\S]*?loadReconciliation\(\{ withOptions: canManage \}\)/);
});

test("gợi ý khớp: loader kiểm finance.recon.view TRƯỚC khi đọc, chỉ đọc; xác nhận dùng action cũ (finance.manage); khóa kỳ khi sửa phân bổ", () => {
  const queries = read("src/lib/finance/finance-queries.ts");
  assert.match(queries, /export async function loadBankMatchSuggestions\(bankId: string\): Promise<MatchSuggestion\[\]> \{\n\s*await requireFinanceRecon\(\);/);
  assert.match(queries, /export async function loadBankMonthRows\(\): Promise<MonthRow\[\]> \{\n\s*await requireFinanceView\(\);/);
  const body = queries.slice(queries.indexOf("export async function loadBankMatchSuggestions"));
  assert.doesNotMatch(body.slice(0, body.indexOf("\n}\n")), /\.(create|update|delete|upsert)\w*\(/);
  const action = read("src/actions/finance-bank-suggest.ts").replace(/\/\/[^\n]*/g, "");
  assert.doesNotMatch(action, /createFinBankMatch|\.create\(/);
  const bank = read("src/actions/finance-bank.ts");
  for (const fn of ["createFinBankMatch", "updateFinBankMatch", "deleteFinBankMatch"]) {
    const src = bank.slice(bank.indexOf(`export async function ${fn}`));
    const fnBody = src.slice(0, src.indexOf("\n}\n"));
    assert.match(fnBody, /await requireFinanceManage\(\);/, fn);
    assert.match(fnBody, /await assertPeriodsOpen\(tx, \[/, fn);
  }
  // Không ghi dữ liệu ngân hàng vào log.
  for (const f of ["src/components/finance/bank-v4-tabs.tsx", "src/lib/finance/bank-tab-model.ts", "src/actions/finance-bank-suggest.ts"]) {
    assert.doesNotMatch(read(f), /console\.(log|info|warn|error)/, f);
  }
});
