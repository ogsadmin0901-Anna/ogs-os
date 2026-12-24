import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MATCH_FORM_LABEL,
  SHEET06A_COLUMNS,
  SHEET06B_COLUMNS,
  SHEET06B_INPUT_COLUMNS,
  buildSheet06A,
  buildSheet06B,
  dayGap,
  formatSheet06,
  isDocType,
  lineStatusOf,
  matchingStatusOf,
  monthInputsOf,
  sheet06AExportColumns,
  sheet06BExportColumns,
  type MatchSource,
} from "./bank-sheet06-model";

const match = (over: Partial<MatchSource> & Pick<MatchSource, "id" | "code">): MatchSource => ({
  bankId: "b1",
  bankCode: "BNK-2026-0001",
  bankDate: "2026-01-05",
  docType: "INV",
  docCode: "INV-2026-001",
  docRecordId: "i1",
  docDate: "2026-01-03",
  docNeed: 6_000_000,
  amount: 6_000_000,
  source: "Thủ công",
  note: null,
  legacy: false,
  ...over,
});

test("sheet 06: bảng A 13 cột, bảng B 10 cột, đúng tên + thứ tự; file xuất cùng cột", () => {
  assert.equal(SHEET06A_COLUMNS.length, 13);
  assert.equal(SHEET06A_COLUMNS[0], "Match_ID");
  assert.equal(SHEET06A_COLUMNS[12], "Key (auto)");
  assert.equal(SHEET06B_COLUMNS.length, 10);
  assert.equal(SHEET06B_COLUMNS[9], "Chênh lệch");
  assert.equal(SHEET06B_INPUT_COLUMNS.length, 4);
  assert.deepEqual(sheet06AExportColumns().map((c) => c.header), [...SHEET06A_COLUMNS]);
  assert.deepEqual(sheet06BExportColumns().map((c) => c.header), [...SHEET06B_COLUMNS]);
  for (const label of Object.values(MATCH_FORM_LABEL)) assert.ok((SHEET06A_COLUMNS as readonly string[]).includes(label));
  assert.ok(isDocType("CAP") && isDocType("TD") && !isDocType("XYZ"));
});

test("AC5: 1 giao dịch 10.000.000 khớp 2 hóa đơn (6 + 4 triệu) → 2 dòng Khớp, sheet 05 Khớp + 2 mã chứng từ", () => {
  const rows = buildSheet06A([
    match({ id: "m1", code: "MAT-0001" }),
    match({ id: "m2", code: "MAT-0002", docCode: "INV-2026-002", docRecordId: "i2", docNeed: 4_000_000, amount: 4_000_000 }),
  ]);
  assert.deepEqual(rows.map((r) => r.lineStatus), ["Khớp", "Khớp"]);
  assert.equal(rows[0].record["Tổng đã khớp cho chứng từ (auto)"], 6_000_000);
  assert.equal(rows[0].record["Key (auto)"], "BNK-2026-0001|INV-2026-001");
  assert.equal(rows[1].record["Số chứng từ cần khớp (auto)"], 4_000_000);
  assert.equal(matchingStatusOf(10_000_000, 10_000_000, 0), "Khớp");
  assert.equal(matchingStatusOf(9_999_998, 10_000_000, 0), "Chưa khớp");
});

test("Line Status: tổng đã khớp theo chứng từ (nhiều giao dịch), sai số ±1 ₫, lệch ngày ≤ 7; CAP / TD / OTH luôn Chưa khớp", () => {
  // 1 hóa đơn trả 2 lần → tổng theo chứng từ đủ → cả 2 dòng Khớp.
  const two = buildSheet06A([
    match({ id: "m1", code: "MAT-0001", amount: 3_000_000 }),
    match({ id: "m2", code: "MAT-0002", bankId: "b2", bankCode: "BNK-2026-0002", bankDate: "2026-01-10", amount: 2_999_999 }),
  ]);
  assert.deepEqual(two.map((r) => r.lineStatus), ["Khớp", "Khớp"]);
  assert.equal(two[0].record["Tổng đã khớp cho chứng từ (auto)"], 5_999_999);
  // Thiếu tiền → Chưa khớp.
  assert.equal(buildSheet06A([match({ id: "m", code: "MAT-1", amount: 5_000_000 })])[0].lineStatus, "Chưa khớp");
  // Lệch ngày 8 → Chưa khớp; 7 → Khớp.
  assert.equal(lineStatusOf({ docTotal: 1, docNeed: 1, bankDate: "2026-01-11", docDate: "2026-01-03" }), "Chưa khớp");
  assert.equal(lineStatusOf({ docTotal: 1, docNeed: 1, bankDate: "2026-01-10", docDate: "2026-01-03" }), "Khớp");
  assert.equal(dayGap("2026-01-03", "2026-01-10"), 7);
  const cap = buildSheet06A([match({ id: "c", code: "MAT-9", docType: "CAP", docCode: "Góp vốn đợt 1", docRecordId: null, docDate: null, docNeed: null })]);
  assert.equal(cap[0].lineStatus, "Chưa khớp");
  assert.equal(cap[0].record["Số chứng từ cần khớp (auto)"], null);
});

test("AC7: bảng B — tổng sheet 05 theo tháng, Closing tính lại, Chênh lệch; tháng chưa nhập Opening để trống", () => {
  const rows = buildSheet06B(
    [
      { month: "2026-01", opening: 100_000_000, totalCredit: 15_000_000, totalDebit: 3_000_000, closing: 111_989_000 },
      { month: "2026-03", opening: null, totalCredit: null, totalDebit: null, closing: 5 },
    ],
    [
      { date: "2026-01-05", moneyIn: 10_000_000, moneyOut: 0, fee: 0, feeVat: 0 },
      { date: "2026-01-06", moneyIn: 5_000_000, moneyOut: 3_000_000, fee: 10_000, feeVat: 1_000 },
      { date: "2026-02-01", moneyIn: 0, moneyOut: 1_000, fee: 0, feeVat: 0 },
    ],
  );
  assert.deepEqual(rows.map((r) => r.month), ["2026-01", "2026-02", "2026-03"]);
  const jan = rows[0].record;
  assert.equal(jan["Tiền vào (sheet 05)"], 15_000_000);
  assert.equal(jan["Tiền ra (sheet 05)"], 3_000_000);
  assert.equal(jan["Phí + VAT (sheet 05)"], 11_000);
  assert.equal(jan["Closing tính lại"], 111_989_000);
  assert.equal(jan["Chênh lệch"], 0);
  assert.equal(rows[1].hasStatement, false);
  assert.equal(rows[1].record["Closing tính lại"], null);
  assert.equal(rows[1].record["Chênh lệch"], null);
  assert.equal(rows[2].record["Tiền vào (sheet 05)"], 0);
  assert.equal(rows[2].record["Chênh lệch"], null);
  assert.deepEqual(monthInputsOf(jan), { opening: 100_000_000, totalCredit: 15_000_000, totalDebit: 3_000_000, closing: 111_989_000 });
  assert.equal(formatSheet06("money", 0), "0 ₫");
  assert.equal(formatSheet06("money", -1_000), "-1.000 ₫");
  assert.equal(formatSheet06("date", "2026-01-05"), "05/01/2026");
  assert.equal(formatSheet06("money", null), "");
});
