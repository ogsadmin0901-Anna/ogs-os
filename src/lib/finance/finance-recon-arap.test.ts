import { test } from "node:test";
import assert from "node:assert/strict";
import { AGING_BUCKETS, DUE_SOON_MAX_DAYS, OVERDUE_BUCKETS, agingBucketOf, buildAging, dueToneOf, isDueSoon, isLineStatus, summarizeAging } from "./finance-formulas";

// OGS-202: tuổi nợ AR / AP (AR & AP Tracker) — luật thuần trong finance-formulas.ts. Bảng khớp của Đối soát (OGS-250): bank-sheet06-model.test.ts.

const d = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const D = d("2027-03-10");
const addDays = (date: Date, n: number) => new Date(date.getTime() + n * 86_400_000);

test("Line Status (mã API): MATCHED / UNMATCHED", () => {
  assert.ok(isLineStatus("MATCHED"));
  assert.ok(isLineStatus("UNMATCHED"));
  assert.ok(!isLineStatus("PARTIAL"));
  assert.ok(!isLineStatus("matched"));
  assert.ok(!isLineStatus(undefined));
});

test("5 khoảng theo số ngày quá hạn (OGS-405: + Không có hạn)", () => {
  assert.deepEqual([...AGING_BUCKETS], ["NOT_DUE", "OVERDUE_1_30", "OVERDUE_31_60", "OVERDUE_60_PLUS", "NO_DUE_DATE"]);
  assert.deepEqual([...OVERDUE_BUCKETS], ["OVERDUE_1_30", "OVERDUE_31_60", "OVERDUE_60_PLUS"]);
  assert.equal(agingBucketOf(0, false), "NO_DUE_DATE");
  assert.equal(agingBucketOf(45, false), "NO_DUE_DATE");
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
  assert.equal(by["NO-DUE"].bucket, "NO_DUE_DATE");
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
      ["NOT_DUE", 1_000_000, 1],
      ["OVERDUE_1_30", 7_000_000, 2],
      ["OVERDUE_31_60", 0, 0],
      ["OVERDUE_60_PLUS", 500, 1],
      ["NO_DUE_DATE", 2_000_000, 1],
    ],
  );
  // Tổng các khoảng = Tổng còn nợ.
  assert.equal(view.buckets.reduce((s, b) => s + b.total, 0), view.total);
  assert.equal(view.total, 10_000_500);
  assert.equal(view.rows.find((r) => r.code === "A")?.daysLeft, 5);
  assert.equal(view.rows.find((r) => r.code === "B")?.daysLeft, null);
});

test("OGS-405: Sắp đến hạn = còn 0–7 ngày (gồm đến hạn hôm nay), nằm trong Chưa đến hạn, không cộng thêm vào tổng", () => {
  assert.equal(DUE_SOON_MAX_DAYS, 7);
  assert.equal(isDueSoon(0, 1), true);
  assert.equal(isDueSoon(7, 1), true);
  assert.equal(isDueSoon(8, 1), false);
  assert.equal(isDueSoon(-1, 1), false, "đã quá hạn → không phải sắp đến hạn");
  assert.equal(isDueSoon(null, 1), false, "không có hạn");
  assert.equal(isDueSoon(3, 0), false, "hết nợ");
  const view = buildAging(
    [
      { id: "0", code: "D", label: null, dueDate: D, outstanding: 100 },
      { id: "3", code: "D+3", label: null, dueDate: addDays(D, 3), outstanding: 200 },
      { id: "7", code: "D+7", label: null, dueDate: addDays(D, 7), outstanding: 300 },
      { id: "8", code: "D+8", label: null, dueDate: addDays(D, 8), outstanding: 400 },
      { id: "late", code: "D-2", label: null, dueDate: addDays(D, -2), outstanding: 500 },
      { id: "none", code: "NONE", label: null, dueDate: null, outstanding: 600 },
    ],
    D,
  );
  assert.deepEqual(view.dueSoon, { total: 600, count: 3 });
  const notDue = view.buckets.find((b) => b.key === "NOT_DUE")!;
  assert.equal(notDue.total, 1_000, "Chưa đến hạn gồm cả phần sắp đến hạn");
  assert.ok(view.dueSoon.total <= notDue.total);
  assert.equal(view.total, 2_100);
  assert.equal(view.buckets.reduce((s, b) => s + b.total, 0), view.total, "Sắp đến hạn không cộng thêm");
  assert.deepEqual(
    view.rows.filter((r) => r.dueSoon).map((r) => r.code),
    ["D", "D+3", "D+7"],
  );
  // Không có hạn → nhóm riêng, đứng cuối danh sách.
  assert.equal(view.rows.at(-1)?.code, "NONE");
  assert.equal(view.rows.at(-1)?.bucket, "NO_DUE_DATE");
});

test("OGS-405: summarizeAging cộng lại đúng như buildAging (dùng cho KPI theo bộ lọc / theo bảng)", () => {
  const view = buildAging(
    [
      { id: "a", code: "A", label: null, dueDate: addDays(D, 2), outstanding: 10 },
      { id: "b", code: "B", label: null, dueDate: addDays(D, -40), outstanding: 20 },
      { id: "c", code: "C", label: null, dueDate: null, outstanding: 30 },
    ],
    D,
  );
  const s = summarizeAging(view.rows);
  assert.deepEqual(s.buckets, view.buckets);
  assert.deepEqual(s.dueSoon, view.dueSoon);
  assert.equal(s.total, view.total);
  const part = summarizeAging(view.rows.filter((r) => r.code !== "B"));
  assert.equal(part.total, 40);
  assert.equal(part.buckets.find((b) => b.key === "OVERDUE_31_60")?.total, 0);
});

test("OGS-405: thông tin thêm (detail) đi nguyên sang dòng", () => {
  const detail = { party: "Adiva", partyId: "c1", content: "Media", pic: "An", arKind: "TRADE" as const, revenueType: "REVENUE", gross: 110, allocated: 10, allocations: [] };
  const view = buildAging([{ id: "a", code: "INV-1", label: null, dueDate: D, outstanding: 100, detail }], D);
  assert.deepEqual(view.rows[0].detail, detail);
  const plain = buildAging([{ id: "b", code: "INV-2", label: null, dueDate: D, outstanding: 1 }], D);
  assert.equal("detail" in plain.rows[0], false);
});
