import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BANK_FORM_LABEL,
  SHEET05_COLUMNS,
  SHEET05_NAME,
  bankSeqOf,
  buildSheet05,
  parseBankMoney,
  directionOf,
  formatSheet05,
  locateSheet05,
  parseSignedMoney,
  parseTxnDate,
  parseTxnTime,
  planSheet05Import,
  sheet05ExportColumns,
  sheet05ExportRow,
  sheet05Key,
  type Sheet05Lookups,
  type Sheet05Record,
  type Sheet05Source,
  type Sheet05Table,
} from "./bank-sheet05-model";

const src = (over: Partial<Sheet05Source> & Pick<Sheet05Source, "id" | "code" | "date">): Sheet05Source => ({
  txnTime: null,
  account: null,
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
  sourceFile: null,
  ...over,
});

test("sheet 05: đúng 25 cột, đúng tên + thứ tự của sheet; file xuất cùng cột", () => {
  assert.equal(SHEET05_NAME, "05 Bank Transactions");
  assert.equal(SHEET05_COLUMNS.length, 25);
  assert.equal(SHEET05_COLUMNS[0], "Bank_Txn_ID");
  assert.equal(SHEET05_COLUMNS[9], "Money In");
  assert.equal(SHEET05_COLUMNS[24], "Key (auto)");
  assert.equal(new Set(SHEET05_COLUMNS).size, 25);
  assert.deepEqual(sheet05ExportColumns().map((c) => c.header), [...SHEET05_COLUMNS]);
  const money = sheet05ExportColumns().filter((c) => c.kind === "vnd").map((c) => c.header);
  assert.ok(money.includes("Money In") && money.includes("Lệch số dư (auto)"));
  // Nhãn form = tên cột sheet.
  for (const label of Object.values(BANK_FORM_LABEL)) assert.ok((SHEET05_COLUMNS as readonly string[]).includes(label));
});

test("AC1: giao dịch cũ (Chiều + Số tiền) → Money In / Money Out, cột mới trống, Key tự tính", () => {
  const rows = buildSheet05(
    [
      src({ id: "a", code: "BNK-2026-0001", date: "2026-01-05", direction: "IN", amount: 10_000_000, counterparty: "Công ty A", reference: "FT001" }),
      src({ id: "b", code: "BNK-2026-0002", date: "2026-01-06", direction: "OUT", amount: 2_000_000 }),
    ],
    null,
    new Map(),
  );
  const a = rows.get("a")!;
  assert.equal(a["Money In"], 10_000_000);
  assert.equal(a["Money Out"], 0);
  assert.equal(a["Tên đối ứng"], "Công ty A");
  assert.equal(a["Phí"], null);
  assert.equal(a["Nguồn file (auto)"], null);
  assert.equal(a["Period (auto)"], "2026-01");
  assert.equal(a["Key (auto)"], "2026-01-05|FT001|10000000|0");
  assert.equal(a["Matching Status (auto)"], "Chưa khớp");
  const b = rows.get("b")!;
  assert.equal(b["Money In"], 0);
  assert.equal(b["Money Out"], 2_000_000);
  // Tiền hiện đủ số + ₫; 0 → "0 ₫"; trống → "".
  assert.equal(formatSheet05("Money In", 10_000_000), "10.000.000 ₫");
  assert.equal(formatSheet05("Money Out", 0), "0 ₫");
  assert.equal(formatSheet05("Phí", null), "");
  assert.equal(formatSheet05("Transaction Date", "2026-01-05"), "05/01/2026");
  assert.equal(sheet05ExportRow(a).length, 25);
});

test("AC2: Running Balance (tính lại) = dòng trước + vào − ra − phí − VAT phí, theo ngày → giờ; Lệch số dư = sao kê − tính lại", () => {
  const rows = buildSheet05(
    [
      src({ id: "c", code: "BNK-2026-0003", date: "2026-01-06", direction: "OUT", amount: 3_000_000, fee: 10_000, feeVat: 1_000, statementBalance: 106_989_000 }),
      src({ id: "b", code: "BNK-2026-0002", date: "2026-01-05", txnTime: "15:00:00", direction: "IN", amount: 5_000_000 }),
      src({ id: "a", code: "BNK-2026-0009", date: "2026-01-05", txnTime: "09:00:00", direction: "IN", amount: 5_000_000, statementBalance: 105_000_000 }),
    ],
    100_000_000,
    new Map(),
  );
  assert.equal(rows.get("a")!["Running Balance (tính lại, auto)"], 105_000_000);
  assert.equal(rows.get("a")!["Lệch số dư (auto)"], 0);
  assert.equal(rows.get("b")!["Running Balance (tính lại, auto)"], 110_000_000);
  assert.equal(rows.get("b")!["Lệch số dư (auto)"], null);
  assert.equal(rows.get("c")!["Running Balance (tính lại, auto)"], 106_989_000);
  assert.equal(rows.get("c")!["Lệch số dư (auto)"], 0);
  // Chưa nhập Opening → bắt đầu từ 0; sao kê lệch → hiện số lệch (âm được).
  const z = buildSheet05([src({ id: "x", code: "B1", date: "2026-02-01", direction: "OUT", amount: 500, statementBalance: -400 })], null, new Map());
  assert.equal(z.get("x")!["Running Balance (tính lại, auto)"], -500);
  assert.equal(z.get("x")!["Lệch số dư (auto)"], 100);
});

