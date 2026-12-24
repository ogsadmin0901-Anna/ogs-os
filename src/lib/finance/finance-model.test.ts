import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FIN_MSG,
  bankSchema,
  contractSchema,
  docMissing,
  expenseSchema,
  invoiceSchema,
  legacyStatusProblem,
  legSchema,
  legUnverified,
  subCategorySchema,
  parseFinanceInput,
  vendorSchema,
} from "./finance-model";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CONTRACT_STATUSES, CONTRACT_STATUS_CODE, contractStatusChoices, parseFinanceTab } from "./finance-catalog";

const lit = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));

const CONTRACT = {
  kind: "CONTRACT",
  projectId: "prj1",
  title: "Hợp đồng giả A",
  status: "Đang review HD",
  billingFrequency: "Chưa nhập",
  valueExVat: 100_000_000,
  vatRate: 10,
  costCenterId: "cc1",
  collectionRoute: "DIRECT",
};

test("Hợp đồng hợp lệ; Phụ lục phải có hợp đồng gốc; Hợp đồng thì bỏ hợp đồng gốc", () => {
  const ok = parseFinanceInput(contractSchema, { ...CONTRACT, parentContractId: "x1" });
  assert.equal(ok.parentContractId, null);
  assert.equal(ok.revenueRecognition, null);
  assert.throws(() => parseFinanceInput(contractSchema, { ...CONTRACT, kind: "ANNEX" }), lit(FIN_MSG.annexNeedsParent));
  assert.equal(parseFinanceInput(contractSchema, { ...CONTRACT, kind: "ANNEX", parentContractId: "x1" }).parentContractId, "x1");
});

test("Hợp đồng: dự án để trống được (Cấp PRJ sau khi ký — OGS-177), Phụ lục cũ bắt buộc dự án; danh mục đúng chữ, ngày kết thúc ≥ bắt đầu, đối tác khi thu qua đối tác", () => {
  assert.equal(parseFinanceInput(contractSchema, { ...CONTRACT, projectId: "" }).projectId, null);
  assert.throws(() => parseFinanceInput(contractSchema, { ...CONTRACT, kind: "ANNEX", parentContractId: "x1", projectId: "" }), /Dự án/);
  assert.throws(() => parseFinanceInput(contractSchema, { ...CONTRACT, status: "Lạ" }), /Contract Status/);
  assert.throws(() => parseFinanceInput(contractSchema, { ...CONTRACT, startDate: "2027-02-01", endDate: "2027-01-31" }), lit(FIN_MSG.endBeforeStart));
  assert.ok(parseFinanceInput(contractSchema, { ...CONTRACT, startDate: "2027-02-01", endDate: "2027-02-01" }));
  assert.throws(() => parseFinanceInput(contractSchema, { ...CONTRACT, collectionRoute: "PARTNER" }), lit(FIN_MSG.partnerRequired));
  assert.equal(parseFinanceInput(contractSchema, { ...CONTRACT, partnerVendorId: "v1" }).partnerVendorId, null);
});

test("Tiền: số nguyên ≥ 0; VAT% 0–100, tối đa 2 số lẻ", () => {
  assert.throws(() => parseFinanceInput(contractSchema, { ...CONTRACT, valueExVat: -1 }), /không được âm/);
  assert.throws(() => parseFinanceInput(contractSchema, { ...CONTRACT, valueExVat: 1.5 }), /số nguyên/);
  assert.throws(() => parseFinanceInput(contractSchema, { ...CONTRACT, vatRate: 10.123 }), /2 số lẻ/);
  assert.throws(() => parseFinanceInput(contractSchema, { ...CONTRACT, vatRate: 101 }), /tối đa 100/);
  assert.equal(parseFinanceInput(contractSchema, { ...CONTRACT, vatRate: 8.25 }).vatRate, 8.25);
});

