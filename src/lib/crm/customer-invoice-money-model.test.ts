import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  EMPTY_CUSTOMER_INVOICE_MONEY,
  invoiceOwnerCustomer,
  sumCustomerInvoiceMoney,
  totalCustomerInvoiceMoney,
  type CustomerInvoiceInput,
} from "./customer-invoice-money-model";
import { clientFinance } from "./clients-overview-model";
import { invoiceClientsWhere, invoiceScope } from "@/lib/finance/finance-scope";
import { withVat } from "@/lib/finance/finance-formulas";

// OGS-447 — Đã thu / Còn phải thu của khách theo hóa đơn của khách (kể cả hóa đơn chưa gắn hợp đồng), khớp tab Tài chính.

const TODAY = new Date("2027-01-02T00:00:00.000Z");
const paid = (amount: number) => ({ route: "CLIENT_OGS", amount, bankDirection: "IN" });

const inv = (over: Partial<CustomerInvoiceInput>): CustomerInvoiceInput => ({
  customerId: null,
  revenueType: "REVENUE",
  amountExVat: 0,
  vatRate: 0,
  dueDate: null,
  legs: [],
  project: null,
  contractProject: null,
  ...over,
});

test("hóa đơn thuộc khách: khách ghi ở hóa đơn thắng; chưa ghi → dự án của hóa đơn, không có thì dự án của hợp đồng", () => {
  const order = ["adiva", "nexhub"];
  assert.equal(invoiceOwnerCustomer(inv({ customerId: "adiva" }), order), "adiva");
  // Ghi khách khác (ngoài danh sách) → không tính, dù dự án gắn khách đang xem.
  assert.equal(invoiceOwnerCustomer(inv({ customerId: "facial", project: { customerIds: ["adiva"] } }), order), null);
  assert.equal(invoiceOwnerCustomer(inv({ project: { customerIds: ["nexhub"] } }), order), "nexhub");
  // Có dự án ở hóa đơn → không xét dự án của hợp đồng (như invoiceScope).
  assert.equal(invoiceOwnerCustomer(inv({ project: { customerIds: ["x"] }, contractProject: { customerIds: ["adiva"] } }), order), null);
  assert.equal(invoiceOwnerCustomer(inv({ contractProject: { customerIds: ["adiva"] } }), order), "adiva");
  // Không khách, không dự án (hóa đơn FO chưa gắn gì) → không thuộc ai.
  assert.equal(invoiceOwnerCustomer(inv({}), order), null);
  // Dự án gắn 2 khách đang xem → khách đứng trước (mỗi hóa đơn 1 lần).
  assert.equal(invoiceOwnerCustomer(inv({ project: { customerIds: ["nexhub", "adiva"] } }), order), "adiva");
});

test("AC2: Adiva — hóa đơn nhập từ FO chưa gắn hợp đồng (INV-2026-041, 042) vẫn vào Đã thu / Còn phải thu; D9: chặng chưa nối NH chưa tính", () => {
  const money = sumCustomerInvoiceMoney(
    [
      // INV-2026-041: 50tr + VAT 8% = 54tr, đã thu 20tr (đã nối NH) + 10tr chưa nối NH (chưa tính — D9).
      inv({ customerId: "adiva", amountExVat: 50_000_000, vatRate: 8, legs: [paid(20_000_000), { route: "CLIENT_OGS", amount: 10_000_000, bankDirection: null }] }),
      // INV-2026-042: đã thu đủ 104.512.757.
      inv({ customerId: "adiva", amountExVat: 96_771_071, vatRate: 8, legs: [paid(104_512_757)] }),
      // INV-2026-043 của Facial Bar — không tính.
      inv({ customerId: "facial", amountExVat: 10_000_000, vatRate: 10 }),
    ],
    ["adiva"],
    TODAY,
  );
  const a = money.get("adiva")!;
  assert.equal(a.invoices, 2);
  assert.equal(a.received, 124_512_757);
  assert.equal(a.outstanding, withVat(50_000_000, 8) - 20_000_000 + (withVat(96_771_071, 8) - 104_512_757));
  assert.equal(money.has("facial"), false);
  // AC4: Adiva chưa có hợp đồng → Giá trị HĐ 0, % "—" (null), Còn phải thu theo hóa đơn — không âm vì không lấy Giá trị HĐ − Đã thu.
  const f = clientFinance(0, a);
  assert.equal(f.percent, null);
  assert.equal(f.received, 124_512_757);
  assert.ok(f.outstanding >= 0);
});

test("OGS-378 vẫn tách Tiền cọc / Thu hộ; khách không có hóa đơn → dòng rỗng", () => {
  const money = sumCustomerInvoiceMoney(
    [
      inv({ customerId: "c1", amountExVat: 10_000_000, legs: [paid(10_000_000)] }),
      inv({ customerId: "c1", revenueType: "DEPOSIT", amountExVat: 5_000_000, legs: [paid(5_000_000)] }),
      inv({ customerId: "c1", revenueType: "COLLECTION_3388", amountExVat: 2_000_000, legs: [paid(1_000_000)] }),
    ],
    ["c1", "c2"],
    TODAY,
  );
  assert.deepEqual(money.get("c1"), { received: 16_000_000, outstanding: 1_000_000, depositReceived: 5_000_000, collectionReceived: 1_000_000, invoices: 3 });
  assert.deepEqual(money.get("c2"), EMPTY_CUSTOMER_INVOICE_MONEY);
  const f = clientFinance(40_000_000, money.get("c1")!);
  assert.equal(f.received, 10_000_000);
  assert.equal(f.percent, 25);
  assert.deepEqual(totalCustomerInvoiceMoney(money.values()), money.get("c1"));
});

test("điều kiện hóa đơn theo khách = đúng ô Client của tab Tài chính (invoiceScope); nhiều khách dùng `in`; rỗng → không hóa đơn nào", () => {
  assert.deepEqual({ AND: [invoiceClientsWhere(["C1"])] }, invoiceScope({ client: "C1", brand: null }));
  const many = JSON.stringify(invoiceClientsWhere(["C1", "C2"]));
  assert.ok(many.includes('"customerId":{"in":["C1","C2"]}'));
  assert.ok(many.includes('"crmCustomerLinks":{"some":{"customerId":{"in":["C1","C2"]}}}'));
  assert.deepEqual(invoiceClientsWhere([]), { id: { in: [] } });
});

test("nối dây: customer-money đọc hóa đơn bằng invoiceClientsWhere, tính bằng sumCustomerInvoiceMoney", () => {
  const src = readFileSync(join(__dirname, "customer-money.ts"), "utf8");
  assert.match(src, /where: invoiceClientsWhere\(customerIds\)/);
  assert.match(src, /return sumCustomerInvoiceMoney\(/);
});