test("Số đã khớp / Matching Status / Chứng từ khớp lấy từ bảng A sheet 06", () => {
  const rows = buildSheet05(
    [src({ id: "a", code: "BNK-1", date: "2026-01-05", direction: "IN", amount: 10_000_000 })],
    0,
    new Map([["a", [{ amount: 6_000_000, docCode: "INV-2026-001" }, { amount: 4_000_000, docCode: "INV-2026-002" }]]]),
  );
  const a = rows.get("a")!;
  assert.equal(a["Số đã khớp (auto)"], 10_000_000);
  assert.equal(a["Matching Status (auto)"], "Khớp");
  assert.equal(a["Chứng từ khớp (auto)"], "INV-2026-001, INV-2026-002");
});

test("directionOf: Money In / Money Out → Chiều + Số tiền", () => {
  assert.deepEqual(directionOf(5, 0), { direction: "IN", amount: 5 });
  assert.deepEqual(directionOf(0, 7), { direction: "OUT", amount: 7 });
  assert.deepEqual(directionOf(0, 0, "IN"), { direction: "IN", amount: 0 });
});

test("đọc ô: tiền có dấu, giờ Excel, ngày kèm giờ, mã BNK", () => {
  // VND không có số lẻ: "2.000" / "10,000" là hàng nghìn; ô số Excel ("2000", "1.5") như sheet 03.
  assert.deepEqual(parseBankMoney("2.000"), { ok: true, value: 2_000 });
  assert.deepEqual(parseBankMoney("10,000 ₫"), { ok: true, value: 10_000 });
  assert.deepEqual(parseBankMoney("2000"), { ok: true, value: 2_000 });
  assert.deepEqual(parseBankMoney("1.5"), { ok: true, value: 2 });
  assert.equal(parseBankMoney("1.0000").ok, true);
  assert.equal(parseBankMoney("abc").ok, false);
  assert.deepEqual(parseSignedMoney("-1.000.000"), { ok: true, value: -1_000_000 });
  assert.deepEqual(parseSignedMoney("(2.000)"), { ok: true, value: -2_000 });
  assert.deepEqual(parseSignedMoney(""), { ok: true, value: null });
  assert.equal(parseSignedMoney("abc").ok, false);
  assert.equal(parseTxnTime("0.5"), "12:00:00");
  assert.equal(parseTxnTime("09:15:02"), "09:15:02");
  assert.equal(parseTxnTime(" "), null);
  assert.deepEqual(parseTxnDate("05/01/2026 09:15"), { ok: true, value: "2026-01-05", time: "09:15" });
  assert.deepEqual(parseTxnDate("2026-01-05"), { ok: true, value: "2026-01-05", time: null });
  assert.equal(parseTxnDate("32/13/2026").ok, false);
  assert.equal(bankSeqOf("BNK-2026-0042"), 42);
  assert.equal(bankSeqOf("VCB123"), null);
});

const HEADER = ["Bank_Txn_ID", "Transaction Date", "Thời gian lệnh", "Reference Number", "Tên đối ứng", "Description", "Money In", "Money Out", "Phí", "VAT phí", "Running Balance (sao kê)"];

function fileOf(rows: string[][]): Map<string, Sheet05Table> {
  return new Map([["05 Bank Transactions", [["Sao kê tháng 1"], HEADER, ...rows]]]);
}

const emptyLookups = (over: Partial<Sheet05Lookups> = {}): Sheet05Lookups => ({ byCode: new Map(), byKey: new Map(), lockedMonths: new Set(), ...over });

test("locateSheet05: tìm hàng tiêu đề dưới dòng tiêu đề phụ; file sai mẫu → badTemplate", () => {
  const loc = locateSheet05(fileOf([["", "05/01/2026", "", "FT1", "A", "", "1.000", "", "", "", ""]]));
  assert.ok(loc.ok);
  assert.equal(loc.rows.length, 1);
  assert.equal(loc.rows[0].line, 3);
  assert.equal(loc.rows[0].cells["Money In"], "1.000");
  assert.deepEqual(locateSheet05(new Map([["Sheet1", [["a", "b"], ["1", "2"]]]])), { ok: false, error: "badTemplate" });
});

