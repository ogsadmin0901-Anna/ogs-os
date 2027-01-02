import { test } from "node:test";
import assert from "node:assert/strict";
import { readXlsx } from "@/lib/import/table-reader";
import { buildSheet05, locateFoSheet05, sheet05Key, SHEET05_COLUMNS, type Sheet05Source } from "./bank-sheet05-model";
import {
  buildSheet06A,
  buildSheet06B,
  locateSheet06,
  monthInputsOf,
  parseSheetMonth,
  SHEET06A_COLUMNS,
  SHEET06B_COLUMNS,
  type MatchSource,
  type MonthStatementSource,
} from "./bank-sheet06-model";
import { diffRowId, foHasErrors, foSignature, matSeqOf, planFoImport, type FoLookups } from "./bank-fo-sheet-model";
import { foExportWorkbook } from "./bank-fo-export";

// OGS-395 — Nhập từ Sheet FO (sheet 05 + bảng A, bảng B sheet 06): đọc file, chống trùng, danh sách lệch, lỗi, khớp 2 chiều với file xuất.

const src = (over: Partial<Sheet05Source> & Pick<Sheet05Source, "id" | "code" | "date">): Sheet05Source => ({
  txnTime: null,
  account: "TCB 1903",
  reference: null,
  counterBank: null,
  counterAccount: null,
  counterparty: null,
  content: null,
  direction: "IN",
  amount: 0,
  fee: null,
  feeVat: null,
  statementBalance: null,
  cashflowCategory: null,
  reviewFlag: null,
  note: null,
  sourceFile: "OS",
  ...over,
});

const match = (over: Partial<MatchSource> & Pick<MatchSource, "code" | "bankCode" | "bankDate" | "docCode">): MatchSource => ({
  id: over.code,
  bankId: over.bankCode,
  docType: "INV",
  docRecordId: "inv1",
  docDate: "2026-01-04",
  docNeed: 1_000_000,
  amount: 1_000_000,
  source: "Thủ công",
  note: null,
  legacy: false,
  ...over,
});

interface OsState {
  banks: Sheet05Source[];
  matches: MatchSource[];
  statements: MonthStatementSource[];
  invoices?: string[];
  expenses?: string[];
  /** Khoản chi chưa Đã duyệt (OGS-403). */
  unapproved?: string[];
  locked?: string[];
}

const OS: OsState = {
  banks: [
    src({ id: "b1", code: "BNK-2026-0001", date: "2026-01-05", reference: "FT001", counterparty: "Khách A", direction: "IN", amount: 1_000_000, fee: 10_000 }),
    src({ id: "b2", code: "BNK-2026-0002", date: "2026-01-06", reference: "FT002", counterparty: "NCC B", direction: "OUT", amount: 300_000, note: "Trả NCC" }),
  ],
  matches: [match({ code: "MAT-0001", bankCode: "BNK-2026-0001", bankDate: "2026-01-05", docCode: "INV-2026-001" })],
  statements: [{ month: "2026-01", opening: 5_000_000, totalCredit: 1_000_000, totalDebit: 300_000, closing: 5_690_000 }],
  invoices: ["INV-2026-001"],
};

function view(os: OsState) {
  const sheets = buildSheet05(os.banks, os.statements.find((s) => s.month === "2026-01")?.opening ?? null, new Map());
  const bank = [...sheets.values()];
  const matches = buildSheet06A(os.matches);
  const months = buildSheet06B(
    os.statements,
    os.banks.map((b) => ({ date: b.date, moneyIn: b.direction === "IN" ? b.amount : 0, moneyOut: b.direction === "IN" ? 0 : b.amount, fee: b.fee ?? 0, feeVat: b.feeVat ?? 0 })),
  );
  return { bank, matches, months };
}

