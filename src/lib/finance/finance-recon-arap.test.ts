import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AGING_BUCKETS,
  agingBucketOf,
  buildAging,
  buildMatRows,
  dueToneOf,
  filterMatRows,
  isLineStatus,
  lineStatusOf,
  type MatBankInput,
} from "./finance-formulas";

// OGS-202: bảng MAT (Bank Reconciliation) + tuổi nợ AR / AP (AR & AP Tracker) — luật thuần trong finance-formulas.ts.

const d = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const D = d("2027-03-10");
const addDays = (date: Date, n: number) => new Date(date.getTime() + n * 86_400_000);

const bank = (over: Partial<MatBankInput> & { id: string }): MatBankInput => ({
  code: `BNK-${over.id}`,
  amount: 10_000_000,
  legs: [],
  expenses: [],
  ...over,
});

test("AC1: lần thu 10.000.000 nối giao dịch vào 10.000.000 → 1 dòng Hóa đơn, Amount matched 10.000.000, Đã khớp", () => {
  const rows = buildMatRows([bank({ id: "in1", legs: [{ id: "leg1", amount: 10_000_000, invoiceId: "inv1", invoiceCode: "INV-2027-0001" }] })]);
  assert.deepEqual(rows, [
    {
      key: "leg:leg1",
      matchId: "leg1",
      bankId: "in1",
      bankCode: "BNK-in1",
      docType: "INVOICE",
      docRecordId: "inv1",
      docId: "INV-2027-0001",
      amount: 10_000_000,
      lineStatus: "MATCHED",
    },
  ]);
});

test("AC1: khoản chi 10.000.000 nối giao dịch ra 10.000.000 → Match_ID = Doc_ID = mã khoản chi, Đã khớp", () => {
  const rows = buildMatRows([bank({ id: "out1", expenses: [{ id: "exp1", code: "EXP-2027-0001", amount: 10_000_000 }] })]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].matchId, "EXP-2027-0001");
  assert.equal(rows[0].docId, "EXP-2027-0001");
  assert.equal(rows[0].docType, "EXPENSE");
  assert.equal(rows[0].amount, 10_000_000);
  assert.equal(rows[0].lineStatus, "MATCHED");
});

test("AC2: giao dịch chưa nối chứng từ → 1 dòng Chưa khớp, Doc Type / Doc_ID / Amount trống; tổng nhỏ hơn → Khớp một phần", () => {
  const rows = buildMatRows([
    bank({ id: "free" }),
    bank({ id: "half", legs: [{ id: "l1", amount: 4_000_000, invoiceId: "i1", invoiceCode: "INV-1" }] }),
    bank({ id: "full", expenses: [{ id: "e1", code: "EXP-1", amount: 10_000_000 }] }),
  ]);
  assert.deepEqual(
    rows.map((r) => [r.bankCode, r.matchId, r.docType, r.docId, r.amount, r.lineStatus]),
    [
      ["BNK-free", null, null, null, null, "UNMATCHED"],
      ["BNK-half", "l1", "INVOICE", "INV-1", 4_000_000, "PARTIAL"],
      ["BNK-full", "EXP-1", "EXPENSE", "EXP-1", 10_000_000, "MATCHED"],
    ],
  );
  assert.deepEqual(
    filterMatRows(rows, "UNMATCHED").map((r) => r.bankCode),
    ["BNK-free"],
  );
  assert.deepEqual(
    filterMatRows(rows, "PARTIAL").map((r) => r.bankCode),
    ["BNK-half"],
  );
  assert.equal(filterMatRows(rows, null).length, 3);
});

test("1 giao dịch nối nhiều lần thu: mỗi lần thu 1 dòng, cùng Line Status của giao dịch", () => {
  const rows = buildMatRows([
    bank({
      id: "multi",
      legs: [
        { id: "a", amount: 6_000_000, invoiceId: "i1", invoiceCode: "INV-1" },
        { id: "b", amount: 4_000_000, invoiceId: "i2", invoiceCode: "INV-2" },
      ],
    }),
    bank({
      id: "multi2",
      legs: [
        { id: "c", amount: 3_000_000, invoiceId: "i1", invoiceCode: "INV-1" },
        { id: "e", amount: 3_000_000, invoiceId: "i3", invoiceCode: "INV-3" },
      ],
    }),
  ]);
  assert.deepEqual(
    rows.map((r) => [r.matchId, r.lineStatus]),
    [
      ["a", "MATCHED"],
      ["b", "MATCHED"],
      ["c", "PARTIAL"],
      ["e", "PARTIAL"],
    ],
  );
  assert.equal(new Set(rows.map((r) => r.key)).size, rows.length);
});