test("Hóa đơn: hạn ≥ ngày xuất, VAT bỏ trống → null (lấy theo hợp đồng)", () => {
  assert.throws(
    () => parseFinanceInput(invoiceSchema, { contractId: "c1", amountExVat: 1, issueDate: "2027-01-10", dueDate: "2027-01-09" }),
    lit(FIN_MSG.dueBeforeIssue),
  );
  const inv = parseFinanceInput(invoiceSchema, { contractId: "c1", amountExVat: 1, issueDate: "2027-01-10", dueDate: "2027-01-10" });
  assert.equal(inv.vatRate, null);
  assert.equal(inv.issueDate?.toISOString(), "2027-01-10T00:00:00.000Z");
});

test("OGS-203 Nhập Thu: hợp đồng / dự án Không gắn được, Invoice Total gồm VAT, Hình thức thu, mã gửi lại", () => {
  const inv = parseFinanceInput(invoiceSchema, { customerId: "cus1", contractId: "", projectId: "", amountGross: 1_100_000, paymentMethod: "TRANSFER" });
  assert.equal(inv.contractId, null);
  assert.equal(inv.projectId, null);
  assert.equal(inv.amountGross, 1_100_000);
  assert.equal(inv.amountExVat, null);
  assert.equal(inv.paymentMethod, "TRANSFER");
  assert.equal(inv.revenueType, "REVENUE");
  // 5 Loại doanh thu (2 loại mới), 4 Hình thức thu.
  for (const t of ["REVENUE", "FINANCIAL_INCOME", "OTHER_INCOME", "DEPOSIT", "COLLECTION_3388"]) {
    assert.equal(parseFinanceInput(invoiceSchema, { amountGross: 1, revenueType: t }).revenueType, t);
  }
  for (const m of ["TRANSFER", "OFFSET", "ACCEPTANCE_DEDUCTION", "DEPOSIT"]) assert.equal(parseFinanceInput(invoiceSchema, { amountGross: 1, paymentMethod: m }).paymentMethod, m);
  assert.throws(() => parseFinanceInput(invoiceSchema, { amountGross: 1, paymentMethod: "CASH" }), /Hình thức thu/);
  // Thiếu cả tổng tiền lẫn tiền trước VAT → báo.
  assert.throws(() => parseFinanceInput(invoiceSchema, { customerId: "cus1" }), lit(FIN_MSG.amountRequired));
  assert.equal(parseFinanceInput(invoiceSchema, { amountGross: 1, clientRequestId: "abcdef0123456789" }).clientRequestId, "abcdef0123456789");
  assert.throws(() => parseFinanceInput(invoiceSchema, { amountGross: 1, clientRequestId: "x y" }), /Mã không hợp lệ/);
});

test("OGS-203 Nhập Chi: Category / Sub-category, PIT chỉ 0 hoặc 10 (mặc định 0)", () => {
  const base = { date: "2027-01-01", costCenterId: "cc1", amountExVat: 1_000_000, vatRate: 10 };
  const e = parseFinanceInput(expenseSchema, { ...base, categoryId: "fincat_cogs", subCategoryId: "finsub_cogs_01", pitRate: 10 });
  assert.equal(e.categoryId, "fincat_cogs");
  assert.equal(e.subCategoryId, "finsub_cogs_01");
  assert.equal(e.pitRate, 10);
  assert.equal(parseFinanceInput(expenseSchema, base).pitRate, 0);
  assert.throws(() => parseFinanceInput(expenseSchema, { ...base, pitRate: 5 }), /PIT%/);
});

test("OGS-203 Sub-category mới: tên + Account_Code bắt buộc, Ghi P&L mặc định Có", () => {
  const s = parseFinanceInput(subCategorySchema, { categoryId: "fincat_ga", name: "  Thuê kho ", accountCode: "6428" });
  assert.equal(s.name, "Thuê kho");
  assert.equal(s.inPnl, true);
  assert.equal(parseFinanceInput(subCategorySchema, { categoryId: "fincat_ga", name: "A", accountCode: "334", inPnl: false }).inPnl, false);
  assert.throws(() => parseFinanceInput(subCategorySchema, { categoryId: "fincat_ga", name: "", accountCode: "6428" }), /bắt buộc/);
  assert.throws(() => parseFinanceInput(subCategorySchema, { categoryId: "fincat_ga", name: "A", accountCode: "" }), /Account_Code/);
  assert.throws(() => parseFinanceInput(subCategorySchema, { categoryId: "fincat_ga", name: "A", accountCode: "6 4" }), /Account_Code/);
});

