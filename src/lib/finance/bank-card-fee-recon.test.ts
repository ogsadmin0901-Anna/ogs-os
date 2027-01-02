import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SHEET05_COLUMNS, amountWithFeesOf, type Sheet05Record } from "./bank-sheet05-model";
import {
  amountWithFeesOfTxn,
  bankReconStatusOf,
  reconQueue,
  suggestMatches,
  txnReconStatus,
  unallocatedOf,
  type BankTxnLike,
  type MatchCandidate,
} from "./bank-tab-model";
import { bankPaymentsOverAmount } from "./expense-tab-model";
import { unmatchedOf } from "./finance-dashboard-model";

// OGS-451 — giao dịch thẻ: đối soát so cả Money Out và Money Out + Phí + VAT phí (PO chốt Q1 = A).

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

function sheet(over: Partial<Sheet05Record> = {}): Sheet05Record {
  const base = Object.fromEntries(SHEET05_COLUMNS.map((c) => [c, null])) as Sheet05Record;
  return { ...base, ...over };
}

/** Giao dịch chiều Ra: Money Out + Phí + VAT phí + số đã phân bổ. */
function outTxn(code: string, moneyOut: number, fee: number | null, feeVat: number | null, matched = 0): BankTxnLike {
  return {
    id: code,
    code,
    date: "2026-12-22",
    direction: "OUT",
    amount: moneyOut,
    account: "VCB 001",
    counterparty: null,
    content: null,
    reference: null,
    sheet: sheet({ "Money In": 0, "Money Out": moneyOut, Phí: fee, "VAT phí": feeVat, "Số đã khớp (auto)": matched }),
  };
}

const exp = (code: string, date: string, gross: number, matched = 0): MatchCandidate => ({ docType: "EXP", code, date, gross, matched, name: "Google" });

test("mức có phí = Money Out + Phí + VAT phí; chiều Vào / Money Out 0 không cộng phí", () => {
  assert.equal(amountWithFeesOf({ direction: "OUT", amount: 190_297, fee: 5_709, feeVat: 571 }), 196_577);
  assert.equal(amountWithFeesOf({ direction: "OUT", amount: 190_297, fee: null, feeVat: null }), 190_297);
  assert.equal(amountWithFeesOf({ direction: "IN", amount: 1_000_000, fee: 11_000, feeVat: 1_100 }), 1_000_000);
  assert.equal(amountWithFeesOf({ direction: "OUT", amount: 0, fee: 11_000, feeVat: 1_100 }), 0);
  assert.equal(amountWithFeesOfTxn(outTxn("BNK-2026-0065", 190_297, 5_709, 571)), 196_577);
  // Cùng luật giữa bản từ cột sheet 05 (màn hình) và bản từ DB (trần đợt chi).
  const inTxn = { ...outTxn("BNK-IN", 0, 11_000, 1_100), direction: "IN", amount: 500_000, sheet: sheet({ "Money In": 500_000, "Money Out": 0, Phí: 11_000, "VAT phí": 1_100 }) };
  assert.equal(amountWithFeesOfTxn(inTxn), 500_000);
});

test("AC2: ví dụ 0188 — phân bổ 26.992 cho Money Out 26.130 + Phí 784 + VAT phí 78 → Đã khớp, không Chênh lệch, rời hàng chờ", () => {
  const t0188 = outTxn("BNK-2026-0188", 26_130, 784, 78, 26_992);
  assert.equal(txnReconStatus(t0188), "MATCHED");
  assert.equal(unallocatedOf(t0188), 0);
  const t0190 = outTxn("BNK-2026-0190", 26_130, 784, 78, 26_992);
  assert.deepEqual(reconQueue([t0188, t0190]), []);
});