function lookups(os: OsState): FoLookups {
  const v = view(os);
  const byKey = new Map(v.bank.map((r) => [sheet05Key(String(r["Transaction Date"]), r["Reference Number"] as string | null, Number(r["Money In"]), Number(r["Money Out"])), String(r.Bank_Txn_ID)]));
  const locked = new Set(os.locked ?? []);
  return {
    sheet05: { byCode: new Map(v.bank.map((r) => [String(r.Bank_Txn_ID).toUpperCase(), r])), byKey, lockedMonths: locked },
    bankDates: new Map(v.bank.map((r) => [String(r.Bank_Txn_ID).toUpperCase(), String(r["Transaction Date"])])),
    matches: new Map(v.matches.map((m) => [m.code.toUpperCase(), { record: m.record, legacy: m.legacy }])),
    invoiceCodes: new Set((os.invoices ?? []).map((c) => c.toUpperCase())),
    expenseCodes: new Set((os.expenses ?? []).map((c) => c.toUpperCase())),
    unapprovedExpenseCodes: new Set((os.unapproved ?? []).map((c) => c.toUpperCase())),
    statements: new Map(v.months.filter((m) => m.hasStatement).map((m) => [m.month, monthInputsOf(m.record)])),
    lockedMonths: locked,
  };
}

const EMPTY: OsState = { banks: [], matches: [], statements: [], invoices: ["INV-2026-001"] };

/** Bảng sheet 05 như FO: 3 hàng đầu là tên / ghi chú, tiêu đề hàng 4, dữ liệu từ hàng 5. */
function sheet05Table(rows: Partial<Record<(typeof SHEET05_COLUMNS)[number], string>>[]): string[][] {
  return [["05 Bank Transactions"], [""], [""], [...SHEET05_COLUMNS], ...rows.map((r) => SHEET05_COLUMNS.map((c) => r[c] ?? ""))];
}

/** Bảng sheet 06 như FO: bảng A ở A–M, tham số N–O, bảng B ở Q–Z — cùng hàng tiêu đề 4. */
function sheet06Table(a: Partial<Record<(typeof SHEET06A_COLUMNS)[number], string>>[], b: Partial<Record<(typeof SHEET06B_COLUMNS)[number], string>>[]): string[][] {
  const header = [...SHEET06A_COLUMNS, "Sai số tiền cho phép VND", "Sai lệch ngày cho phép", "", ...SHEET06B_COLUMNS];
  const out: string[][] = [["06 Bank Reconciliation"], [""], ["", ...Array(15).fill(""), "Đối chiếu số dư theo sao kê tháng"], header];
  for (let i = 0; i < Math.max(a.length, b.length, 1); i++) {
    const ra = a[i] ?? {};
    const rb = b[i] ?? {};
    out.push([...SHEET06A_COLUMNS.map((c) => ra[c] ?? ""), i === 0 ? "1" : "", i === 0 ? "7" : "", "", ...SHEET06B_COLUMNS.map((c) => rb[c] ?? "")]);
  }
  return out;
}

const FILE_05 = [
  { Bank_Txn_ID: "BNK-2026-0001", "Transaction Date": "2026-01-05", "Reference Number": "FT001", "Tên đối ứng": "Khách A", "Money In": "1000000", "Money Out": "0", Phí: "10000", "Bank Account (auto)": "TCB 1903" },
  { Bank_Txn_ID: "BNK-2026-0002", "Transaction Date": "06/01/2026", "Reference Number": "FT002", "Tên đối ứng": "NCC B", "Money In": "0", "Money Out": "300000", "Ghi chú": "Trả NCC" },
  // Dòng chỉ có ô công thức kéo sẵn (FO) — không có Bank_Txn_ID → bỏ qua.
  { "Key (auto)": "||0|0", "Period (auto)": "1900-01" },
];
const FILE_06A = [{ Match_ID: "MAT-0001", Bank_Txn_ID: "BNK-2026-0001", "Doc Type": "INV", Doc_ID: "INV-2026-001", "Amount matched": "1000000", "Nguồn khớp": "Thủ công" }];
const FILE_06B = [{ Tháng: "2026-01", "Opening (sao kê)": "5000000", "Tổng ghi có (sao kê)": "1000000", "Tổng ghi nợ (sao kê, chưa gồm phí)": "300000", "Closing (sao kê)": "5690000" }];

function fileOf(t05 = sheet05Table(FILE_05), t06 = sheet06Table(FILE_06A, FILE_06B)) {
  const sheets = new Map([
    ["03 Revenue & Invoice", [["x"]]],
    ["05 Bank Transactions", t05],
    ["06 Bank Reconciliation", t06],
  ]);
  const s05 = locateFoSheet05(sheets);
  const s06 = locateSheet06(sheets);
  assert.ok(s05.ok && s06.ok);
  return { sheet05: s05.rows, sheet06A: s06.a, sheet06B: s06.b };
}

