import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FIN_MSG,
  bankSchema,
  contractSchema,
  docMissing,
  expenseSchema,
  invoiceSchema,
  legSchema,
  legUnverified,
  parseFinanceInput,
  vendorSchema,
} from "./finance-model";
import { parseFinanceTab } from "./finance-catalog";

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

test("Hóa đơn: đúng 1 hợp đồng (bắt buộc), hạn ≥ ngày xuất, VAT bỏ trống → null (lấy theo hợp đồng)", () => {
  assert.throws(() => parseFinanceInput(invoiceSchema, { amountExVat: 1 }), /hợp đồng/);
  assert.throws(
    () => parseFinanceInput(invoiceSchema, { contractId: "c1", amountExVat: 1, issueDate: "2027-01-10", dueDate: "2027-01-09" }),
    lit(FIN_MSG.dueBeforeIssue),
  );
  const inv = parseFinanceInput(invoiceSchema, { contractId: "c1", amountExVat: 1, issueDate: "2027-01-10", dueDate: "2027-01-10" });
  assert.equal(inv.vatRate, null);
  assert.equal(inv.issueDate?.toISOString(), "2027-01-10T00:00:00.000Z");
});

test("Chặng: chỉ chặng có đích OGS được nối BNK; ngày bắt buộc", () => {
  assert.throws(() => parseFinanceInput(legSchema, { route: "CLIENT_PARTNER", amount: 1, date: "2027-01-01", bankTransactionId: "b1" }), lit(FIN_MSG.bankNotForLeg));
  assert.ok(parseFinanceInput(legSchema, { route: "PARTNER_OGS", amount: 1, date: "2027-01-01", bankTransactionId: "b1" }));
  assert.throws(() => parseFinanceInput(legSchema, { route: "CLIENT_OGS", amount: 1, date: "" }), /Ngày bắt buộc/);
});

test("Khoản chi / BNK / NCC: trường bắt buộc và link chứng từ", () => {
  assert.throws(() => parseFinanceInput(expenseSchema, { date: "2027-01-01", amountExVat: 1, vatRate: 10 }), /Cost Center/);
  assert.throws(() => parseFinanceInput(expenseSchema, { date: "2027-01-01", costCenterId: "c", amountExVat: 1, vatRate: 10, docUrl: "abc" }), /Link chứng từ/);
  assert.throws(() => parseFinanceInput(bankSchema, { date: "2027-01-01", direction: "X", amount: 1 }), /Chiều/);
  assert.equal(parseFinanceInput(bankSchema, { date: "2027-01-01", direction: "IN", amount: 1 }).direction, "IN");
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