test("Chặng: chỉ chặng có đích OGS được nối BNK; ngày bắt buộc", () => {
  assert.throws(() => parseFinanceInput(legSchema, { route: "CLIENT_PARTNER", amount: 1, date: "2027-01-01", bankTransactionId: "b1" }), lit(FIN_MSG.bankNotForLeg));
  assert.ok(parseFinanceInput(legSchema, { route: "PARTNER_OGS", amount: 1, date: "2027-01-01", bankTransactionId: "b1" }));
  assert.throws(() => parseFinanceInput(legSchema, { route: "CLIENT_OGS", amount: 1, date: "" }), /Ngày bắt buộc/);
});

test("Khoản chi / BNK / NCC: trường bắt buộc và link chứng từ", () => {
  assert.throws(() => parseFinanceInput(expenseSchema, { date: "2027-01-01", amountExVat: 1, vatRate: 10 }), /Cost Center/);
  assert.throws(() => parseFinanceInput(expenseSchema, { date: "2027-01-01", costCenterId: "c", amountExVat: 1, vatRate: 10, docUrl: "abc" }), /Link chứng từ/);
  // OGS-250: form giao dịch theo cột sheet 05 — Money In / Money Out, 1 dòng chỉ có 1 trong 2; ô mới trống → null.
  assert.throws(() => parseFinanceInput(bankSchema, { date: "2027-01-01", moneyIn: 1, moneyOut: 1 }), lit(FIN_MSG.bankInOutBoth));
  assert.throws(() => parseFinanceInput(bankSchema, { date: "", moneyIn: 1, moneyOut: 0 }), /Transaction Date bắt buộc/);
  const bank = parseFinanceInput(bankSchema, { date: "2027-01-01", moneyIn: 1, moneyOut: 0, fee: null, statementBalance: -5, code: " " });
  assert.equal(bank.moneyIn, 1);
  assert.equal(bank.fee, null);
  assert.equal(bank.statementBalance, -5);
  assert.equal(bank.code, null);
  assert.throws(() => parseFinanceInput(vendorSchema, { name: "  " }), /Tên nhà cung cấp bắt buộc/);
  assert.equal(parseFinanceInput(vendorSchema, { name: " NCC giả " }).name, "NCC giả");
});

test("Chưa xác minh: thiếu chứng từ, hoặc chặng về OGS chưa nối BNK", () => {
  assert.equal(docMissing(null), true);
  assert.equal(docMissing("  "), true);
  assert.equal(docMissing("https://x"), false);
  assert.equal(legUnverified({ route: "CLIENT_OGS", docUrl: "https://x", bankTransactionId: null }), true);
  assert.equal(legUnverified({ route: "CLIENT_OGS", docUrl: "https://x", bankTransactionId: "b" }), false);
  assert.equal(legUnverified({ route: "CLIENT_PARTNER", docUrl: "https://x", bankTransactionId: null }), false);
  assert.equal(legUnverified({ route: "CLIENT_PARTNER", docUrl: null, bankTransactionId: null }), true);
});

test("parseFinanceTab (OGS-201): tab lạ → Dashboard, link cũ → tab V6.3 chứa màn đó", () => {
  assert.equal(parseFinanceTab("locks"), "pnl");
  assert.equal(parseFinanceTab("xyz"), "dashboard");
  assert.equal(parseFinanceTab(undefined), "dashboard");
});

test("Định dạng tiền / ngày / %, tìm không dấu", async () => {
  const { formatPercent, formatVnd, formatYmd, matchSearch } = await import("./finance-format");
  assert.equal(formatVnd(110_000_000), "110.000.000");
  assert.equal(formatVnd(-400), "-400");
  assert.equal(formatVnd(null), "—");
  assert.equal(formatYmd("2027-01-15"), "15/01/2027");
  assert.equal(formatYmd(null), "—");
  assert.equal(formatPercent(0.25), "25%");
  assert.equal(formatPercent(null), "—");
  assert.equal(matchSearch("khach gia", "Khách giả A"), true);
  assert.equal(matchSearch("CON00", null, "CON001"), true);
  assert.equal(matchSearch("xyz", "CON001"), false);
  assert.equal(matchSearch("  ", "CON001"), true);
});