test("AC3: chuyển khoản cũ đã phân bổ đúng Money Out, phí NH để riêng → vẫn Đã khớp", () => {
  const transfer = outTxn("BNK-2026-0050", 10_000_000, 11_000, 1_100, 10_000_000);
  assert.equal(txnReconStatus(transfer), "MATCHED");
  assert.equal(unallocatedOf(transfer), 0);
  assert.equal(bankReconStatusOf(9_999_999, 10_000_000, 10_012_100), "MATCHED");
});

test("AC5 + luật giữa 2 mức: vượt mức có phí quá 1 ₫ → Chênh lệch; giữa 2 mức → Khớp một phần; dưới Money Out giữ luật cũ", () => {
  // 26.130 + 862 = 26.992: tới 26.993 vẫn trong sai số, 26.994 là vượt.
  assert.equal(bankReconStatusOf(26_993, 26_130, 26_992), "MATCHED");
  assert.equal(bankReconStatusOf(26_994, 26_130, 26_992), "OVER");
  assert.equal(txnReconStatus(outTxn("BNK-X", 26_130, 784, 78, 27_500)), "OVER");
  assert.equal(unallocatedOf(outTxn("BNK-X", 26_130, 784, 78, 27_500)), -508);
  assert.equal(bankReconStatusOf(26_500, 26_130, 26_992), "PARTIAL");
  assert.equal(bankReconStatusOf(10_000, 26_130, 26_992), "PARTIAL");
  assert.equal(bankReconStatusOf(0, 26_130, 26_992), "UNMATCHED");
  // Không phí → y như cũ.
  assert.equal(bankReconStatusOf(1_200_000, 1_000_000), "OVER");
  assert.equal(bankReconStatusOf(400_000, 1_000_000), "PARTIAL");
  // Còn chưa phân bổ của dòng chưa khớp tính theo mức có phí (số điền sẵn của "+ Thêm phân bổ").
  assert.equal(unallocatedOf(outTxn("BNK-2026-0065", 190_297, 5_709, 571)), 196_577);
});

test("AC1: BNK-2026-0065 (190.297 + 5.709 + 571) gợi ý EXP-2026-0052 Tổng phải trả 196.577, số điền sẵn 196.577", () => {
  const txn = { date: "2026-04-01", direction: "OUT", amount: 190_297, amountWithFees: 196_577, allocated: 0, linkedDocCodes: [] };
  const docs = [exp("EXP-2026-0052", "2026-04-03", 196_577), exp("EXP-2026-0099", "2026-04-02", 250_000), exp("EXP-2026-0100", "2026-04-20", 196_577)];
  const got = suggestMatches(txn, docs);
  assert.deepEqual(
    got.map((s) => [s.code, s.amount, s.dayGap]),
    [["EXP-2026-0052", 196_577, 2]],
  );
  // Trước OGS-451 (không truyền mức có phí) → không ra gợi ý nào: đúng lỗi Anna gặp.
  assert.deepEqual(suggestMatches({ ...txn, amountWithFees: undefined }, docs), []);
  // Sai số ±1 ₫ với mức có phí.
  assert.equal(suggestMatches(txn, [exp("EXP-2026-0052", "2026-04-03", 196_578)]).length, 1);
  assert.equal(suggestMatches(txn, [exp("EXP-2026-0052", "2026-04-03", 196_579)]).length, 0);
});