test("đọc file FO: sheet 05 tiêu đề hàng 4, chỉ dòng có Bank_Txn_ID; sheet 06 bảng A (A–M) + bảng B (Q–Z) theo tên cột", () => {
  const f = fileOf();
  assert.deepEqual(
    f.sheet05.map((r) => [r.line, r.cells.Bank_Txn_ID]),
    [
      [5, "BNK-2026-0001"],
      [6, "BNK-2026-0002"],
    ],
  );
  assert.equal(f.sheet06A.length, 1);
  assert.equal(f.sheet06A[0].line, 5);
  assert.equal(f.sheet06A[0].cells.Doc_ID, "INV-2026-001");
  assert.equal(f.sheet06B.length, 1);
  assert.equal(f.sheet06B[0].cells["Opening (sao kê)"], "5000000");
});

test("file thiếu sheet / sai tiêu đề → lỗi, không đọc dòng nào", () => {
  const only06 = new Map([["06 Bank Reconciliation", sheet06Table(FILE_06A, FILE_06B)]]);
  assert.deepEqual(locateFoSheet05(only06), { ok: false, error: "missingSheet05" });
  // Sheet đầu là sao kê nhưng không tên "05" → vẫn báo thiếu (không đoán như Nhập sao kê).
  assert.deepEqual(locateFoSheet05(new Map([["Sheet1", sheet05Table(FILE_05)]])), { ok: false, error: "missingSheet05" });
  const noId = sheet05Table(FILE_05).map((r) => r.slice(1));
  assert.deepEqual(locateFoSheet05(new Map([["05 Bank Transactions", noId]])), { ok: false, error: "badHeader05" });
  assert.deepEqual(locateSheet06(new Map([["05 Bank Transactions", sheet05Table(FILE_05)]])), { ok: false, error: "missingSheet06" });
  const badA = sheet06Table(FILE_06A, FILE_06B).map((r, i) => (i === 3 ? r.map((h) => (h === "Doc_ID" ? "Chứng từ" : h)) : r));
  assert.deepEqual(locateSheet06(new Map([["06 Bank Reconciliation", badA]])), { ok: false, error: "badHeader06A" });
  const badB = sheet06Table(FILE_06A, FILE_06B).map((r, i) => (i === 3 ? r.map((h) => (h === "Closing (sao kê)" ? "Closing" + "x" : h)) : r));
  assert.deepEqual(locateSheet06(new Map([["06 Bank Reconciliation", badB]])), { ok: false, error: "badHeader06B" });
});

test("ô Tháng: YYYY-MM, MM/YYYY, ngày, số ngày Excel → YYYY-MM; sai → null", () => {
  assert.equal(parseSheetMonth("2026-01"), "2026-01");
  assert.equal(parseSheetMonth("1/2026"), "2026-01");
  assert.equal(parseSheetMonth("12/2026"), "2026-12");
  assert.equal(parseSheetMonth("2026-02-01"), "2026-02");
  assert.equal(parseSheetMonth("01/03/2026"), "2026-03");
  assert.equal(parseSheetMonth("46023"), "2026-01");
  assert.equal(parseSheetMonth("2026-13"), null);
  assert.equal(parseSheetMonth("Tổng"), null);
});

test("AC1: OS trống → số dòng mới = số dòng có Bank_Txn_ID / Match_ID / Tháng; bảng A trỏ được tới giao dịch mới của chính file", () => {
  const plan = planFoImport(fileOf(), lookups(EMPTY));
  assert.deepEqual(plan.counts, { "05": { new: 2, dup: 0, error: 0 }, "06A": { new: 1, dup: 0, error: 0 }, "06B": { new: 1, dup: 0, error: 0 } });
  assert.equal(foHasErrors(plan), false);
  assert.deepEqual(
    plan.creates.bank.map((b) => [b.code, b.date, b.direction, b.amount, b.fee]),
    [
      ["BNK-2026-0001", "2026-01-05", "IN", 1_000_000, 10_000],
      ["BNK-2026-0002", "2026-01-06", "OUT", 300_000, null],
    ],
  );
  assert.deepEqual(plan.creates.matches, [
    { line: 5, code: "MAT-0001", bankCode: "BNK-2026-0001", docType: "INV", docCode: "INV-2026-001", amount: 1_000_000, source: "Thủ công", note: null },
  ]);
  assert.deepEqual(plan.creates.months, [{ month: "2026-01", values: { opening: 5_000_000, totalCredit: 1_000_000, totalDebit: 300_000, closing: 5_690_000 } }]);
  assert.equal(plan.diffs.length, 0);
});