// ---------- OGS-240: Trạng thái HĐ theo Mockup V6.3 ----------

const viMessages = () => JSON.parse(readFileSync(join(process.cwd(), "messages", "vi.json"), "utf8"));

test("OGS-240 AC1/AC2: danh mục 8 Trạng thái HĐ đúng tên hiển thị + đúng thứ tự Mockup V6.3, không có Tạm dừng", () => {
  const vi = viMessages().common.finContractStatus;
  assert.deepEqual(
    CONTRACT_STATUSES.map((s) => vi[CONTRACT_STATUS_CODE[s]]),
    ["Đang review HĐ", "Đang ký HĐ", "Đã ký HĐ", "Đang thực hiện", "Đang nghiệm thu", "Hoàn thành", "Đã nghiệm thu & thanh lý HĐ", "Hủy HĐ"],
  );
  assert.ok(!(CONTRACT_STATUSES as readonly string[]).includes("Tạm dừng"));
  assert.equal(viMessages().components.finance.frame.tatCaTrangThai, "Tất cả trạng thái");
  const en = JSON.parse(readFileSync(join(process.cwd(), "messages", "en.json"), "utf8")).common.finContractStatus;
  for (const code of Object.values(CONTRACT_STATUS_CODE)) assert.ok(en[code] && vi[code], code);
});

test("OGS-240 AC3: giữ chữ lưu DB, chỉ đổi chữ hiển thị; HĐ cũ Tạm dừng vẫn có tên", () => {
  const vi = viMessages().common.finContractStatus;
  const shown = (db: keyof typeof CONTRACT_STATUS_CODE) => vi[CONTRACT_STATUS_CODE[db]];
  assert.equal(shown("Đang review HD"), "Đang review HĐ");
  assert.equal(shown("Chờ ký"), "Đang ký HĐ");
  assert.equal(shown("Đã ký"), "Đã ký HĐ");
  assert.equal(shown("Đã thanh lý"), "Đã nghiệm thu & thanh lý HĐ");
  assert.equal(shown("Hủy"), "Hủy HĐ");
  assert.equal(shown("Tạm dừng"), "Tạm dừng");
  assert.deepEqual(CONTRACT_STATUSES.slice(0, 4), ["Đang review HD", "Chờ ký", "Đã ký", "Đang thực hiện"], "chữ DB cũ không đổi");
});

test("OGS-240: ô Status HĐ — HĐ đang Tạm dừng vẫn hiện (thêm cuối), HĐ khác chỉ 8 mục; lưu lại giữ Tạm dừng được, chọn mới thì không", () => {
  assert.deepEqual(contractStatusChoices(null), [...CONTRACT_STATUSES]);
  assert.deepEqual(contractStatusChoices("Đã ký"), [...CONTRACT_STATUSES]);
  assert.deepEqual(contractStatusChoices("Tạm dừng"), [...CONTRACT_STATUSES, "Tạm dừng"]);
  assert.deepEqual(contractStatusChoices("Lạ"), [...CONTRACT_STATUSES]);
  assert.equal(parseFinanceInput(contractSchema, { ...CONTRACT, status: "Tạm dừng" }).status, "Tạm dừng");
  assert.equal(parseFinanceInput(contractSchema, { ...CONTRACT, status: "Đang nghiệm thu" }).status, "Đang nghiệm thu");
  assert.equal(legacyStatusProblem("Tạm dừng", "Tạm dừng"), null, "sửa trường khác của HĐ cũ");
  assert.equal(legacyStatusProblem("Tạm dừng", "Đang thực hiện"), null, "đổi sang trạng thái mới");
  assert.match(legacyStatusProblem(null, "Tạm dừng") ?? "", /Tạm dừng/, "tạo mới");
  assert.match(legacyStatusProblem("Đã ký", "Tạm dừng") ?? "", /đã bỏ/);
});
