import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  apRows,
  arRows,
  bankStatementRows,
  debtTotals,
  EXPORT_PURPOSES,
  exportFileName,
  monthsInRange,
  MAX_EXPORT_MONTHS,
  parseExportPurpose,
  pnlMonthlyRows,
  safeSheetNames,
  safeText,
} from "./finance-export-model";
import { pnlByMonth } from "./finance-dashboard-model";
import { countsAsRevenue, NON_PNL_ACCOUNT_CODES, pitAmountOf, REVENUE_TYPES } from "./finance-catalog";
import { exVatFromGross, withVat } from "./finance-formulas";

// OGS-203: Xuất Excel 6 mục đích + quy tắc Nhập Thu / Nhập Chi (hàm thuần).

test("6 mục đích, tên file OGS_FIN_<mục đích>_<từ>_<đến>.xlsx, mục đích lạ → null", () => {
  assert.deepEqual([...EXPORT_PURPOSES], ["view", "ledger", "arap", "bank", "pnl", "ceo"]);
  assert.equal(exportFileName("ledger", "2026-12-01", "2026-12-31"), "OGS_FIN_SoThuChi_2026-12-01_2026-12-31.xlsx");
  assert.equal(exportFileName("ceo", "2026-12-01", "2026-12-31"), "OGS_FIN_BaoCaoCEO_2026-12-01_2026-12-31.xlsx");
  assert.equal(parseExportPurpose("bank"), "bank");
  assert.equal(parseExportPurpose("salary"), null);
  assert.equal(parseExportPurpose(undefined), null);
});

test("Tên sheet hợp lệ cho Excel: ≤ 31 ký tự, bỏ ký tự cấm, không trùng", () => {
  const names = safeSheetNames(["Revenue & Invoice - Hóa đơn: tháng 12/2026 dài quá", "P&L", "p&l", ""]);
  assert.ok(names.every((n) => n.length <= 31 && !/[\\/?*[\]:]/.test(n)));
  assert.equal(names[1], "P&L");
  assert.equal(names[2], "p&l (2)");
  assert.equal(names[3], "Sheet");
});