test("AC3: nhập 4 dòng, 1 dòng trùng Key giao dịch đã có → 3 Mới + 1 Trùng; Bank_Txn_ID trống → tự cấp", () => {
  const loc = locateSheet05(
    fileOf([
      ["", "05/01/2026", "09:00:00", "FT1", "Công ty A", "Thu tiền", "10.000.000", "", "", "", "110.000.000"],
      ["", "05/01/2026", "10:00:00", "FT2", "Công ty B", "Chi", "", "2.000.000", "10.000", "1.000", ""],
      ["BNK-2026-0100", "06/01/2026", "", "FT3", "", "", "500.000", "", "", "", ""],
      ["", "04/01/2026", "", "FT0", "", "", "1.000.000", "", "", "", ""],
    ]),
  );
  assert.ok(loc.ok);
  const plan = planSheet05Import(loc.rows, emptyLookups({ byKey: new Map([[sheet05Key("2026-01-04", "FT0", 1_000_000, 0), "BNK-2026-0001"]]) }));
  assert.deepEqual(plan.counts, { NEW: 3, DUP: 1, ERROR: 0 });
  assert.deepEqual(plan.rows[3].dup, { by: "key", code: "BNK-2026-0001" });
  assert.equal(plan.creates.length, 3);
  const [a, b, c] = plan.creates;
  assert.equal(a.code, null);
  assert.equal(a.direction, "IN");
  assert.equal(a.amount, 10_000_000);
  assert.equal(a.statementBalance, 110_000_000);
  assert.equal(a.counterparty, "Công ty A");
  assert.equal(b.direction, "OUT");
  assert.equal(b.fee, 10_000);
  assert.equal(b.feeVat, 1_000);
  assert.equal(c.code, "BNK-2026-0100");
  assert.equal(c.key, "2026-01-06|FT3|500000|0");
});

test("AC4: dòng thuộc kỳ đã khóa / sai định dạng / có cả In lẫn Out → Lỗi (action không lưu cả file)", () => {
  const loc = locateSheet05(
    fileOf([
      ["", "05/01/2026", "", "FT1", "", "", "1.000", "", "", "", ""],
      ["", "05/02/2026", "", "FT2", "", "", "abc", "", "", "", ""],
      ["", "06/02/2026", "", "FT3", "", "", "1.000", "2.000", "", "", ""],
      ["", "", "", "FT4", "", "", "1.000", "", "", "", ""],
    ]),
  );
  assert.ok(loc.ok);
  const plan = planSheet05Import(loc.rows, emptyLookups({ lockedMonths: new Set(["2026-01"]) }));
  assert.deepEqual(plan.counts, { NEW: 0, DUP: 0, ERROR: 4 });
  assert.deepEqual(
    plan.rows.map((r) => r.issues.map((i) => i.code)),
    [["periodLocked"], ["badMoney"], ["bothInOut"], ["dateMissing"]],
  );
  assert.equal(plan.creates.length, 0);
});

test("mã / Key trùng nhau trong file → cả 2 dòng Lỗi; Bank_Txn_ID quá 20 ký tự → Lỗi", () => {
  const loc = locateSheet05(
    fileOf([
      ["X-1", "05/03/2026", "", "A", "", "", "1", "", "", "", ""],
      ["x-1", "06/03/2026", "", "B", "", "", "2", "", "", "", ""],
      ["", "07/03/2026", "", "C", "", "", "3", "", "", "", ""],
      ["", "07/03/2026", "", "C", "", "", "3", "", "", "", ""],
      ["123456789012345678901", "08/03/2026", "", "D", "", "", "4", "", "", "", ""],
    ]),
  );
  assert.ok(loc.ok);
  const plan = planSheet05Import(loc.rows, emptyLookups());
  assert.deepEqual(
    plan.rows.map((r) => r.issues.map((i) => i.code)),
    [["duplicateIdInFile"], ["duplicateIdInFile"], ["duplicateKeyInFile"], ["duplicateKeyInFile"], ["idTooLong"]],
  );
});

test("AC9: nhập lại đúng file đã nhập → mọi dòng Trùng, không tạo gì; Trùng theo mã thì liệt kê ô lệch", () => {
  const sources = [
    src({ id: "a", code: "BNK-2026-0001", date: "2026-01-05", reference: "FT1", direction: "IN", amount: 1_000, counterparty: "A" }),
    src({ id: "b", code: "BNK-2026-0002", date: "2026-01-06", reference: "FT2", direction: "OUT", amount: 2_000 }),
  ];
  const recs = buildSheet05(sources, null, new Map());
  const byCode = new Map<string, Sheet05Record>([...recs.values()].map((r) => [String(r.Bank_Txn_ID), r]));
  const byKey = new Map([...recs.values()].map((r) => [String(r["Key (auto)"]), String(r.Bank_Txn_ID)]));
  const loc = locateSheet05(
    fileOf([
      ["BNK-2026-0001", "05/01/2026", "", "FT1", "B", "", "1.000", "", "", "", ""],
      ["", "06/01/2026", "", "FT2", "", "", "", "2.000", "", "", ""],
    ]),
  );
  assert.ok(loc.ok);
  const plan = planSheet05Import(loc.rows, { byCode, byKey, lockedMonths: new Set(["2026-01"]) });
  assert.deepEqual(plan.counts, { NEW: 0, DUP: 2, ERROR: 0 });
  assert.equal(plan.creates.length, 0);
  assert.deepEqual(plan.rows[0].dup, { by: "id", code: "BNK-2026-0001" });
  assert.deepEqual(plan.rows[0].diffs, [{ col: "Tên đối ứng", file: "B", os: "A" }]);
  assert.deepEqual(plan.rows[1].dup, { by: "key", code: "BNK-2026-0002" });
});
