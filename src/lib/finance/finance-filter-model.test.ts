import { test } from "node:test";
import assert from "node:assert/strict";
import { FINANCE_HIDDEN_TABS, FINANCE_PLACEHOLDER_TABS, FINANCE_RECON_TABS, FINANCE_TABS, parseFinanceLocation, subtabsOf } from "./finance-catalog";
import {
  FIN_NONE,
  contractStatusOfCode,
  currentMonthRange,
  filterFieldsOf,
  frameFieldsOf,
  financeHref,
  invoiceStatusMatches,
  isYmd,
  monthsEndingAt,
  parseFinanceFilters,
  scopeListMatches,
  scopeValueMatches,
  statusValues,
  withFilterParam,
} from "./finance-filter-model";

// OGS-201: khung 9 tab /finance V6.3 + bộ lọc chung (Client · Brand · Status · From–To).

const NOW = new Date("2026-12-21T03:00:00.000Z"); // 21/12/2026 10:00 giờ VN

test("AC6: đúng 9 tab đúng thứ tự; 1 tab Đang xây dựng (OGS-202 làm xong 2 tab đối soát / công nợ)", () => {
  assert.deepEqual(
    FINANCE_TABS.map((t) => t.key),
    // OGS-302: thêm tab Working File (cuối, chỉ CEO / vai gộp Tài chính & Nhân sự — FINANCE_WORKING_FILE_TABS).
    // OGS-404: Giao dịch NH + Đối soát gộp thành 1 tab "bank" (Ngân hàng & Đối soát) 2 sub-tab.
    ["dashboard", "tasks", "revenue", "expense", "bank", "arap", "pnl", "model2027", "files"],
  );
  assert.deepEqual([...FINANCE_PLACEHOLDER_TABS], ["model2027"]);
  assert.deepEqual([...FINANCE_RECON_TABS], ["arap"]);
  assert.deepEqual(subtabsOf("bank"), ["transactions", "reconciliation", "deposits"]);
  assert.deepEqual(subtabsOf("revenue"), ["invoices", "contracts", "annexes"]);
  assert.deepEqual(subtabsOf("expense"), ["expenses", "vendors", "subcategories"]);
  assert.deepEqual(subtabsOf("pnl"), ["report", "locks"]);
  assert.deepEqual(subtabsOf("dashboard"), []);
});

test("OGS-250: tab Mô hình tài chính 2027 ẩn khỏi thanh tab, link thẳng vẫn mở được (giữ code)", () => {
  assert.deepEqual([...FINANCE_HIDDEN_TABS], ["model2027"]);
  assert.equal(parseFinanceLocation("model2027").tab, "model2027");
});

test("AC6: link cũ ?tab=… mở đúng chỗ mới; tab lạ / thiếu → Dashboard; mục con lạ → mục đầu", () => {
  const cases: [string, string, string | null][] = [
    ["contracts", "revenue", "contracts"],
    ["appendices", "revenue", "annexes"],
    ["annexes", "revenue", "annexes"],
    ["invoices", "revenue", "invoices"],
    ["expenses", "expense", "expenses"],
    // OGS-404: ?tab=bank cũ → sub-tab Giao dịch; ?tab=reconciliation cũ → sub-tab Đối soát.
    ["bank", "bank", "transactions"],
    ["reconciliation", "bank", "reconciliation"],
    ["vendors", "expense", "vendors"],
    ["period-lock", "pnl", "locks"],
    ["locks", "pnl", "locks"],
    ["pnl", "pnl", "report"],
  ];
  for (const [old, tab, sub] of cases) assert.deepEqual(parseFinanceLocation(old), { tab, sub }, old);
  assert.deepEqual(parseFinanceLocation("xyz"), { tab: "dashboard", sub: null });
  assert.deepEqual(parseFinanceLocation(undefined), { tab: "dashboard", sub: null });
  assert.deepEqual(parseFinanceLocation("constructor"), { tab: "dashboard", sub: null });
  assert.deepEqual(parseFinanceLocation("revenue", "contracts"), { tab: "revenue", sub: "contracts" });
  assert.deepEqual(parseFinanceLocation("revenue", "vendors"), { tab: "revenue", sub: "invoices" });
  assert.deepEqual(parseFinanceLocation("tasks", "x"), { tab: "tasks", sub: null });
});