test("Chặn công thức trong ô chữ người nhập", () => {
  assert.equal(safeText("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(safeText("-5 triệu"), "'-5 triệu");
  assert.equal(safeText("—"), "—");
  assert.equal(safeText("Video KOC"), "Video KOC");
});

test("Kỳ tháng của file P&L: các tháng giao với From–To, tối đa 36 tháng cuối", () => {
  assert.deepEqual(monthsInRange("2026-11-15", "2027-01-10"), ["2026-11", "2026-12", "2027-01"]);
  assert.deepEqual(monthsInRange("2026-12-01", "2026-12-31"), ["2026-12"]);
  const long = monthsInRange("2020-01-01", "2026-12-31");
  assert.equal(long.length, MAX_EXPORT_MONTHS);
  assert.equal(long[long.length - 1], "2026-12");
});

test("P&L theo tháng: mỗi tháng 1 cột + Tổng kỳ; Biên gộp tổng kỳ = Lãi gộp / Doanh thu", () => {
  const pnl = pnlByMonth(
    ["2026-11", "2026-12"],
    [
      { issueDate: "2026-11-05", amountExVat: 100, revenueType: "REVENUE" },
      { issueDate: "2026-12-05", amountExVat: 300, revenueType: "REVENUE" },
      { issueDate: "2026-12-06", amountExVat: 999, revenueType: "FINANCIAL_INCOME" },
    ],
    [{ date: "2026-12-10", amountExVat: 100, hasContract: true, ccCode: "CC01", categoryId: null }],
  );
  const rows = pnlMonthlyRows(pnl, (k) => k);
  const byKey = new Map(rows.map((r) => [r[0], r.slice(1)]));
  // Thu nhập tài chính không vào dòng Doanh thu (chỉ Dịch vụ — OGS-203 mục 12).
  assert.deepEqual(byKey.get("REVENUE"), [100, 300, 400]);
  assert.deepEqual(byKey.get("COGS"), [0, 100, 100]);
  assert.deepEqual(byKey.get("GROSS"), [100, 200, 300]);
  assert.deepEqual(byKey.get("MARGIN"), [100, 66.7, 75]);
  // Không có dữ liệu → vẫn có dòng (file chỉ có số 0), Biên gộp trống.
  const empty = pnlMonthlyRows(pnlByMonth(["2026-12"], [], []), (k) => k);
  assert.deepEqual(new Map(empty.map((r) => [r[0], r.slice(1)])).get("MARGIN"), [null, null]);
});

test("Sao kê: số dư đầu kỳ cộng dồn theo ngày, mã hóa đơn / khoản chi đã khớp", () => {
  const rows = bankStatementRows(1_000, [
    { date: "2026-12-05", code: "BNK-2026-0002", direction: "OUT", amount: 300, account: "VCB", counterparty: "NCC A", content: "Trả NCC", matched: ["EXP-2026-0001"] },
    { date: "2026-12-01", code: "BNK-2026-0001", direction: "IN", amount: 500, account: "VCB", counterparty: "Khách A", content: "Thu", matched: ["INV-2026-002", "INV-2026-001", "INV-2026-001"] },
  ]);
  assert.deepEqual(rows[0], ["2026-12-01", "BNK-2026-0001", "VCB", "Khách A", "Thu", 500, null, 1_500, "INV-2026-001, INV-2026-002"]);
  assert.deepEqual(rows[1], ["2026-12-05", "BNK-2026-0002", "VCB", "NCC A", "Trả NCC", null, 300, 1_200, "EXP-2026-0001"]);
  assert.deepEqual(bankStatementRows(0, []), []);
});

test("Công nợ: AR chỉ hóa đơn còn phải thu; AP chỉ khoản chi chưa trả; tổng cho báo cáo CEO", () => {
  const ar = arRows([
    { code: "INV-1", partner: "Khách A", project: "PRJ1", date: "2026-12-01", due: "2026-12-10", gross: 1_100, received: 100, outstanding: 1_000, daysOverdue: 5 },
    { code: "INV-2", partner: "Khách B", project: null, date: "2026-12-02", due: null, gross: 500, received: 500, outstanding: 0, daysOverdue: 0 },
    { code: "INV-3", partner: "Khách C", project: null, date: null, due: null, gross: 200, received: 0, outstanding: 200, daysOverdue: 0 },
  ]);
  assert.deepEqual(
    ar.map((r) => r[0]),
    ["INV-1", "INV-3"],
  );
  assert.deepEqual(ar[0], ["INV-1", "Khách A", "PRJ1", "2026-12-01", "2026-12-10", 1_100, 100, 1_000, 5]);
  // OGS-403: Đã trả = Σ đợt chi; trả một phần vẫn còn dòng (phần còn lại), trả đủ thì không có dòng.
  const ap = apRows([
    { code: "EXP-1", partner: "NCC A", project: null, date: "2026-12-03", due: null, gross: 330, paid: 0, daysOverdue: 0 },
    { code: "EXP-2", partner: null, project: null, date: "2026-12-04", due: null, gross: 110, paid: 110, daysOverdue: 0 },
    { code: "EXP-3", partner: null, project: null, date: "2026-12-05", due: "2026-12-10", gross: 100, paid: 40, daysOverdue: 3 },
  ]);
  assert.deepEqual(ap, [
    ["EXP-1", "NCC A", null, "2026-12-03", null, 330, 0, 330, 0],
    ["EXP-3", null, null, "2026-12-05", "2026-12-10", 100, 40, 60, 3],
  ]);
  assert.deepEqual(debtTotals(ar, ap), { ar: 1_200, arCount: 2, arOverdue: 1_000, ap: 390, apCount: 2 });
});

test("AC7: PIT 10% của 1.000.000 chưa VAT = 100.000; 0% = 0; làm tròn đồng", () => {
  assert.equal(pitAmountOf(1_000_000, 10), 100_000);
  assert.equal(pitAmountOf(1_000_000, 0), 0);
  assert.equal(pitAmountOf(1_234_565, 10), 123_457);
});

test("Invoice Total gồm VAT → tiền trước VAT tính ngược lại đúng tổng đã nhập", () => {
  assert.equal(exVatFromGross(1_100_000, 10), 1_000_000);
  assert.equal(exVatFromGross(0, 10), 0);
  assert.equal(exVatFromGross(5_400_000, 8), 5_000_000);
  // Có số khớp đúng thì lấy số đó; không có (do làm tròn, hiếm) thì lệch tối đa 1 đồng.
  for (const gross of [1, 7, 999, 1_000_001, 123_456_789, 55_555_555]) {
    for (const vat of [0, 5, 8, 10]) assert.ok(Math.abs(withVat(exVatFromGross(gross, vat), vat) - gross) <= 1, `${gross} @ ${vat}%`);
  }
  assert.equal(withVat(exVatFromGross(1_000_001, 10), 10), 1_000_001);
});

test("AC6 / AC9: 5 Loại doanh thu, chỉ REVENUE (Dịch vụ) cộng vào Doanh thu ghi nhận — đổi nhãn không đổi số", () => {
  assert.deepEqual([...REVENUE_TYPES], ["REVENUE", "FINANCIAL_INCOME", "OTHER_INCOME", "DEPOSIT", "COLLECTION_3388"]);
  assert.deepEqual(
    REVENUE_TYPES.filter(countsAsRevenue),
    ["REVENUE"],
  );
  const vi = JSON.parse(readFileSync(join(__dirname, "..", "..", "..", "messages", "vi.json"), "utf8"));
  assert.equal(vi.common.finRevenueType.REVENUE, "Dịch vụ");
  assert.deepEqual(Object.keys(vi.common.finPaymentMethod).sort(), ["ACCEPTANCE_DEDUCTION", "DEPOSIT", "OFFSET", "TRANSFER"]);
});

test("AC7: file SQL nạp đúng danh mục chi theo file FO — 4 Category, 20 Sub-category, Ghi P&L = Không cho 334 / 3383 / 3335 / 3331 / 242", () => {
  const sql = readFileSync(join(__dirname, "..", "..", "..", "prisma", "sql", "2026-12-23-ogs203-fin-expense-categories.sql"), "utf8");
  const cats = [...sql.matchAll(/\('(fincat_\w+)',\s*'(\w+)',\s*'([^']+)',\s*\d+\)/g)].map((m) => [m[1], m[3]]);
  assert.deepEqual(cats, [
    ["fincat_cogs", "COGS/Direct Cost"],
    ["fincat_ga", "G&A"],
    ["fincat_payroll", "Payroll"],
    ["fincat_sales", "Sales & Marketing"],
  ]);
  const subs = [...sql.matchAll(/\('finsub_\w+',\s*'(fincat_\w+)',\s*'([^']+)',\s*'(\d+)',\s*(true|false),/g)].map((m) => ({ cat: m[1], name: m[2], code: m[3], inPnl: m[4] === "true" }));
  const list = (cat: string) => subs.filter((s) => s.cat === cat).map((s) => `${s.name} (${s.code})`);
  assert.deepEqual(list("fincat_cogs"), ["Video Production (6321)", "Video KOC (6322)", "Livestream (6322)", "Freelancer (6323)", "Design (6324)", "Customer Service (6325)", "Bank Fee (6326)"]);
  assert.deepEqual(list("fincat_ga"), [
    "Domain & Hosting (6425)",
    "Software Subscription (6425)",
    "Legal Fee (6427)",
    "Office Supplies (6428)",
    "Others (6428)",
    "Tax Consulting (6426)",
    "PIT (3335)",
    "Tax GTGT (3331)",
    "Office Rent (242)",
  ]);
  assert.deepEqual(list("fincat_payroll"), ["Salary & Allowance (334)", "BHXH Employee (3383)", "Freelancer (334)"]);
  assert.deepEqual(list("fincat_sales"), ["Commission (6411)"]);
  for (const s of subs) assert.equal(s.inPnl, !(NON_PNL_ACCOUNT_CODES as readonly string[]).includes(s.code), `${s.name} (${s.code})`);
  const code = sql.replace(/--.*$/gm, "");
  assert.ok(!/\bBEGIN\b|\bCOMMIT\b|^\\/m.test(code), "file SQL tự chạy không được BEGIN / COMMIT / lệnh psql");
  assert.match(sql, /ON CONFLICT DO NOTHING/);
});