test("AC2: đã nhập rồi, nhập lại cùng file → không thêm dòng nào, không lệch", () => {
  const plan = planFoImport(fileOf(), lookups(OS));
  assert.deepEqual(plan.counts, { "05": { new: 0, dup: 2, error: 0 }, "06A": { new: 0, dup: 1, error: 0 }, "06B": { new: 0, dup: 1, error: 0 } });
  assert.equal(plan.creates.bank.length + plan.creates.matches.length + plan.creates.months.length, 0);
  assert.deepEqual(plan.diffs, []);
});

test("AC3: sheet đổi số dòng đã có → nằm trong danh sách lệch (khoá, cột, số OS, số sheet); chỉ là kế hoạch — ghi đè khi người chọn", () => {
  const f05 = FILE_05.map((r, i) => (i === 0 ? { ...r, "Money In": "1200000" } : r));
  const f06A = [{ ...FILE_06A[0], "Ghi chú": "Đã đối chiếu" }];
  const f06B = [{ ...FILE_06B[0], "Closing (sao kê)": "5.890.000" }];
  const plan = planFoImport(fileOf(sheet05Table(f05), sheet06Table(f06A, f06B)), lookups(OS));
  assert.equal(foHasErrors(plan), false);
  assert.deepEqual(
    plan.diffs.map((d) => [d.id, d.diffs.map((x) => [x.col, x.os, x.file]), d.blocked]),
    [
      ["05:BNK-2026-0001", [["Money In", "1.000.000 ₫", "1.200.000 ₫"]], null],
      ["06A:MAT-0001", [["Ghi chú", "", "Đã đối chiếu"]], null],
      ["06B:2026-01", [["Closing (sao kê)", "5.690.000 ₫", "5.890.000 ₫"]], null],
    ],
  );
  const bank = plan.updates.get(diffRowId("05", "BNK-2026-0001"));
  assert.deepEqual(bank, { table: "05", code: "BNK-2026-0001", osDate: "2026-01-05", patch: { direction: "IN", amount: 1_200_000 } });
  const mat = plan.updates.get("06A:MAT-0001");
  assert.ok(mat && mat.table === "06A" && mat.plan.noteOnly && mat.plan.note === "Đã đối chiếu");
  assert.deepEqual(plan.updates.get("06B:2026-01"), { table: "06B", plan: { month: "2026-01", patch: { closing: 5_890_000 } } });
  // Chữ ký thay đổi khi kế hoạch khác (dữ liệu đổi giữa lúc xem và lúc lưu).
  assert.notEqual(foSignature(plan), foSignature(planFoImport(fileOf(), lookups(OS))));
});

test("dòng lệch rơi vào tháng đã chốt → không cho chọn (lý do), không có trong cập nhật", () => {
  const f05 = FILE_05.map((r, i) => (i === 1 ? { ...r, "Ghi chú": "Sửa" } : r));
  const f06B = [{ ...FILE_06B[0], "Opening (sao kê)": "4000000" }];
  const plan = planFoImport(fileOf(sheet05Table(f05), sheet06Table(FILE_06A, f06B)), lookups({ ...OS, locked: ["2026-01"] }));
  assert.deepEqual(
    plan.diffs.map((d) => [d.id, d.blocked]),
    [
      ["05:BNK-2026-0002", { reason: "periodLocked", value: "2026-01" }],
      ["06B:2026-01", { reason: "periodLocked", value: "2026-01" }],
    ],
  );
  assert.equal(plan.updates.size, 0);
  // Đổi ngày giao dịch sang tháng đã chốt cũng bị chặn.
  const moved = FILE_05.map((r, i) => (i === 1 ? { ...r, "Transaction Date": "2026-02-02" } : r));
  const p2 = planFoImport(fileOf(sheet05Table(moved)), lookups({ ...OS, locked: ["2026-02"] }));
  assert.deepEqual(p2.diffs[0].blocked, { reason: "periodLocked", value: "2026-02" });
});

