import { test } from "node:test";
import assert from "node:assert/strict";
import { Workbook } from "exceljs";
import { buildSheet05, SHEET05_COLUMNS, type Sheet05Source } from "./bank-sheet05-model";
import { buildSheet06A, buildSheet06B, SHEET06A_COLUMNS, SHEET06B_COLUMNS } from "./bank-sheet06-model";
import { colLetter, foExportFileName, foExportRows, foExportWorkbook, sheet05Cells, sheet06ACells, sheet06BCells, type FoCell, type FoExportData } from "./bank-fo-export";

// OGS-395 — Xuất Excel (FO): 2 sheet đúng tên / vị trí FO, cột (auto) + bảng B là công thức, cột nhập là giá trị, lọc tháng.

const src = (over: Partial<Sheet05Source> & Pick<Sheet05Source, "id" | "code" | "date">): Sheet05Source => ({
  txnTime: null,
  account: "TCB",
  reference: `REF-${over.id}`,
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

const BANKS = [
  src({ id: "b0", code: "BNK-2025-0009", date: "2025-12-30", amount: 100 }),
  src({ id: "b1", code: "BNK-2026-0001", date: "2026-01-05", amount: 1_000, fee: 10, statementBalance: 1_590 }),
  src({ id: "b2", code: "BNK-2026-0002", date: "2026-01-06", direction: "OUT", amount: 300 }),
  src({ id: "b3", code: "BNK-2026-0003", date: "2026-02-01", amount: 50 }),
];

function data(month: string | null): FoExportData {
  const sheets = buildSheet05(BANKS, 500, new Map([["b1", [{ amount: 1_000, docCode: "INV-2026-001" }]]]));
  const matches = buildSheet06A([
    {
      id: "m1",
      code: "MAT-0001",
      bankId: "b1",
      bankCode: "BNK-2026-0001",
      bankDate: "2026-01-05",
      docType: "INV",
      docCode: "INV-2026-001",
      docRecordId: "i1",
      docDate: "2026-01-04",
      docNeed: 1_000,
      amount: 1_000,
      source: "Thủ công",
      note: null,
      legacy: false,
    },
  ]);
  const months = buildSheet06B(
    [{ month: "2026-01", opening: 600, totalCredit: 1_000, totalDebit: 300, closing: 1_290 }],
    BANKS.map((b) => ({ date: b.date, moneyIn: b.direction === "IN" ? b.amount : 0, moneyOut: b.direction === "IN" ? 0 : b.amount, fee: b.fee ?? 0, feeVat: 0 })),
  );
  return { month, bank: [...sheets.values()], matches: matches.map((m) => m.record), months: months.map((m) => m.record) };
}

const formulaOf = (c: FoCell) => ("f" in c ? c.f : null);

test("colLetter: 1 → A, 17 → Q, 26 → Z, 27 → AA", () => {
  assert.deepEqual([1, 13, 17, 25, 26, 27].map(colLetter), ["A", "M", "Q", "Y", "Z", "AA"]);
});

test("lọc tháng: sheet 05 + bảng A theo ngày giao dịch NH, bảng B đúng tháng; dòng đầu bắt đầu từ số dư cuối tháng trước", () => {
  const all = foExportRows(data(null));
  assert.equal(all.bank.length, 4);
  assert.equal(all.opening, 500, "toàn bộ → Opening 2026-01");
  const jan = foExportRows(data("2026-01"));
  assert.deepEqual(
    jan.bank.map((r) => r.Bank_Txn_ID),
    ["BNK-2026-0001", "BNK-2026-0002"],
  );
  assert.equal(jan.opening, 600, "500 + 100 của 30/12/2025");
  assert.equal(jan.matches.length, 1);
  assert.deepEqual(
    jan.months.map((m) => m.Tháng),
    ["2026-01"],
  );
  const feb = foExportRows(data("2026-02"));
  assert.equal(feb.opening, 1_290);
  assert.equal(feb.matches.length, 0);
  assert.equal(foExportFileName("2026-01"), "OGS_FIN_05-06_2026-01.xlsx");
  assert.equal(foExportFileName(null), "OGS_FIN_05-06_ToanBo.xlsx");
});

test("sheet 05: cột (auto) là công thức (Running Balance cộng dồn từ ô trên), cột nhập là giá trị", () => {
  const rows = foExportRows(data("2026-01"));
  const first = sheet05Cells(rows.bank[0], 5, rows.opening, 5);
  const second = sheet05Cells(rows.bank[1], 6, rows.opening, 5);
  const at = (cells: FoCell[], col: (typeof SHEET05_COLUMNS)[number]) => cells[SHEET05_COLUMNS.indexOf(col)];
  assert.equal(formulaOf(at(first, "Running Balance (tính lại, auto)")), "600+J5-K5-L5-M5");
  assert.equal(formulaOf(at(second, "Running Balance (tính lại, auto)")), "O5+J6-K6-L6-M6");
  assert.equal(formulaOf(at(first, "Lệch số dư (auto)")), 'IF(N5="","",N5-O5)');
  assert.equal(formulaOf(at(first, "Period (auto)")), 'YEAR(C5)&"-"&TEXT(MONTH(C5),"00")');
  assert.match(formulaOf(at(first, "Số đã khớp (auto)"))!, /^SUMIFS\('06 Bank Reconciliation'!\$E:\$E,'06 Bank Reconciliation'!\$B:\$B,A5\)$/);
  assert.match(formulaOf(at(first, "Matching Status (auto)"))!, /'06 Bank Reconciliation'!\$N\$5,"Khớp","Chưa khớp"/);
  assert.match(formulaOf(at(first, "Chứng từ khớp (auto)"))!, /^_xlfn\.TEXTJOIN\(", ",TRUE,_xlfn\.UNIQUE\(_xlfn\._xlws\.FILTER\(/);
  assert.match(formulaOf(at(first, "Key (auto)"))!, /TRIM\(E5\)&"\|"&J5&"\|"&K5$/);
  // Số OS đã tính đi kèm công thức (hiện ngay khi mở file).
  const rb = at(first, "Running Balance (tính lại, auto)");
  assert.ok("f" in rb && rb.result === 1_590);
  // Cột nhập + cột OS lưu sẵn → giá trị.
  for (const col of ["Bank_Txn_ID", "Bank Account (auto)", "Transaction Date", "Money In", "Phí", "Nguồn file (auto)"] as const) assert.equal(formulaOf(at(first, col)), null, col);
  const formulaCols = SHEET05_COLUMNS.filter((c) => formulaOf(at(first, c)) !== null);
  assert.deepEqual(formulaCols, [
    "Running Balance (tính lại, auto)",
    "Lệch số dư (auto)",
    "Period (auto)",
    "Số đã khớp (auto)",
    "Matching Status (auto)",
    "Chứng từ khớp (auto)",
    "Key (auto)",
  ]);
});

test("sheet 06: bảng A (auto) là công thức trừ cột lấy từ sheet 03 / 04; bảng B 6 cột tính là công thức", () => {
  const d = data("2026-01");
  const a = sheet06ACells(d.matches[0], 5);
  const formulaA = SHEET06A_COLUMNS.filter((_, i) => formulaOf(a[i]) !== null);
  assert.deepEqual(formulaA, ["Ngày NH (auto)", "Tổng đã khớp cho chứng từ (auto)", "Line Status (auto)", "Key (auto)"]);
  assert.equal(formulaOf(a[SHEET06A_COLUMNS.indexOf("Tổng đã khớp cho chứng từ (auto)")]), "SUMIFS($E:$E,$C:$C,C5,$D:$D,D5)");
  assert.match(formulaOf(a[SHEET06A_COLUMNS.indexOf("Line Status (auto)")])!, /ABS\(I5-H5\)<=\$N\$5,ABS\(F5-G5\)<=\$O\$5/);
  const b = sheet06BCells(d.months[0], 5);
  const formulaB = SHEET06B_COLUMNS.filter((_, i) => formulaOf(b[i]) !== null);
  assert.deepEqual(formulaB, ["Tiền vào (sheet 05)", "Tiền ra (sheet 05)", "Phí + VAT (sheet 05)", "Closing tính lại", "Chênh lệch"]);
  assert.match(formulaOf(b[5])!, /^SUMIFS\('05 Bank Transactions'!\$J:\$J,'05 Bank Transactions'!\$C:\$C,">="&IF\(ISNUMBER\(Q5\),DATE\(YEAR\(Q5\),MONTH\(Q5\),1\),DATE\(LEFT\(Q5,4\),RIGHT\(Q5,2\),1\)\)/);
  assert.equal(formulaOf(b[8]), 'IF(R5="","",R5+V5-W5-X5)');
  assert.equal(formulaOf(b[9]), 'IF(OR(U5="",Y5=""),"",U5-Y5)');
  // Công thức chỉ tham chiếu 2 sheet của file (không sheet 03 / 04).
  for (const c of [...a, ...b]) {
    const f = formulaOf(c);
    if (f) assert.doesNotMatch(f, /'0[34] /);
  }
});

test("file .xlsx: 2 sheet đúng tên, tiêu đề hàng 4, bảng B ở Q–Z, tham số N–O, ô công thức + số OS", async () => {
  const buf = await foExportWorkbook(data("2026-01"), "Ogs OS · Kỳ 2026-01");
  const book = new Workbook();
  await book.xlsx.load(Buffer.from(buf) as unknown as ArrayBuffer);
  assert.deepEqual(
    book.worksheets.map((w) => w.name),
    ["05 Bank Transactions", "06 Bank Reconciliation"],
  );
  const ws5 = book.getWorksheet("05 Bank Transactions")!;
  assert.deepEqual(
    SHEET05_COLUMNS.map((_, i) => ws5.getCell(4, i + 1).value),
    [...SHEET05_COLUMNS],
  );
  assert.equal(ws5.getCell("A5").value, "BNK-2026-0001");
  assert.deepEqual(ws5.getCell("O5").value, { formula: "600+J5-K5-L5-M5", result: 1_590 });
  assert.equal(ws5.getCell("C5").numFmt, "dd/mm/yyyy");
  const u5 = ws5.getCell("U5").value as { formula?: string; shareType?: string; result?: unknown };
  assert.equal(u5.result, "INV-2026-001");
  assert.ok(u5.formula?.startsWith("_xlfn.TEXTJOIN"));
  const ws6 = book.getWorksheet("06 Bank Reconciliation")!;
  assert.deepEqual(
    SHEET06A_COLUMNS.map((_, i) => ws6.getCell(4, i + 1).value),
    [...SHEET06A_COLUMNS],
  );
  assert.equal(ws6.getCell("N4").value, "Sai số tiền cho phép VND");
  assert.equal(ws6.getCell("O4").value, "Sai lệch ngày cho phép");
  assert.equal(ws6.getCell("N5").value, 1);
  assert.equal(ws6.getCell("O5").value, 7);
  assert.equal(ws6.getCell("Q3").value, "Đối chiếu số dư theo sao kê tháng");
  assert.deepEqual(
    SHEET06B_COLUMNS.map((_, i) => ws6.getCell(4, 17 + i).value),
    [...SHEET06B_COLUMNS],
  );
  assert.equal(ws6.getCell("Q5").value, "2026-01");
  assert.equal(ws6.getCell("R5").value, 600);
  assert.deepEqual(ws6.getCell("Y5").value, { formula: 'IF(R5="","",R5+V5-W5-X5)', result: 1_290 });
  assert.equal((ws6.getCell("G5").value as Date).toISOString().slice(0, 10), "2026-01-04", "Ngày chứng từ = giá trị");
});
