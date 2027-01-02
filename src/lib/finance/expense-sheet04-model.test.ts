import { test } from "node:test";
import assert from "node:assert/strict";
import { FO_EXPENSE_COLUMNS, type FoExpenseColumn } from "./expense-tab-model";
import {
  expenseSeqOf,
  foApprovalOf,
  INVOICE_FILE_NAME_MAX,
  isInvoiceLink,
  isDepositExpense,
  foSaysNoPnl,
  locateSheet04,
  planSheet04Import,
  sheet04ExcludeFromPnl,
  splitFoBatch,
  vendorSeqOf,
  type Sheet04Lookups,
} from "./expense-sheet04-model";

// OGS-432 — Nhập khoản chi từ sheet 04 FO (dữ liệu giả đúng cột FO — G3): đọc file, nhãn Mới / Cảnh báo / Bỏ qua / Lỗi, thuế TNCN, phí ngoại tệ,
// Account override / Không ghi P&L, nhà cung cấp mới không tạo trùng, nhập lại cùng file không thêm dòng, CEO duyệt một lượt.

type Row = Partial<Record<FoExpenseColumn, string>>;

/** Bảng sheet 04 như FO: 3 hàng đầu là tên / ghi chú, tiêu đề hàng 4 (37 cột + 2 cột Helper), dữ liệu từ hàng 5. */
function sheet04Table(rows: Row[]): string[][] {
  const header = [...FO_EXPENSE_COLUMNS, "Helper 1", "Helper 2"];
  return [["04 Expense & Payment"], ["Ghi chú"], [""], header, ...rows.map((r) => [...FO_EXPENSE_COLUMNS.map((c) => r[c] ?? ""), "", ""])];
}

const LK: Sheet04Lookups = {
  expenseCodes: new Set(),
  costCenters: [
    { id: "cc1", code: "CC01", name: "Brand" },
    { id: "cc2", code: "CC02", name: "Vận hành" },
  ],
  categories: [
    { id: "fincat_cogs", code: "COGS", name: "COGS/Direct Cost" },
    { id: "fincat_ga", code: "GA", name: "G&A" },
  ],
  subCategories: [
    { id: "s_free", categoryId: "fincat_cogs", name: "Freelancer", accountCode: "6323" },
    { id: "s_soft", categoryId: "fincat_ga", name: "Software Subscription", accountCode: "6425" },
    { id: "s_pit", categoryId: "fincat_ga", name: "PIT", accountCode: "3335" },
    { id: "s_rent", categoryId: "fincat_ga", name: "Office Rent", accountCode: "242" },
  ],
  projects: new Map([["PRJ-001", [{ id: "p1", code: "PRJ-001" }]]]),
  vendors: [{ id: "v1", code: "VEN001", name: "Công ty ABC" }],
  lockedMonths: new Set(),
};

const base = (over: Row): Row => ({
  "Cost Center": "CC01",
  "Expense Category": "COGS/Direct Cost",
  "Sub-category": "Freelancer",
  "Mô tả": "Dịch vụ",
  "Expense Date": "2026-03-10",
  "Amount before VAT (gồm PIT)": "1000000",
  "VAT %": "0",
  "Approval Status": "Approved",
  ...over,
});

function plan(rows: Row[], lk: Sheet04Lookups = LK) {
  const located = locateSheet04(new Map([["03 Revenue & Invoice", [["x"]]], ["04 Expense & Payment", sheet04Table(rows)]]));
  assert.ok(located.ok);
  return planSheet04Import(located.rows, lk);
}

test("đọc file: tiêu đề hàng 4 của sheet 04, số dòng Excel đúng; không thấy tiêu đề → badTemplate", () => {
  const located = locateSheet04(new Map([["04 Expense & Payment", sheet04Table([base({ Transaction_ID: "EXP-2026-0001" })])]]));
  assert.ok(located.ok);
  assert.equal(located.rows[0].line, 5);
  assert.equal(located.rows[0].cells.Transaction_ID, "EXP-2026-0001");
  assert.deepEqual(locateSheet04(new Map([["04 Expense & Payment", [["a", "b"], ["c"]]]])), { ok: false, error: "badTemplate" });
  // Tên sheet khác nhưng đúng tiêu đề → vẫn đọc (file tải xuống đổi tên sheet).
  assert.ok(locateSheet04(new Map([["Sheet1", sheet04Table([base({ Transaction_ID: "EXP-1" })])]])).ok);
});