test("bảng A trỏ tới Bank_Txn_ID / chứng từ chưa có → lỗi từng dòng (cả lần nhập không lưu)", () => {
  const a = [
    { Match_ID: "MAT-0100", Bank_Txn_ID: "BNK-2026-0999", "Doc Type": "INV", Doc_ID: "INV-2026-001", "Amount matched": "5000" },
    { Match_ID: "MAT-0101", Bank_Txn_ID: "BNK-2026-0001", "Doc Type": "EXP", Doc_ID: "EXP-2026-0009", "Amount matched": "5000" },
    { Match_ID: "MAT-0102", Bank_Txn_ID: "BNK-2026-0001", "Doc Type": "XYZ", Doc_ID: "A1", "Amount matched": "0" },
    { Match_ID: "MAT-0103", Bank_Txn_ID: "BNK-2026-0002", "Doc Type": "CAP", Doc_ID: "Góp vốn đợt 1", "Amount matched": "300.000" },
  ];
  const plan = planFoImport(fileOf(sheet05Table(FILE_05), sheet06Table(a, FILE_06B)), lookups(OS));
  assert.equal(foHasErrors(plan), true);
  assert.deepEqual(plan.counts["06A"], { new: 1, dup: 0, error: 3 });
  assert.deepEqual(
    plan.errors.map((e) => [e.table, e.line, e.key, e.issues.map((i) => i.code)]),
    [
      ["06A", 5, "MAT-0100", ["bankNotFound"]],
      ["06A", 6, "MAT-0101", ["docNotFound"]],
      ["06A", 7, "MAT-0102", ["badDocType", "amountPositive"]],
    ],
  );
  // CAP / TD / OTH: Doc_ID tự do.
  assert.equal(plan.creates.matches[0].docCode, "Góp vốn đợt 1");
});

test("OGS-403: dòng khớp EXP của khoản chi chưa duyệt → lỗi ngay ở xem trước; đổi chứng từ sang khoản chưa duyệt → bị chặn", () => {
  const os = { ...OS, expenses: ["EXP-2026-0001", "EXP-2026-0002"], unapproved: ["EXP-2026-0002"] };
  const a = [
    { Match_ID: "MAT-0200", Bank_Txn_ID: "BNK-2026-0002", "Doc Type": "EXP", Doc_ID: "exp-2026-0002", "Amount matched": "100000" },
    { Match_ID: "MAT-0201", Bank_Txn_ID: "BNK-2026-0002", "Doc Type": "EXP", Doc_ID: "EXP-2026-0001", "Amount matched": "100000" },
  ];
  const plan = planFoImport(fileOf(sheet05Table(FILE_05), sheet06Table(a, FILE_06B)), lookups(os));
  assert.equal(foHasErrors(plan), true);
  assert.deepEqual(
    plan.errors.map((e) => [e.key, e.issues.map((i) => [i.code, i.value])]),
    [["MAT-0200", [["expenseNotApproved", "exp-2026-0002"]]]],
  );
  assert.deepEqual(plan.creates.matches.map((m) => m.code), ["MAT-0201"]);
  // Dòng đã có (INV) đổi sang EXP chưa duyệt → không cho chọn cập nhật; đổi sang EXP đã duyệt → được.
  const toUnapproved = planFoImport(fileOf(sheet05Table(FILE_05), sheet06Table([{ ...FILE_06A[0], "Doc Type": "EXP", Doc_ID: "EXP-2026-0002" }], FILE_06B)), lookups(os));
  assert.equal(foHasErrors(toUnapproved), false);
  assert.deepEqual(toUnapproved.diffs[0].blocked, { reason: "expenseNotApproved", value: "EXP-2026-0002" });
  assert.equal(toUnapproved.updates.size, 0);
  const toApproved = planFoImport(fileOf(sheet05Table(FILE_05), sheet06Table([{ ...FILE_06A[0], "Doc Type": "EXP", Doc_ID: "EXP-2026-0001" }], FILE_06B)), lookups(os));
  assert.equal(toApproved.diffs[0].blocked, null);
  assert.ok(toApproved.updates.has("06A:MAT-0001"));
});

