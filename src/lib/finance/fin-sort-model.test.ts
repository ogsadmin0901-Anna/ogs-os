import { test } from "node:test";
import assert from "node:assert/strict";
import { nextSort, sortRows } from "@/lib/app-shell/shell-ux-model";
import { BANK_RECON_STATUSES } from "@/lib/finance/bank-tab-model";
import { DEPOSIT_STATUSES } from "@/lib/finance/deposit-model";
import { EXPENSE_STATUS_VALUES } from "@/lib/finance/expense-tab-model";
import { INVOICE_STATUS_VALUES } from "@/lib/finance/finance-filter-model";
import {
  BANK_STATUS_SORT,
  DEPOSIT_STATUS_SORT,
  EXPENSE_STATUS_SORT,
  REVENUE_STATUS_SORT,
  alertRank,
  annexListStatusRank,
  pairSortValue,
  rankIn,
} from "./fin-sort-model";

const sameSet = (a: readonly string[], b: readonly string[]) => assert.deepEqual([...a].sort(), [...b].sort());

test("OGS-445: danh sách thứ tự Status phủ đủ mọi trạng thái, không trùng", () => {
  sameSet(REVENUE_STATUS_SORT, INVOICE_STATUS_VALUES);
  sameSet(EXPENSE_STATUS_SORT, EXPENSE_STATUS_VALUES);
  sameSet(BANK_STATUS_SORT, BANK_RECON_STATUSES);
  sameSet(DEPOSIT_STATUS_SORT, DEPOSIT_STATUSES);
});

test("OGS-445 AC5: Status lần 1 = Quá hạn → Thu một phần → Chưa thu → Đã thu đủ; lần 2 đảo lại", () => {
  const rows = ["PAID", "UNPAID", "OVERDUE", "PARTIAL", "UNPAID"] as const;
  const v = (s: (typeof rows)[number]) => rankIn(REVENUE_STATUS_SORT, s);
  assert.deepEqual(sortRows(rows, v, "asc"), ["OVERDUE", "PARTIAL", "UNPAID", "UNPAID", "PAID"]);
  assert.deepEqual(sortRows(rows, v, "desc"), ["PAID", "UNPAID", "UNPAID", "PARTIAL", "OVERDUE"]);
});

test("OGS-445 AC1: bấm Còn phải thu 2 lần → lớn nhất lên đầu; lần 3 về thứ tự cũ", () => {
  const rows = [{ id: "a", o: 5_000_000 }, { id: "b", o: 120_000_000 }, { id: "c", o: 0 }];
  let sort = nextSort(null, "outstanding");
  assert.deepEqual(sort, { key: "outstanding", dir: "asc" });
  sort = nextSort(sort, "outstanding");
  assert.equal(sortRows(rows, (r) => r.o, sort!.dir)[0].id, "b");
  assert.equal(nextSort(sort, "outstanding"), null);
});

test("OGS-445 AC2: Hạn sắp theo ngày, không có hạn luôn nằm cuối", () => {
  const rows = [{ id: "a", due: null }, { id: "b", due: "2027-01-10" }, { id: "c", due: "2026-12-31" }, { id: "d", due: "2027-01-02" }];
  assert.deepEqual(sortRows(rows, (r) => r.due, "asc").map((r) => r.id), ["c", "d", "b", "a"]);
  assert.deepEqual(sortRows(rows, (r) => r.due, "desc").map((r) => r.id), ["b", "d", "c", "a"]);
});

test("OGS-445: cột Client/Brand sắp theo tên khách rồi tới brand (tiếng Việt)", () => {
  const rows = [
    { c: "Ấn", b: "A" },
    { c: "An Bình", b: "X" },
    { c: "An", b: "Zeta" },
    { c: null, b: "Lẻ" },
    { c: "An", b: "Beta" },
    { c: "Adiva", b: null },
  ];
  const sorted = sortRows(rows, (r) => pairSortValue(r.c, r.b), "asc").map((r) => `${r.c}/${r.b}`);
  assert.deepEqual(sorted, ["Adiva/null", "An/Beta", "An/Zeta", "An Bình/X", "Ấn/A", "null/Lẻ"]);
});

test("OGS-445: cảnh báo Phải thu / Phải trả lấy cảnh báo gấp nhất, không có → trống", () => {
  assert.equal(alertRank(["PARTIAL", "OVERDUE"]), 0);
  assert.equal(alertRank(["NO_DUE"]), 3);
  assert.equal(alertRank([]), null);
  assert.equal(rankIn(["X", "Y"], "Z"), null);
  assert.equal(rankIn(["X", "Y"], null), null);
});

test("OGS-445: Phụ lục — V6.3 theo 6 bước, phụ lục cũ xếp sau theo tiến trình hợp đồng", () => {
  assert.equal(annexListStatusRank("annex", "NOT_STARTED"), 0);
  assert.equal(annexListStatusRank("annex", "NOT_APPLICABLE"), 5);
  assert.equal(annexListStatusRank("legacy", "Đang review HD"), 6);
  assert.equal(annexListStatusRank("legacy", "lạ"), null);
});