test("dòng hợp lệ → Mới, Chờ duyệt, giữ mã EXP, tháng theo ngày chi; Paid Amount không tạo đợt chi", () => {
  const p = plan([base({ Transaction_ID: "EXP-2026-0001", Vendor_ID: "VEN001", "Vendor / Paid for": "Công ty ABC", "Paid Amount": "1000000", "Paid Date": "2026-03-11" })]);
  assert.equal(p.rows[0].label, "NEW");
  assert.equal(p.creates.length, 1);
  const c = p.creates[0];
  assert.equal(c.code, "EXP-2026-0001");
  assert.equal(c.date, "2026-03-10");
  assert.deepEqual(c.vendor, { kind: "existing", id: "v1" });
  assert.equal(c.foApprovalStatus, "Approved");
  assert.equal(c.excludeFromPnl, false);
  assert.equal(p.rows[0].payable, 1_000_000);
  assert.equal(p.counts.foApproved, 1);
  assert.equal(Object.keys(c).some((k) => /paid/i.test(k)), false);
});

test("AC4 thuế TNCN 10%: Phải trả = trước thuế − thuế; P&L giữ số trước thuế; dòng PIT là khoản chi riêng, không sinh thêm", () => {
  const p = plan([
    base({ Transaction_ID: "EXP-2026-0010", "Amount before VAT (gồm PIT)": "10000000", "PIT %": "0.1", "Total Payable (auto)": "9000000" }),
    base({ Transaction_ID: "EXP-2026-0011", "Expense Category": "G&A", "Sub-category": "PIT", "Amount before VAT (gồm PIT)": "1000000" }),
  ]);
  assert.deepEqual(
    p.rows.map((r) => [r.label, r.payable]),
    [
      ["NEW", 9_000_000],
      ["NEW", 1_000_000],
    ],
  );
  const [withPit, pitRow] = p.creates;
  assert.equal(withPit.amountExVat, 10_000_000);
  assert.equal(withPit.pitRate, 10);
  assert.equal(withPit.pitAmount, 1_000_000);
  assert.equal(withPit.pitWithheld, 1_000_000);
  assert.equal(pitRow.subCategoryId, "s_pit");
  assert.equal(p.creates.length, 2);
});

test("AC5 phí ngoại tệ 3,3%: Phải trả = tổng + phí; cột FX Fee Amount của file thắng khi có", () => {
  const p = plan([
    base({ Transaction_ID: "EXP-2026-0020", "Amount before VAT (gồm PIT)": "1000000", "FX Fee %": "0.033" }),
    base({ Transaction_ID: "EXP-2026-0021", "Amount before VAT (gồm PIT)": "1000000", "FX Fee %": "3.3%", "FX Fee Amount (auto)": "33001" }),
  ]);
  assert.equal(p.creates[0].fxFeePct, 3.3);
  assert.equal(p.creates[0].fxFeeAmount, 33_000);
  assert.equal(p.rows[0].payable, 1_033_000);
  assert.equal(p.creates[1].fxFeeAmount, 33_001);
  assert.equal(p.rows[1].payable, 1_033_001);
});

test("AC6 Account override 242 / 1281 hoặc FO ghi Không ghi P&L → không tính P&L; tài khoản lạ → Lỗi", () => {
  const p = plan([
    base({ Transaction_ID: "EXP-1", "Account override": "242" }),
    base({ Transaction_ID: "EXP-2", "Account override": "1281" }),
    base({ Transaction_ID: "EXP-3", "P&L Line (auto)": "Không ghi P&L" }),
    base({ Transaction_ID: "EXP-4", "Account override": "9999" }),
  ]);
  assert.deepEqual(
    p.creates.map((c) => [c.code, c.accountOverride, c.excludeFromPnl]),
    [
      ["EXP-1", "242", true],
      ["EXP-2", "1281", true],
      ["EXP-3", null, true],
    ],
  );
  assert.equal(p.rows[3].label, "ERROR");
  assert.equal(p.rows[3].issues[0].code, "accountNotFound");
  assert.equal(foSaysNoPnl("khong ghi p&l"), true);
  assert.equal(foSaysNoPnl("COGS", "Chi phí vận hành"), false);
});