test("dòng khớp OS (cũ): chỉ cập nhật được Ghi chú; đổi số → bị chặn (legacy)", () => {
  const os = { ...OS, matches: [{ ...OS.matches[0], legacy: true, source: "OS (cũ)" }] };
  const amount = planFoImport(fileOf(sheet05Table(FILE_05), sheet06Table([{ ...FILE_06A[0], "Amount matched": "900000" }], FILE_06B)), lookups(os));
  assert.deepEqual(amount.diffs[0].blocked, { reason: "legacy" });
  assert.equal(amount.updates.size, 0);
  const note = planFoImport(fileOf(sheet05Table(FILE_05), sheet06Table([{ ...FILE_06A[0], "Ghi chú": "ok" }], FILE_06B)), lookups(os));
  assert.equal(note.diffs[0].blocked, null);
  assert.ok(note.updates.has("06A:MAT-0001"));
});

test("bảng B: tháng sai / lặp → lỗi; tháng mới có số sao kê rơi vào kỳ đã chốt → lỗi", () => {
  const b = [{ Tháng: "2026-02", "Closing (sao kê)": "1000" }, { Tháng: "Tổng" }, { Tháng: "03/2026" }, { Tháng: "2026-03", "Opening (sao kê)": "abc" }];
  const plan = planFoImport(fileOf(sheet05Table(FILE_05), sheet06Table(FILE_06A, b)), lookups({ ...OS, locked: ["2026-02"] }));
  assert.deepEqual(
    plan.errors.map((e) => [e.key, e.issues.map((i) => i.code)]),
    [
      ["2026-02", ["periodLocked"]],
      ["Tổng", ["badMonth"]],
      ["03/2026", ["duplicateMonthInFile"]],
      ["2026-03", ["duplicateMonthInFile", "badMoney"]],
    ],
  );
});

test("bảng B: dòng chỉ có Tháng, 4 ô sao kê trống, OS chưa có sao kê → bỏ qua (không tạo, không lỗi) kể cả tháng đã chốt", () => {
  const b = [FILE_06B[0], { Tháng: "2026-02" }, { Tháng: "2026-03" }];
  const plan = planFoImport(fileOf(sheet05Table(FILE_05), sheet06Table(FILE_06A, b)), lookups({ ...OS, locked: ["2026-02"] }));
  assert.equal(foHasErrors(plan), false, JSON.stringify(plan.errors));
  assert.deepEqual(plan.counts["06B"], { new: 0, dup: 3, error: 0 });
  assert.deepEqual(plan.creates.months, []);
  assert.deepEqual(plan.diffs, []);
});

test("sheet 05 trùng giao dịch OS theo Key nhưng khác mã → bảng A trỏ mã FO được đổi sang mã OS, không báo chưa có", () => {
  const t05 = sheet05Table(FILE_05.map((r, i) => (i === 0 ? { ...r, Bank_Txn_ID: "FO-0001" } : r)));
  const a = [{ ...FILE_06A[0], Match_ID: "MAT-0200", Bank_Txn_ID: "FO-0001", "Amount matched": "5000" }];
  const plan = planFoImport(fileOf(t05, sheet06Table(a, FILE_06B)), lookups(OS));
  assert.equal(foHasErrors(plan), false, JSON.stringify(plan.errors));
  assert.equal(plan.counts["05"].dup, 2);
  assert.equal(plan.creates.matches.length, 1);
  assert.equal(plan.creates.matches[0].bankCode, "BNK-2026-0001");
  // Dòng bảng A đã có, file ghi mã FO của cùng giao dịch → không tính là lệch.
  const same = planFoImport(fileOf(t05, sheet06Table([{ ...FILE_06A[0], Bank_Txn_ID: "FO-0001" }], FILE_06B)), lookups(OS));
  assert.deepEqual(same.diffs, []);
});