test("ô lọc theo tab: Status đổi lựa chọn theo tab, tab không có trạng thái → ẩn; tab Đang xây dựng không có ô nào", () => {
  assert.deepEqual(filterFieldsOf({ tab: "dashboard", sub: null }), { scope: true, status: null, dates: true, month: true });
  assert.deepEqual(filterFieldsOf({ tab: "tasks", sub: null }), { scope: true, status: "task", dates: true });
  // OGS-396: thanh lọc chung ẩn ở tab Công việc (tab có bộ lọc riêng); tab khác giữ nguyên.
  assert.deepEqual(frameFieldsOf({ tab: "tasks", sub: null }), { scope: false, status: null, dates: false });
  assert.deepEqual(frameFieldsOf({ tab: "revenue", sub: "invoices" }), filterFieldsOf({ tab: "revenue", sub: "invoices" }));
  assert.deepEqual(frameFieldsOf({ tab: "dashboard", sub: null }), filterFieldsOf({ tab: "dashboard", sub: null }));
  assert.deepEqual(filterFieldsOf({ tab: "revenue", sub: "invoices" }), { scope: true, status: "invoice", dates: true });
  assert.deepEqual(filterFieldsOf({ tab: "revenue", sub: "contracts" }), { scope: true, status: "contract", dates: false });
  assert.deepEqual(filterFieldsOf({ tab: "revenue", sub: "annexes" }), { scope: true, status: "annex", dates: false });
  assert.deepEqual(filterFieldsOf({ tab: "expense", sub: "expenses" }), { scope: true, status: "expense", dates: true });
  // OGS-404: tab Ngân hàng & Đối soát — Status = 4 trạng thái đối soát; Kỳ + Tài khoản là ô riêng của tab (không From–To tự do).
  assert.deepEqual(filterFieldsOf({ tab: "bank", sub: "transactions" }), { scope: false, status: "bank", dates: false });
  assert.deepEqual(filterFieldsOf({ tab: "bank", sub: "reconciliation" }), { scope: false, status: "bank", dates: false });
  assert.deepEqual(filterFieldsOf({ tab: "pnl", sub: "report" }), { scope: true, status: null, dates: false });
  // OGS-405: Phải thu & Phải trả lọc Client / Brand + Trạng thái = 4 cảnh báo (Ngày báo cáo, NCC là ô riêng của tab — không From–To).
  assert.deepEqual(filterFieldsOf({ tab: "arap", sub: "ar" }), { scope: true, status: "arap", dates: false });
  assert.deepEqual(filterFieldsOf({ tab: "arap", sub: "ap" }), { scope: true, status: "arap", dates: false });
  assert.deepEqual(statusValues("arap"), ["OVERDUE", "DUE_SOON", "PARTIAL", "NO_DUE"]);
  assert.deepEqual(filterFieldsOf({ tab: "model2027", sub: null }), { scope: false, status: null, dates: false });
  assert.deepEqual(statusValues("line"), ["MATCHED", "UNMATCHED"]);
  assert.deepEqual(statusValues("bank"), ["MATCHED", "PARTIAL", "UNMATCHED", "OVER"]);
  assert.deepEqual(statusValues("invoice"), ["PAID", "OVERDUE", "PARTIAL", "UNPAID"]);
  // OGS-403: Status khoản chi theo thứ tự ưu tiên spec — Chờ duyệt / Từ chối → Đã TT → Quá hạn → TT một phần → Chưa TT.
  assert.deepEqual(statusValues("expense"), ["CHO_DUYET", "TU_CHOI", "PAID", "OVERDUE", "PARTIAL", "UNPAID"]);
  assert.equal(statusValues("contract").length, 8);
  assert.equal(contractStatusOfCode("SIGNED"), "Đã ký");
  assert.equal(contractStatusOfCode("XYZ"), null);
});

const pick = (f: { from: string; to: string }) => [f.from, f.to];