test("danh mục không khớp → Lỗi, không đoán; thiếu Cost Center → Cảnh báo; dự án theo Project_ID", () => {
  const p = plan([
    base({ Transaction_ID: "EXP-1", "Cost Center": "CC09" }),
    base({ Transaction_ID: "EXP-2", "Expense Category": "Marketing" }),
    base({ Transaction_ID: "EXP-3", "Sub-category": "Software Subscription" }),
    base({ Transaction_ID: "EXP-4", Project_ID: "PRJ-404" }),
    base({ Transaction_ID: "EXP-5", "Cost Center": "" }),
    base({ Transaction_ID: "EXP-6", Project_ID: "prj-001", "Cost Center": "cc02" }),
  ]);
  assert.deepEqual(
    p.rows.map((r) => [r.code, r.label, r.issues.map((i) => i.code).join(","), r.warnings.map((w) => w.code).join(",")]),
    [
      ["EXP-1", "ERROR", "costCenterNotFound", ""],
      ["EXP-2", "ERROR", "categoryNotFound", ""],
      ["EXP-3", "ERROR", "subCategoryNotFound", ""],
      ["EXP-4", "ERROR", "projectNotFound", ""],
      ["EXP-5", "WARN", "", "costCenterBlank"],
      ["EXP-6", "NEW", "", ""],
    ],
  );
  assert.equal(p.creates.find((c) => c.code === "EXP-6")?.projectId, "p1");
  assert.equal(p.creates.find((c) => c.code === "EXP-6")?.costCenterId, "cc2");
});

test("nhà cung cấp chưa có → Cảnh báo sẽ tạo mới; tên trùng (hoa thường, khoảng trắng thừa) dùng lại, không tạo trùng", () => {
  const p = plan([
    base({ Transaction_ID: "EXP-1", "Vendor / Paid for": "  công ty   abc " }),
    base({ Transaction_ID: "EXP-2", Vendor_ID: "VEN050", "Vendor / Paid for": "Studio Mới" }),
    base({ Transaction_ID: "EXP-3", "Vendor / Paid for": "studio mới" }),
    base({ Transaction_ID: "EXP-4", Vendor_ID: "VEN099" }),
  ]);
  assert.deepEqual(p.creates[0].vendor, { kind: "existing", id: "v1" });
  assert.equal(p.rows[0].label, "NEW");
  assert.equal(p.rows[1].label, "WARN");
  assert.equal(p.rows[1].warnings[0].code, "vendorNew");
  assert.deepEqual(p.creates[1].vendor, p.creates[2].vendor);
  assert.deepEqual(p.vendors, [{ key: "studio mới", name: "Studio Mới", code: "VEN050" }]);
  assert.equal(p.rows[3].issues[0].code, "vendorNameMissing");
});

test("G7: khớp nhà cung cấp theo tên trước; Vendor_ID có trên Ogs OS mà tên khác → không gắn nhầm, tạo mới theo tên + Cảnh báo, không lấy mã đó", () => {
  const p = plan([
    base({ Transaction_ID: "EXP-1", Vendor_ID: "VEN001", "Vendor / Paid for": "Studio Khác" }),
    base({ Transaction_ID: "EXP-2", Vendor_ID: "VEN001", "Vendor / Paid for": "CÔNG TY abc" }),
    base({ Transaction_ID: "EXP-3", Vendor_ID: "VEN001", "Vendor / Paid for": "" }),
    base({ Transaction_ID: "EXP-4", Vendor_ID: "VEN777", "Vendor / Paid for": "công ty ABC" }),
  ]);
  assert.deepEqual(p.creates[0].vendor, { kind: "new", key: "studio khác" });
  assert.deepEqual(
    p.rows[0].warnings.map((w) => w.code),
    ["vendorNew", "vendorCodeOtherName"],
  );
  assert.deepEqual(p.vendors, [{ key: "studio khác", name: "Studio Khác", code: null }]);
  assert.deepEqual(p.creates[1].vendor, { kind: "existing", id: "v1" });
  assert.deepEqual(p.creates[2].vendor, { kind: "existing", id: "v1" });
  assert.deepEqual(p.creates[3].vendor, { kind: "existing", id: "v1" });
  assert.deepEqual(
    p.rows.slice(1).map((r) => r.warnings.length),
    [0, 0, 0],
  );
});