test("Bank_Txn_ID / Match_ID lặp trong file → lỗi", () => {
  const a = [FILE_06A[0], { ...FILE_06A[0], Bank_Txn_ID: "BNK-2026-0002" }];
  const plan = planFoImport(fileOf(sheet05Table([FILE_05[0], { ...FILE_05[1], Bank_Txn_ID: "BNK-2026-0001" }]), sheet06Table(a, FILE_06B)), lookups(EMPTY));
  assert.ok(plan.errors.some((e) => e.table === "05" && e.issues.some((i) => i.code === "duplicateIdInFile")));
  assert.equal(plan.errors.filter((e) => e.table === "06A").length, 2);
});

test("matSeqOf: MAT-NNNN → số; mẫu khác → null", () => {
  assert.equal(matSeqOf("MAT-0042"), 42);
  assert.equal(matSeqOf("mat-7"), 7);
  assert.equal(matSeqOf("M-1"), null);
});

test("khớp 2 chiều: file Xuất Excel (FO) đọc lại bằng Nhập từ Sheet → không dòng mới, không lệch, không lỗi", async () => {
  const v = view(OS);
  const buf = await foExportWorkbook({ month: null, bank: v.bank, matches: v.matches.map((m) => m.record), months: v.months.map((m) => m.record) }, "Ogs OS · Toàn bộ");
  const sheets = readXlsx(Buffer.from(buf));
  const s05 = locateFoSheet05(sheets);
  const s06 = locateSheet06(sheets);
  assert.ok(s05.ok && s06.ok);
  assert.equal(s05.rows[0].line, 5);
  const plan = planFoImport({ sheet05: s05.rows, sheet06A: s06.a, sheet06B: s06.b }, lookups(OS));
  assert.equal(foHasErrors(plan), false, JSON.stringify(plan.errors));
  assert.deepEqual(plan.counts, { "05": { new: 0, dup: 2, error: 0 }, "06A": { new: 0, dup: 1, error: 0 }, "06B": { new: 0, dup: 1, error: 0 } });
  assert.deepEqual(plan.diffs, []);
  // Cùng file nhập vào OS trống → đủ dòng (AC1).
  const fresh = planFoImport({ sheet05: s05.rows, sheet06A: s06.a, sheet06B: s06.b }, lookups(EMPTY));
  assert.deepEqual(
    [fresh.counts["05"].new, fresh.counts["06A"].new, fresh.counts["06B"].new],
    [2, 1, 1],
  );
});

test("khớp 2 chiều: tháng có giao dịch, chưa nhập sao kê, đã chốt → nhập lại file xuất không lỗi, không thêm dòng", async () => {
  const os: OsState = {
    ...OS,
    banks: [...OS.banks, src({ id: "b3", code: "BNK-2026-0003", date: "2026-02-03", reference: "FT003", direction: "IN", amount: 200_000 })],
    locked: ["2026-01", "2026-02"],
  };
  const v = view(os);
  assert.ok(v.months.some((m) => m.month === "2026-02" && !m.hasStatement));
  const buf = await foExportWorkbook({ month: null, bank: v.bank, matches: v.matches.map((m) => m.record), months: v.months.map((m) => m.record) }, "Ogs OS · Toàn bộ");
  // Chỉ đọc sheet 05 / 06 (nguồn file FO).
  const sheets = readXlsx(Buffer.from(buf), (n) => /^0[56]/.test(n));
  assert.deepEqual([...sheets.keys()], ["05 Bank Transactions", "06 Bank Reconciliation"]);
  const s05 = locateFoSheet05(sheets);
  const s06 = locateSheet06(sheets);
  assert.ok(s05.ok && s06.ok);
  assert.ok(s06.b.some((r) => r.cells["Tháng"] === "2026-02"));
  const plan = planFoImport({ sheet05: s05.rows, sheet06A: s06.a, sheet06B: s06.b }, lookups(os));
  assert.equal(foHasErrors(plan), false, JSON.stringify(plan.errors));
  assert.deepEqual(plan.counts, { "05": { new: 0, dup: 3, error: 0 }, "06A": { new: 0, dup: 1, error: 0 }, "06B": { new: 0, dup: 2, error: 0 } });
  assert.deepEqual(plan.diffs, []);
  assert.deepEqual(plan.creates, { bank: [], matches: [], months: [] });
});

