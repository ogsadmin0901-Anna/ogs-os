import { test } from "node:test";
import assert from "node:assert/strict";
import {
  boardPick,
  buildBoardRow,
  currentRates,
  filterBoardRows,
  groupVersions,
  insuranceAmountOf,
  nextUpcomingVersion,
  parseRate,
  versionStatuses,
  type BoardSalaryInput,
  type InsuranceRateView,
} from "./salary-board-model";

// Dữ liệu GIẢ — không phải lương / tỷ lệ thật (spec OGS-422: không gieo số, không dùng dữ liệu thật).
const v = (id: string, effectiveDate: string, createdAt = "2026-01-01T00:00:00.000Z") => ({ id, effectiveDate, createdAt });
const TODAY = "2027-01-01";

test("versionStatuses: sắp áp dụng / đang áp dụng / hết hiệu lực theo ngày", () => {
  const rows = [v("old", "2026-01-01"), v("cur", "2026-06-01"), v("next", "2027-03-01"), v("far", "2027-06-01")];
  const s = versionStatuses(rows, TODAY);
  assert.equal(s.get("old"), "past");
  assert.equal(s.get("cur"), "current");
  assert.equal(s.get("next"), "upcoming");
  assert.equal(s.get("far"), "upcoming");
  // Ngày hiệu lực = hôm nay → đang áp dụng.
  assert.equal(versionStatuses([v("a", TODAY)], TODAY).get("a"), "current");
});

test("versionStatuses: trùng ngày hiệu lực → dòng tạo sau thắng, dòng trước Hết hiệu lực (cả ở tương lai)", () => {
  const rows = [
    v("first", "2026-06-01", "2026-05-01T01:00:00.000Z"),
    v("second", "2026-06-01", "2026-05-01T02:00:00.000Z"),
    v("fa", "2027-02-01", "2026-12-01T01:00:00.000Z"),
    v("fb", "2027-02-01", "2026-12-01T02:00:00.000Z"),
  ];
  const s = versionStatuses(rows, TODAY);
  assert.equal(s.get("second"), "current");
  assert.equal(s.get("first"), "past");
  assert.equal(s.get("fb"), "upcoming");
  assert.equal(s.get("fa"), "past");
});

test("boardPick: lấy mức đang áp dụng; chưa có thì mức sắp áp dụng gần nhất; không có gì → null", () => {
  assert.deepEqual(boardPick([v("a", "2026-01-01"), v("b", "2027-05-01")], TODAY), { row: v("a", "2026-01-01"), status: "current" });
  const onlyFuture = [v("late", "2027-06-01"), v("soon", "2027-02-01")];
  assert.equal(boardPick(onlyFuture, TODAY)?.row.id, "soon");
  assert.equal(boardPick(onlyFuture, TODAY)?.status, "upcoming");
  assert.equal(boardPick([], TODAY), null);
  assert.equal(
    nextUpcomingVersion([v("x", "2027-02-01", "2026-01-01T00:00:00.000Z"), v("y", "2027-02-01", "2026-02-01T00:00:00.000Z")], TODAY)?.id,
    "y",
  );
});

test("groupVersions: bản đang áp dụng, sắp áp dụng, các bản cũ — không mất bản nào", () => {
  const rows = [v("p1", "2025-01-01"), v("p2", "2026-01-01"), v("p3", "2027-04-01")];
  const g = groupVersions(rows, TODAY);
  assert.equal(g.current?.id, "p2");
  assert.deepEqual(g.upcoming.map((r) => r.id), ["p3"]);
  assert.deepEqual(g.past.map((r) => r.id), ["p1"]);
  assert.deepEqual(groupVersions([], TODAY), { current: null, upcoming: [], past: [] });
});

test("parseRate: phần trăm 0–100, tối đa 2 số lẻ, nhận dấu phẩy", () => {
  assert.equal(parseRate("8"), 8);
  assert.equal(parseRate("8,5"), 8.5);
  assert.equal(parseRate(" 17.50 "), 17.5);
  assert.equal(parseRate("0"), 0);
  assert.equal(parseRate("100"), 100);
  assert.equal(parseRate(8.55), 8.55);
  assert.equal(parseRate("100.01"), null);
  assert.equal(parseRate("-1"), null);
  assert.equal(parseRate("8.555"), null);
  assert.equal(parseRate("abc"), null);
  assert.equal(parseRate(""), null);
  assert.equal(parseRate(null), null);
  assert.equal(parseRate(1.234), null);
});