test("AC3 nhập lại cùng file: mã EXP đã có → Bỏ qua, không thêm, không sửa; trùng trong file → Lỗi cả 2 dòng", () => {
  const rows = [base({ Transaction_ID: "EXP-2026-0001" }), base({ Transaction_ID: "exp-2026-0002" })];
  const first = plan(rows);
  assert.equal(first.creates.length, 2);
  const again = plan(rows, { ...LK, expenseCodes: new Set(first.creates.map((c) => c.code.toUpperCase())) });
  assert.deepEqual(again.counts, { NEW: 0, WARN: 0, SKIP: 2, ERROR: 0, foApproved: 0, foOther: 0 });
  assert.equal(again.creates.length, 0);
  const dup = plan([base({ Transaction_ID: "EXP-9" }), base({ Transaction_ID: "exp-9" })]);
  assert.deepEqual(
    dup.rows.map((r) => r.label),
    ["ERROR", "ERROR"],
  );
});

test("thiếu / sai số tiền, ngày; kỳ đã chốt → Lỗi ghi rõ dòng; Total Payable lệch > 1 ₫ → Cảnh báo", () => {
  const p = plan(
    [
      base({ Transaction_ID: "EXP-1", "Amount before VAT (gồm PIT)": "" }),
      base({ Transaction_ID: "EXP-2", "Expense Date": "" }),
      base({ Transaction_ID: "EXP-3", "Expense Date": "31/02/2026" }),
      base({ Transaction_ID: "EXP-4", "Expense Date": "2026-01-15" }),
      base({ Transaction_ID: "EXP-5", "Total Payable (auto)": "1000001" }),
      base({ Transaction_ID: "EXP-6", "Total Payable (auto)": "1000005" }),
    ],
    { ...LK, lockedMonths: new Set(["2026-01"]) },
  );
  assert.deepEqual(
    p.rows.map((r) => [r.line, r.label, [...r.issues.map((i) => i.code), ...r.warnings.map((w) => w.code)].join(",")]),
    [
      [5, "ERROR", "amountMissing"],
      [6, "ERROR", "dateMissing"],
      [7, "ERROR", "badDate"],
      [8, "ERROR", "periodLocked"],
      [9, "NEW", ""],
      [10, "WARN", "totalPayableDiff"],
    ],
  );
});

test("trạng thái duyệt FO: Approved / trống / chữ khác; khoản nhập vào luôn Chờ duyệt (không có cờ duyệt trong kế hoạch)", () => {
  assert.equal(foApprovalOf(" approved "), "Approved");
  assert.equal(foApprovalOf(""), null);
  assert.equal(foApprovalOf("Pending"), "Pending");
  const p = plan([base({ Transaction_ID: "EXP-1" }), base({ Transaction_ID: "EXP-2", "Approval Status": "" })]);
  assert.equal(p.counts.foApproved, 1);
  assert.equal(p.counts.foOther, 1);
  assert.equal(
    p.creates.some((c) => "approvalStatus" in c),
    false,
  );
});

test("mã EXP / VEN → số thứ tự để đẩy bộ đếm (mã OS tự sinh sau không trùng)", () => {
  assert.equal(expenseSeqOf("EXP-2026-0145"), 145);
  assert.equal(expenseSeqOf("exp-2027-1"), 1);
  assert.equal(expenseSeqOf("CHI-1"), null);
  assert.equal(vendorSeqOf("VEN050"), 50);
  assert.equal(vendorSeqOf("NCC-1"), null);
});

test("CEO duyệt một lượt: chỉ khoản FO Approved; khoản thuộc kỳ đã chốt bị chặn, báo rõ mã", () => {
  const { approvable, locked } = splitFoBatch(
    [
      { id: "2", code: "EXP-2026-0002", date: "2026-02-01" },
      { id: "1", code: "EXP-2026-0001", date: "2026-01-05" },
      { id: "3", code: "EXP-2026-0003", date: "2026-03-01" },
    ],
    new Set(["2026-01"]),
  );
  assert.deepEqual(
    approvable.map((r) => r.code),
    ["EXP-2026-0002", "EXP-2026-0003"],
  );
  assert.deepEqual(
    locked.map((r) => r.code),
    ["EXP-2026-0001"],
  );
});

