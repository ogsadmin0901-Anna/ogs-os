import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeGross,
  currentSalaryRow,
  formatMoney,
  formatMoneyInput,
  MONEY_MAX,
  parseMoney,
  salaryRowStatus,
  sortSalaryRows,
} from "./salary-model";

// Dữ liệu GIẢ (AC5) — không phải lương thật.
const row = (id: string, effectiveFrom: string, createdAt: string) => ({ id, effectiveFrom, createdAt });

test("computeGross: tổng lương căn bản + 3 phụ cấp", () => {
  assert.equal(computeGross({ baseSalary: 10_000_000, phoneAllowance: 300_000, travelAllowance: 500_000, mealAllowance: 730_000 }), 11_530_000);
  assert.equal(computeGross({ baseSalary: 0, phoneAllowance: 0, travelAllowance: 0, mealAllowance: 0 }), 0);
});

test("parseMoney: chấm / phẩy nghìn, rỗng = 0, chặn chữ / âm / số lẻ / quá trần", () => {
  assert.equal(parseMoney("12.000.000"), 12_000_000);
  assert.equal(parseMoney("12,000,000"), 12_000_000);
  assert.equal(parseMoney(" 1 500 000 "), 1_500_000);
  assert.equal(parseMoney(""), 0);
  assert.equal(parseMoney(null), 0);
  assert.equal(parseMoney(undefined), 0);
  assert.equal(parseMoney(2500), 2500);
  assert.equal(parseMoney("-5"), null);
  assert.equal(parseMoney(-5), null);
  assert.equal(parseMoney(1.5), null);
  assert.equal(parseMoney("12tr"), null);
  assert.equal(parseMoney(String(MONEY_MAX + 1)), null);
  assert.equal(parseMoney(MONEY_MAX), MONEY_MAX);
  assert.equal(parseMoney({}), null);
});

test("formatMoney / formatMoneyInput: chấm nghìn kiểu VN", () => {
  assert.equal(formatMoney(12_000_000), "12.000.000");
  assert.equal(formatMoney(0), "0");
  assert.equal(formatMoney(null), "");
  assert.equal(formatMoneyInput("12000a000"), "12.000.000");
  assert.equal(formatMoneyInput("007"), "7");
  assert.equal(formatMoneyInput(""), "");
});

test("currentSalaryRow: hiệu lực lớn nhất ≤ hôm nay; tương lai chưa áp dụng", () => {
  const rows = [row("a", "2026-01-01", "2026-01-01T01:00:00Z"), row("b", "2026-06-01", "2026-05-20T01:00:00Z"), row("c", "2027-01-01", "2026-12-01T01:00:00Z")];
  assert.equal(currentSalaryRow(rows, "2026-12-09")?.id, "b");
  assert.equal(currentSalaryRow(rows, "2027-01-01")?.id, "c");
  assert.equal(currentSalaryRow(rows, "2025-12-31"), null);
  assert.equal(currentSalaryRow([], "2026-12-09"), null);
});

test("currentSalaryRow: trùng ngày hiệu lực → dòng tạo sau là hiện hành", () => {
  const rows = [row("old", "2026-06-01", "2026-05-01T01:00:00Z"), row("new", "2026-06-01", "2026-05-02T01:00:00Z")];
  assert.equal(currentSalaryRow(rows, "2026-12-09")?.id, "new");
  assert.deepEqual(
    sortSalaryRows(rows).map((r) => r.id),
    ["new", "old"],
  );
});

test("sortSalaryRows + salaryRowStatus: mới nhất trên cùng, nhãn hiện hành / sắp áp dụng / cũ", () => {
  const rows = [row("a", "2026-01-01", "2026-01-01T01:00:00Z"), row("c", "2027-01-01", "2026-12-01T01:00:00Z"), row("b", "2026-06-01", "2026-05-20T01:00:00Z")];
  const sorted = sortSalaryRows(rows);
  assert.deepEqual(
    sorted.map((r) => r.id),
    ["c", "b", "a"],
  );
  const today = "2026-12-09";
  const current = currentSalaryRow(rows, today)?.id ?? null;
  assert.deepEqual(
    sorted.map((r) => salaryRowStatus(r, current, today)),
    ["upcoming", "current", "past"],
  );
});

test("hr-salary: nhóm action lương bị chặn với bot / MCP", async () => {
  const { isBlockedOsAction } = await import("../agent/os-actions-model");
  assert.equal(isBlockedOsAction("hr-salary", "getEmployeeSalary", "read"), true);
  assert.equal(isBlockedOsAction("hr-salary", "addEmployeeSalary", "write"), true);
  assert.equal(isBlockedOsAction("hr-employees", "exportEmployees", "read"), true);
});

test("salaryAddSchema: Gross không nhận từ client; bắt buộc ngày hiệu lực + lý do; tiền rỗng = 0", async () => {
  const { salaryAddSchema, taxInsuranceSchema } = await import("./salary-schema");
  const ok = salaryAddSchema.safeParse({
    employeeId: "emp_1",
    effectiveFrom: "2027-01-01",
    baseSalary: "10.000.000",
    phoneAllowance: "",
    travelAllowance: 500000,
    mealAllowance: null,
    reason: "  Tăng lương định kỳ (dữ liệu giả) ",
    gross: 999,
  });
  assert.equal(ok.success, true);
  if (ok.success) {
    assert.equal(ok.data.baseSalary, 10_000_000);
    assert.equal(ok.data.phoneAllowance, 0);
    assert.equal(ok.data.mealAllowance, 0);
    assert.equal(ok.data.reason, "Tăng lương định kỳ (dữ liệu giả)");
    assert.equal("gross" in ok.data, false);
    assert.equal(computeGross(ok.data), 10_500_000);
  }
  assert.equal(salaryAddSchema.safeParse({ employeeId: "emp_1", effectiveFrom: "", reason: "x" }).success, false);
  assert.equal(salaryAddSchema.safeParse({ employeeId: "emp_1", effectiveFrom: "2027-02-30", reason: "x" }).success, false);
  assert.equal(salaryAddSchema.safeParse({ employeeId: "emp_1", effectiveFrom: "2027-01-01", reason: "   " }).success, false);
  assert.equal(salaryAddSchema.safeParse({ employeeId: "emp_1", effectiveFrom: "2027-01-01", reason: "x", baseSalary: "-1" }).success, false);

  const tax = taxInsuranceSchema.safeParse({ employeeId: "emp_1", taxCode: "", dependents: "2", socialInsuranceNumber: "", insuranceSalary: "" });
  assert.equal(tax.success, true);
  if (tax.success) assert.deepEqual(tax.data, { employeeId: "emp_1", taxCode: null, dependents: 2, socialInsuranceNumber: null, insuranceSalary: null });
  assert.equal(taxInsuranceSchema.safeParse({ employeeId: "emp_1", dependents: "1.5" }).success, false);
  assert.equal(taxInsuranceSchema.safeParse({ employeeId: "emp_1", dependents: -1 }).success, false);
  assert.equal(taxInsuranceSchema.safeParse({ employeeId: "emp_1", taxCode: "abc" }).success, false);
});