test("OGS-446: nhập lại 05/06 — Match_ID FO đã bị OS tự cấp cho dòng khớp KHÁC (khác giao dịch + chứng từ) → dòng Mới, OS cấp mã mới; cùng nội dung khác mã → đã có; đẩy bộ đếm MAT theo mọi dòng", () => {
  const os: OsState = {
    ...OS,
    banks: [...OS.banks, src({ id: "b3", code: "BNK-2026-0003", date: "2026-01-07", reference: "FT003", direction: "IN", amount: 500_000 })],
    // MAT-0002: OS tự cấp khi khớp tay ở Đối soát (FO dùng MAT-0002 cho dòng khác, lần nhập trước bị bỏ qua vì chứng từ chưa có).
    matches: [...OS.matches, match({ code: "MAT-0002", bankCode: "BNK-2026-0003", bankDate: "2026-01-07", docCode: "INV-2026-003", amount: 500_000 })],
    invoices: ["INV-2026-001", "INV-2026-002", "INV-2026-003"],
  };
  const a = [
    FILE_06A[0],
    { Match_ID: "MAT-0002", Bank_Txn_ID: "BNK-2026-0002", "Doc Type": "INV", Doc_ID: "INV-2026-002", "Amount matched": "300000" },
    // Cùng nội dung với MAT-0002 của OS (khớp tay) nhưng mã FO khác → đã có, không tạo dòng thứ 2.
    { Match_ID: "MAT-0005", Bank_Txn_ID: "BNK-2026-0003", "Doc Type": "INV", Doc_ID: "INV-2026-003", "Amount matched": "500000" },
    // Chứng từ chưa có → Lỗi, bỏ qua — nhưng số MAT vẫn được giữ chỗ.
    { Match_ID: "MAT-0009", Bank_Txn_ID: "BNK-2026-0002", "Doc Type": "EXP", Doc_ID: "EXP-2026-0999", "Amount matched": "1" },
  ];
  const plan = planFoImport(fileOf(sheet05Table(FILE_05), sheet06Table(a, FILE_06B)), lookups(os));
  assert.deepEqual(plan.counts["06A"], { new: 1, dup: 2, error: 1 });
  assert.deepEqual(
    plan.creates.matches.map((m) => [m.code, m.renumber ?? false, m.bankCode, m.docCode, m.amount]),
    [["MAT-0002", true, "BNK-2026-0002", "INV-2026-002", 300_000]],
  );
  assert.deepEqual(plan.diffs, []);
  assert.equal(plan.reserveMatchSeq, 9);
  // Lưu xong, nhập lại cùng file: dòng renumber đã có trên OS với mã mới (MAT-0010) → theo nội dung là đã có, không tạo lại.
  const after: OsState = {
    ...os,
    matches: [...os.matches, match({ code: "MAT-0010", bankCode: "BNK-2026-0002", bankDate: "2026-01-06", docCode: "INV-2026-002", amount: 300_000 })],
  };
  const again = planFoImport(fileOf(sheet05Table(FILE_05), sheet06Table(a, FILE_06B)), lookups(after));
  assert.deepEqual(again.creates.matches, []);
  assert.deepEqual(again.counts["06A"], { new: 0, dup: 3, error: 1 });
});

test("OGS-446: Match_ID đã có, file đổi CHỈ chứng từ (cùng giao dịch) → vẫn là dòng đã có bị sửa (danh sách lệch), không tạo mới", () => {
  const os: OsState = { ...OS, invoices: ["INV-2026-001", "INV-2026-002"] };
  const plan = planFoImport(fileOf(sheet05Table(FILE_05), sheet06Table([{ ...FILE_06A[0], Doc_ID: "INV-2026-002" }], FILE_06B)), lookups(os));
  assert.deepEqual(plan.creates.matches, []);
  assert.deepEqual(plan.diffs.map((d) => [d.key, d.diffs.map((x) => x.col)]), [["MAT-0001", ["Doc_ID"]]]);
  assert.equal(planFoImport(fileOf(), lookups(OS)).reserveMatchSeq, 1);
});