test("OGS-439 AC1: Link hóa đơn là tên file → Cảnh báo, vẫn tạo; ô link trống, giữ tên file; link đúng giữ nguyên ở ô link", () => {
  const p = plan([
    base({ Transaction_ID: "EXP-2026-0001", "Link hóa đơn": "Copy of C26TDH2.pdf" }),
    base({ Transaction_ID: "EXP-2026-0002", "Link hóa đơn": "[TO CHECK] HĐ CTV _Mai Anh" }),
    base({ Transaction_ID: "EXP-2026-0003", "Link hóa đơn": "https://drive.google.com/file/d/abc" }),
    base({ Transaction_ID: "EXP-2026-0004", "Link hóa đơn": "https://x.vn/a b.pdf" }),
  ]);
  assert.deepEqual(
    p.rows.map((r) => [r.label, r.issues.map((i) => i.code), r.warnings.map((w) => w.code)]),
    [
      ["WARN", [], ["invoiceFileName"]],
      ["WARN", [], ["invoiceFileName"]],
      ["NEW", [], []],
      ["WARN", [], ["invoiceFileName"]],
    ],
  );
  assert.equal(p.rows[0].warnings[0].value, "Copy of C26TDH2.pdf");
  assert.deepEqual(
    p.creates.map((c) => [c.code, c.docUrl, c.invoiceFileName]),
    [
      ["EXP-2026-0001", null, "Copy of C26TDH2.pdf"],
      ["EXP-2026-0002", null, "[TO CHECK] HĐ CTV _Mai Anh"],
      ["EXP-2026-0003", "https://drive.google.com/file/d/abc", null],
      ["EXP-2026-0004", null, "https://x.vn/a b.pdf"],
    ],
  );
});

test("OGS-439: link trống → không cảnh báo; tên file dài quá giới hạn → Lỗi (không lưu được)", () => {
  const p = plan([base({ Transaction_ID: "EXP-2026-0010" }), base({ Transaction_ID: "EXP-2026-0011", "Link hóa đơn": "a".repeat(INVOICE_FILE_NAME_MAX + 1) })]);
  assert.equal(p.rows[0].label, "NEW");
  assert.equal(p.creates[0].invoiceFileName, null);
  assert.equal(p.rows[1].label, "ERROR");
  assert.deepEqual(p.rows[1].issues.map((i) => i.code), ["textTooLong"]);
  assert.equal(isInvoiceLink("http://a.vn/x"), true);
  assert.equal(isInvoiceLink("ftp://a.vn/x"), false);
  assert.equal(isInvoiceLink(`https://a.vn/${"x".repeat(1000)}`), false);
});

// ---------- OGS-446: tiền gửi / đầu tư không phải chi phí ----------

const LK_DEPOSIT: Sheet04Lookups = {
  ...LK,
  subCategories: [
    ...LK.subCategories,
    { id: "s_other", categoryId: "fincat_ga", name: "Others", accountCode: "6428" },
    { id: "finsub_ga_10", categoryId: "fincat_ga", name: "Tiền gửi / Đầu tư", accountCode: "1281" },
  ],
};

test("OGS-446: nhận diện tiền gửi — Mô tả có «chứng chỉ tiền gửi» / «tiền gửi có kỳ hạn» (không dấu, hoa thường tuỳ ý) hoặc Account override 1281", () => {
  assert.equal(isDepositExpense("Chứng chỉ tiền gửi Bảo Lộc", ""), true);
  assert.equal(isDepositExpense("CHUNG CHI TIEN GUI kỳ 6 tháng", undefined), true);
  assert.equal(isDepositExpense("Gửi tiền gửi có kỳ hạn 3 tháng", ""), true);
  assert.equal(isDepositExpense("Phí chuyển tiền", "1281"), true);
  assert.equal(isDepositExpense("Phí chuyển tiền", "242"), false);
  assert.equal(isDepositExpense("Lãi tiền gửi", ""), false);
  assert.equal(isDepositExpense(undefined, undefined), false);
});