test("parseFinanceFilters: From–To mặc định tháng hiện tại (giờ VN), ngày sai bị bỏ, đảo ngược thì đổi chỗ; Status chỉ nhận mã của tab", () => {
  assert.deepEqual(currentMonthRange(NOW), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(currentMonthRange(new Date("2027-01-31T18:00:00.000Z")), { from: "2027-02-01", to: "2027-02-28" });
  const inv = { tab: "revenue", sub: "invoices" } as const;
  assert.deepEqual(parseFinanceFilters({}, inv, NOW), { client: null, brand: null, status: null, from: "2026-12-01", to: "2026-12-31" });
  const f = parseFinanceFilters({ client: "c1", brand: FIN_NONE, status: "OVERDUE", from: "2026-11-30", to: "2026-10-01" }, inv, NOW);
  assert.deepEqual(f, { client: "c1", brand: "none", status: "OVERDUE", from: "2026-10-01", to: "2026-11-30" });
  assert.equal(parseFinanceFilters({ status: "DONE" }, inv, NOW).status, null);
  assert.equal(parseFinanceFilters({ status: "DONE" }, { tab: "tasks", sub: null }, NOW).status, "DONE");
  assert.equal(parseFinanceFilters({ status: "PAID" }, { tab: "bank", sub: "transactions" }, NOW).status, null);
  assert.equal(parseFinanceFilters({ status: "PARTIAL" }, { tab: "bank", sub: "reconciliation" }, NOW).status, "PARTIAL");
  assert.equal(parseFinanceFilters({ client: "x y!" }, inv, NOW).client, null);
  assert.equal(parseFinanceFilters({ from: "2026-02-30" }, inv, NOW).from, "2026-12-01");
  // OGS-286: không lọc trước 01/01/2026 — đầu Từ kéo lên mốc; khoảng trọn trước mốc → tháng 01/2026.
  assert.deepEqual(pick(parseFinanceFilters({ from: "2025-11-01", to: "2026-02-10" }, inv, NOW)), ["2026-01-01", "2026-02-10"]);
  assert.deepEqual(pick(parseFinanceFilters({ from: "2025-01-01", to: "2025-03-31" }, inv, NOW)), ["2026-01-01", "2026-01-31"]);
  assert.equal(isYmd("2028-02-29"), true);
  assert.equal(isYmd("2027-02-29"), false);
});

test("URL: link tab giữ Client / Brand / From–To (bỏ Status, bỏ ngày mặc định); đổi 1 ô giữ tham số riêng của tab", () => {
  const defaults = { from: "2026-12-01", to: "2026-12-31" };
  assert.equal(financeHref({ tab: "tasks", sub: null }, { client: null, brand: null, ...defaults }, defaults), "/finance?tab=tasks");
  assert.equal(
    financeHref({ tab: "revenue", sub: "contracts" }, { client: "c1", brand: "none", from: "2026-11-01", to: "2026-11-30" }, defaults),
    "/finance?tab=revenue&sub=contracts&client=c1&brand=none&from=2026-11-01&to=2026-11-30",
  );
  assert.equal(withFilterParam("tab=pnl&period=2026-10&cc=CC01", { brand: "b1" }), "tab=pnl&period=2026-10&cc=CC01&brand=b1");
  assert.equal(withFilterParam("tab=expenses&edit=e1&status=PAID", { status: null }), "tab=expenses");
});

test("lọc trong bộ nhớ: Payment Status theo mã, Client / Brand id / Không gắn", () => {
  assert.equal(invoiceStatusMatches(null, "Đã thu"), true);
  assert.equal(invoiceStatusMatches("PAID", "Đã thu"), true);
  assert.equal(invoiceStatusMatches("OVERDUE", "Đã thu"), false);
  assert.equal(scopeValueMatches(null, null), true);
  assert.equal(scopeValueMatches("b1", "b1"), true);
  assert.equal(scopeValueMatches("b1", "b2"), false);
  assert.equal(scopeValueMatches(FIN_NONE, null), true);
  assert.equal(scopeValueMatches(FIN_NONE, "b1"), false);
  assert.equal(scopeListMatches(FIN_NONE, []), true);
  assert.equal(scopeListMatches("c1", ["c2", "c1"]), true);
});

test("Dashboard: 3 tháng kết thúc ở tháng của ngày To, qua năm mới", () => {
  assert.deepEqual(monthsEndingAt("2027-01", 3), ["2026-11", "2026-12", "2027-01"]);
  assert.deepEqual(monthsEndingAt("2026-12", 3), ["2026-10", "2026-11", "2026-12"]);
});