test("Line Status: chưa nối → Chưa khớp (kể cả giao dịch 0đ); thiếu → Khớp một phần; đủ / vượt → Đã khớp", () => {
  assert.equal(lineStatusOf(0, []), "UNMATCHED");
  assert.equal(lineStatusOf(100, []), "UNMATCHED");
  assert.equal(lineStatusOf(100, [40, 59]), "PARTIAL");
  assert.equal(lineStatusOf(100, [40, 60]), "MATCHED");
  assert.equal(lineStatusOf(100, [120]), "MATCHED");
  assert.ok(isLineStatus("PARTIAL"));
  assert.ok(!isLineStatus("partial"));
  assert.ok(!isLineStatus(undefined));
});

test("4 khoảng theo số ngày quá hạn", () => {
  assert.deepEqual([...AGING_BUCKETS], ["NOT_DUE", "OVERDUE_1_30", "OVERDUE_31_60", "OVERDUE_60_PLUS"]);
  assert.equal(agingBucketOf(0), "NOT_DUE");
  assert.equal(agingBucketOf(1), "OVERDUE_1_30");
  assert.equal(agingBucketOf(30), "OVERDUE_1_30");
  assert.equal(agingBucketOf(31), "OVERDUE_31_60");
  assert.equal(agingBucketOf(45), "OVERDUE_31_60");
  assert.equal(agingBucketOf(60), "OVERDUE_31_60");
  assert.equal(agingBucketOf(61), "OVERDUE_60_PLUS");
});

test("AC3: màu và khoảng theo hạn so với hôm nay D", () => {
  const view = buildAging(
    [
      { id: "m1", code: "D-1", label: null, dueDate: addDays(D, -1), outstanding: 1 },
      { id: "0", code: "D", label: null, dueDate: D, outstanding: 1 },
      { id: "p7", code: "D+7", label: null, dueDate: addDays(D, 7), outstanding: 1 },
      { id: "p8", code: "D+8", label: null, dueDate: addDays(D, 8), outstanding: 1 },
      { id: "none", code: "NO-DUE", label: null, dueDate: null, outstanding: 1 },
      { id: "m45", code: "D-45", label: null, dueDate: addDays(D, -45), outstanding: 1 },
      { id: "m61", code: "D-61", label: null, dueDate: addDays(D, -61), outstanding: 1 },
    ],
    D,
  );
  const by = Object.fromEntries(view.rows.map((r) => [r.code, r]));
  assert.equal(by["D-1"].tone, "red");
  assert.equal(by["D-1"].bucket, "OVERDUE_1_30");
  assert.equal(by["D-1"].daysOverdue, 1);
  assert.equal(by["D"].tone, "red");
  assert.equal(by["D"].bucket, "NOT_DUE");
  assert.equal(by["D"].daysOverdue, 0);
  assert.equal(by["D+7"].tone, "orange");
  assert.equal(by["D+7"].bucket, "NOT_DUE");
  assert.equal(by["D+8"].tone, null);
  assert.equal(by["NO-DUE"].bucket, "NOT_DUE");
  assert.equal(by["NO-DUE"].tone, null);
  assert.equal(by["NO-DUE"].dueDate, null);
  assert.equal(by["D-45"].bucket, "OVERDUE_31_60");
  assert.equal(by["D-61"].bucket, "OVERDUE_60_PLUS");
  assert.equal(by["D-61"].tone, "red");
});

test("Màu: chỉ tô khoản còn nợ > 0", () => {
  assert.equal(dueToneOf(addDays(D, -3), D, 0), null);
  assert.equal(dueToneOf(addDays(D, -3), D, -5), null);
  assert.equal(dueToneOf(addDays(D, 1), D, 1), "orange");
  assert.equal(dueToneOf(null, D, 1), null);
});

test("Tổng mỗi khoảng + bỏ khoản hết nợ + thứ tự: quá hạn lâu nhất trước, trong khoảng theo hạn, không có hạn cuối", () => {
  const view = buildAging(
    [
      { id: "a", code: "A", label: "x", dueDate: addDays(D, 5), outstanding: 1_000_000 },
      { id: "b", code: "B", label: null, dueDate: null, outstanding: 2_000_000 },
      { id: "c", code: "C", label: null, dueDate: addDays(D, -10), outstanding: 3_000_000 },
      { id: "z", code: "Z", label: null, dueDate: addDays(D, -20), outstanding: 4_000_000 },
      { id: "p", code: "PAID", label: null, dueDate: addDays(D, -90), outstanding: 0 },
      { id: "o", code: "OLD", label: null, dueDate: addDays(D, -100), outstanding: 500 },
    ],
    D,
  );
  assert.deepEqual(
    view.rows.map((r) => r.code),
    ["OLD", "Z", "C", "A", "B"],
  );
  assert.deepEqual(
    view.buckets.map((b) => [b.key, b.total, b.count]),
    [
      ["NOT_DUE", 3_000_000, 2],
      ["OVERDUE_1_30", 7_000_000, 2],
      ["OVERDUE_31_60", 0, 0],
      ["OVERDUE_60_PLUS", 500, 1],
    ],
  );
  assert.equal(view.total, 10_000_500);
  assert.equal(view.rows.find((r) => r.code === "A")?.daysLeft, 5);
  assert.equal(view.rows.find((r) => r.code === "B")?.daysLeft, null);
});