test("OGS-446 (G2): dòng Chứng chỉ tiền gửi file ghi G&A / Others → Sub-category Tiền gửi / Đầu tư + Cảnh báo, không lên P&L; dòng khác giữ nguyên", () => {
  const p = plan(
    [
      base({ Transaction_ID: "EXP-2026-0500", "Expense Category": "G&A", "Sub-category": "Others", "Mô tả": "Chứng chỉ tiền gửi Bảo Lộc", "Expense Date": "2026-12-29", "Amount before VAT (gồm PIT)": "101649000" }),
      base({ Transaction_ID: "EXP-2026-0501", "Expense Category": "G&A", "Sub-category": "Others", "Mô tả": "Văn phòng phẩm" }),
    ],
    LK_DEPOSIT,
  );
  assert.deepEqual(
    p.rows.map((r) => [r.label, r.warnings.map((w) => w.code)]),
    [
      ["WARN", ["depositMoved"]],
      ["NEW", []],
    ],
  );
  assert.equal(p.rows[0].warnings[0].value, "G&A / Others → Tiền gửi / Đầu tư");
  assert.deepEqual(
    p.creates.map((c) => [c.code, c.categoryId, c.subCategoryId, c.excludeFromPnl]),
    [
      ["EXP-2026-0500", "fincat_ga", "finsub_ga_10", true],
      ["EXP-2026-0501", "fincat_ga", "s_other", false],
    ],
  );
  // Nhập lại khi dòng đã có trên OS (đã chuyển sang Tiền gửi / Đầu tư) → Bỏ qua, không đưa về G&A / Others.
  const again = plan([base({ Transaction_ID: "EXP-2026-0500", "Expense Category": "G&A", "Sub-category": "Others", "Mô tả": "Chứng chỉ tiền gửi Bảo Lộc" })], {
    ...LK_DEPOSIT,
    expenseCodes: new Set(["EXP-2026-0500"]),
  });
  assert.equal(again.rows[0].label, "SKIP");
  assert.deepEqual(again.creates, []);
});

test("OGS-446: chưa có Sub-category Tiền gửi / Đầu tư → giữ danh mục file, không lên P&L, Cảnh báo depositNoPnl", () => {
  const p = plan([base({ Transaction_ID: "EXP-2026-0502", "Expense Category": "G&A", "Sub-category": "Software Subscription", "Mô tả": "Chứng chỉ tiền gửi" })]);
  assert.deepEqual(p.rows[0].warnings.map((w) => w.code), ["depositNoPnl"]);
  assert.deepEqual([p.creates[0].subCategoryId, p.creates[0].excludeFromPnl], ["s_soft", true]);
});

// ---------- OGS-448: khoản chi Payroll lên P&L (Anna chốt 02/01/2027) ----------

const LK_PAYROLL: Sheet04Lookups = {
  ...LK,
  costCenters: [...LK.costCenters, { id: "cc3", code: "CC03", name: "Kinh doanh" }],
  categories: [...LK.categories, { id: "fincat_payroll", code: "PAYROLL", name: "Payroll" }],
  subCategories: [
    ...LK.subCategories,
    { id: "s_gtgt", categoryId: "fincat_ga", name: "Tax GTGT", accountCode: "3331" },
    { id: "finsub_payroll_01", categoryId: "fincat_payroll", name: "Salary & Allowance", accountCode: "334" },
    { id: "finsub_payroll_02", categoryId: "fincat_payroll", name: "BHXH Employee", accountCode: "3383" },
    { id: "finsub_payroll_03", categoryId: "fincat_payroll", name: "Freelancer", accountCode: "334" },
    { id: "s_payroll_pit", categoryId: "fincat_payroll", name: "PIT nộp thay", accountCode: "3335" },
    { id: "finsub_ga_10", categoryId: "fincat_ga", name: "Tiền gửi / Đầu tư", accountCode: "1281" },
  ],
};

const payroll = (over: Row): Row => base({ "Expense Category": "Payroll", "Sub-category": "Salary & Allowance", "Mô tả": "Lương tháng 3", ...over });

test("OGS-448 AC5: dòng Payroll ghi «Không ghi P&L» hoặc override 334 / 3383 → KHÔNG gắn cờ (lương lên P&L), mọi CC", () => {
  const p = plan(
    [
      payroll({ Transaction_ID: "EXP-1", "P&L Line (auto)": "Không ghi P&L" }),
      payroll({ Transaction_ID: "EXP-2", "Account override": "334", "Cost Center": "CC03" }),
      payroll({ Transaction_ID: "EXP-3", "Sub-category": "BHXH Employee", "Account override": "3383", "Ghi chú": "Không ghi P&L — lấy từ file HR" }),
      payroll({ Transaction_ID: "EXP-4", "Sub-category": "Freelancer", "Cost Center": "" }),
    ],
    LK_PAYROLL,
  );
  assert.deepEqual(p.rows.map((r) => r.label === "ERROR"), [false, false, false, false]);
  assert.deepEqual(
    p.creates.map((c) => [c.code, c.categoryId, c.accountOverride, c.excludeFromPnl]),
    [
      ["EXP-1", "fincat_payroll", null, false],
      ["EXP-2", "fincat_payroll", "334", false],
      ["EXP-3", "fincat_payroll", "3383", false],
      ["EXP-4", "fincat_payroll", null, false],
    ],
  );
});