test("insuranceAmountOf: mức đóng × tỷ lệ; thiếu một trong hai → null (Chưa có dữ liệu)", () => {
  assert.deepEqual(insuranceAmountOf(10_000_000, { employeeRate: 8, employerRate: 17.5 }), { employee: 800_000, employer: 1_750_000 });
  assert.deepEqual(insuranceAmountOf(3_333_333, { employeeRate: 1.5, employerRate: 3 }), { employee: 50_000, employer: 100_000 });
  assert.equal(insuranceAmountOf(null, { employeeRate: 8, employerRate: 17.5 }), null);
  assert.equal(insuranceAmountOf(10_000_000, null), null);
});

const rate = (id: string, kind: InsuranceRateView["kind"], effectiveDate: string, employeeRate: number, employerRate: number): InsuranceRateView => ({
  ...v(id, effectiveDate),
  kind,
  employeeRate,
  employerRate,
  createdByName: null,
});

test("currentRates: từng loại lấy tỷ lệ đang áp dụng; loại chưa nhập → null", () => {
  const rates = [rate("r1", "BHXH", "2025-01-01", 7, 16), rate("r2", "BHXH", "2026-01-01", 8, 17.5), rate("r3", "BHYT", "2027-09-01", 1.5, 3)];
  const cur = currentRates(rates, TODAY);
  assert.equal(cur.BHXH?.id, "r2");
  assert.equal(cur.BHYT, null, "tỷ lệ tương lai chưa áp dụng");
  assert.equal(cur.BHTN, null);
});

const salary = (id: string, effectiveDate: string, extra: Partial<BoardSalaryInput> = {}): BoardSalaryInput => ({
  ...v(id, effectiveDate),
  baseSalary: 10_000_000,
  phoneAllowance: 200_000,
  travelAllowance: 300_000,
  mealAllowance: 500_000,
  bonusAmount: null,
  bonusNote: null,
  ...extra,
});

test("buildBoardRow: đủ cột; phụ cấp = tổng 3 khoản; BH thiếu tỷ lệ → null; NV chưa có lương → ô tiền null", () => {
  const rates = currentRates([rate("r", "BHXH", "2026-01-01", 8, 17.5)], TODAY);
  const emp = { id: "e1", code: "NV01", fullName: "Nguyễn Văn Thử", jobTitleName: "Designer" };
  const row = buildBoardRow(emp, [salary("s1", "2026-01-01"), salary("s2", "2026-07-01", { baseSalary: 12_000_000, bonusAmount: 1_000_000, bonusNote: "3% doanh số" })], 10_000_000, rates, TODAY);
  assert.equal(row.role, "Designer");
  assert.equal(row.baseSalary, 12_000_000);
  assert.equal(row.allowance, 1_000_000);
  assert.equal(row.bonusAmount, 1_000_000);
  assert.equal(row.bonusNote, "3% doanh số");
  assert.equal(row.effectiveDate, "2026-07-01");
  assert.equal(row.status, "current");
  assert.deepEqual(row.insurance.BHXH, { employee: 800_000, employer: 1_750_000 });
  assert.equal(row.insurance.BHYT, null);
  assert.equal(row.insurance.BHTN, null);

  const empty = buildBoardRow(emp, [], null, rates, TODAY);
  assert.equal(empty.baseSalary, null);
  assert.equal(empty.allowance, null);
  assert.equal(empty.effectiveDate, null);
  assert.equal(empty.status, null);
  assert.equal(empty.insurance.BHXH, null, "thiếu mức lương đóng BH");
});

test("filterBoardRows: tìm theo tên / mã NV, không phân biệt dấu", () => {
  const rows = [
    { fullName: "Nguyễn Văn Thử", code: "NV01" },
    { fullName: "Trần Thị Mẫu", code: "NV02" },
    { fullName: "Lê Đức", code: null },
  ];
  assert.equal(filterBoardRows(rows, "").length, 3);
  assert.deepEqual(filterBoardRows(rows, "nguyen").map((r) => r.code), ["NV01"]);
  assert.deepEqual(filterBoardRows(rows, "nv02").map((r) => r.code), ["NV02"]);
  assert.deepEqual(filterBoardRows(rows, "duc").map((r) => r.fullName), ["Lê Đức"]);
  assert.equal(filterBoardRows(rows, "zzz").length, 0);
});