test("gợi ý cách 1 (theo Money Out): khoản chi chuyển khoản = Money Out → số điền sẵn không vượt Còn phải trả (phí NH để riêng)", () => {
  const txn = { date: "2026-12-10", direction: "OUT", amount: 10_000_000, amountWithFees: 10_012_100, allocated: 0, linkedDocCodes: [] };
  const got = suggestMatches(txn, [exp("EXP-2026-0200", "2026-12-09", 10_000_000)]);
  assert.deepEqual(
    got.map((s) => [s.code, s.amount, s.docRemaining]),
    [["EXP-2026-0200", 10_000_000, 10_000_000]],
  );
  // Khoản chi đã trả một phần (đợt chi ngoài NH) → Còn phải trả nhỏ hơn → điền sẵn Còn phải trả.
  const partlyPaid = suggestMatches(txn, [exp("EXP-2026-0201", "2026-12-09", 10_000_000, 4_000_000)]);
  assert.deepEqual(
    partlyPaid.map((s) => [s.code, s.amount]),
    [["EXP-2026-0201", 6_000_000]],
  );
  const rest = suggestMatches({ ...txn, allocated: 4_000_000 }, [exp("EXP-2026-0202", "2026-12-09", 9_000_000, 3_000_000)]);
  assert.deepEqual(
    rest.map((s) => [s.code, s.amount]),
    [["EXP-2026-0202", 6_000_000]],
  );
  // Đã khớp theo Money Out (hoặc mức có phí) → không gợi ý nữa.
  assert.deepEqual(suggestMatches({ ...txn, allocated: 10_000_000 }, [exp("EXP-2026-0203", "2026-12-09", 12_100)]), []);
  assert.deepEqual(suggestMatches({ ...txn, allocated: 10_012_100 }, [exp("EXP-2026-0203", "2026-12-09", 12_100)]), []);
});

test("trần đợt chi trên 1 BNK = Money Out + Phí + VAT phí: đợt chi 196.577 cho BNK 190.297 + 6.280 được, vượt thì chặn", () => {
  const cap = amountWithFeesOf({ direction: "OUT", amount: 190_297, fee: 5_709, feeVat: 571 });
  assert.equal(bankPaymentsOverAmount({ amount: cap, allocated: 0 }, 196_577), false);
  assert.equal(bankPaymentsOverAmount({ amount: cap, allocated: 0 }, 196_579), true);
  assert.equal(bankPaymentsOverAmount({ amount: 190_297, allocated: 0 }, 196_577), true); // luật cũ chặn nhầm
});

test("Tổng quan / Chốt kỳ: giao dịch thẻ khớp đúng mức có phí không còn đếm là chưa khớp", () => {
  assert.deepEqual(
    unmatchedOf([
      { direction: "OUT", amount: 26_130, matched: 26_992, fees: 862 },
      { direction: "OUT", amount: 10_000_000, matched: 10_000_000, fees: 12_100 },
      { direction: "OUT", amount: 26_130, matched: 27_500, fees: 862 },
      { direction: "IN", amount: 26_130, matched: 26_992, fees: 862 },
    ]),
    { count: 2, amount: 1_370 + 862 },
  );
  const sql = read("src/lib/finance/period-close-queries.ts");
  assert.match(sql, /t\."amount" \+ COALESCE\(t\."fee", 0\) \+ COALESCE\(t\."fee_vat", 0\) - COALESCE\(m\.matched, 0\)/);
});

test("nối dây: truy vấn gợi ý đọc Phí / VAT phí + đợt chi; trần đợt chi và bộ nhập FO dùng mức có phí; ô chọn khoản chi có từ khoá", () => {
  const q = read("src/lib/finance/finance-queries.ts");
  assert.match(q, /fee: true,\s*feeVat: true,/);
  assert.match(q, /amountWithFees: amountWithFeesOf\(/);
  assert.match(q, /payments: \{ where: \{ deletedAt: null \}, select: \{ amount: true \} \}/);
  assert.match(q, /keywords: words\(payable, num\(e\.amountExVat\)/);
  assert.match(read("src/lib/finance/expense-payments.ts"), /bankPaymentsOverAmount\(\{ amount: cap,/);
  assert.match(read("src/actions/finance-bank-sheet.ts"), /amount: amountWithFeesOf\(b\)/);
  assert.match(read("src/lib/finance/bank-fo-sheet-model.ts"), /codeKey\(b\.code!\), amountWithFeesOf\(b\)/);
  assert.match(read("src/components/finance/recon-arap-tabs.tsx"), /Math\.min\(defaults\.amount, remaining\)/);
});