test("OGS-448 AC5: tiền gửi 1281 và thuế 3335 / 3331 vẫn không lên P&L — kể cả khi nằm trong Category Payroll", () => {
  const p = plan(
    [
      payroll({ Transaction_ID: "EXP-10", "Account override": "3335" }),
      payroll({ Transaction_ID: "EXP-11", "Account override": "3331" }),
      payroll({ Transaction_ID: "EXP-12", "Sub-category": "PIT nộp thay" }),
      payroll({ Transaction_ID: "EXP-13", "Account override": "1281" }),
      payroll({ Transaction_ID: "EXP-14", "Mô tả": "Chứng chỉ tiền gửi Bảo Lộc" }),
      base({ Transaction_ID: "EXP-15", "Expense Category": "G&A", "Sub-category": "PIT" }),
      base({ Transaction_ID: "EXP-16", "Expense Category": "G&A", "Sub-category": "Tax GTGT" }),
    ],
    LK_PAYROLL,
  );
  assert.deepEqual(
    p.creates.map((c) => [c.code, c.excludeFromPnl]),
    [
      ["EXP-10", true],
      ["EXP-11", true],
      ["EXP-12", true],
      ["EXP-13", true],
      ["EXP-14", true],
      ["EXP-15", true],
      ["EXP-16", true],
    ],
  );
  // Tiền gửi trong Payroll vẫn chuyển sang Tiền gửi / Đầu tư (OGS-446).
  assert.equal(p.creates.find((c) => c.code === "EXP-13")!.subCategoryId, "finsub_ga_10");
});

test("OGS-448 AC5: dòng chi loại khác giữ luật cũ — override bất kỳ hoặc «Không ghi P&L» → gắn cờ; Payroll override 242 → luật cũ", () => {
  const p = plan(
    [
      base({ Transaction_ID: "EXP-20", "Account override": "242" }),
      base({ Transaction_ID: "EXP-21", "Account override": "334" }),
      base({ Transaction_ID: "EXP-22", "P&L Line (auto)": "Không ghi P&L" }),
      base({ Transaction_ID: "EXP-23" }),
      payroll({ Transaction_ID: "EXP-24", "Account override": "242" }),
    ],
    LK_PAYROLL,
  );
  assert.deepEqual(
    p.creates.map((c) => [c.code, c.excludeFromPnl]),
    [
      ["EXP-20", true],
      ["EXP-21", true],
      ["EXP-22", true],
      ["EXP-23", false],
      ["EXP-24", true],
    ],
  );
});

test("OGS-448: luật gắn cờ thuần — Payroll theo Category, thuế / tiền gửi theo TK Sub-category hoặc Account override (không phân biệt khoảng trắng)", () => {
  const f = (over: Partial<Parameters<typeof sheet04ExcludeFromPnl>[0]>) =>
    sheet04ExcludeFromPnl({ categoryId: "fincat_payroll", subAccountCode: "334", accountOverride: null, deposit: false, foNoPnl: false, ...over });
  assert.equal(f({}), false);
  assert.equal(f({ foNoPnl: true }), false);
  assert.equal(f({ accountOverride: " 3383 " }), false);
  assert.equal(f({ accountOverride: "3335" }), true);
  assert.equal(f({ subAccountCode: "3331" }), true);
  assert.equal(f({ subAccountCode: "1281" }), true);
  assert.equal(f({ deposit: true }), true);
  assert.equal(f({ categoryId: "fincat_ga", subAccountCode: "6428" }), false);
  assert.equal(f({ categoryId: "fincat_ga", subAccountCode: "6428", foNoPnl: true }), true);
  assert.equal(f({ categoryId: "fincat_ga", subAccountCode: "6428", accountOverride: "334" }), true);
});
