import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PAYMENT_STATUS,
  cogsOf,
  cogsRatio,
  contractFacts,
  contractMonths,
  daysOverdue,
  invoiceFacts,
  ogsLegsExceedGross,
  ogsProfit,
  paymentStatus,
  receivedByOgs,
  withVat,
} from "./finance-formulas";

const d = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const TODAY = d("2027-03-10");

test("Số tháng: tính cả tháng đầu và tháng cuối; thiếu ngày → trống", () => {
  assert.equal(contractMonths(d("2026-01-15"), d("2026-12-01")), 12);
  assert.equal(contractMonths(d("2026-03-01"), d("2026-03-31")), 1);
  assert.equal(contractMonths(d("2026-11-20"), d("2027-02-01")), 4);
  assert.equal(contractMonths(null, d("2027-02-01")), null);
  assert.equal(contractMonths(d("2026-11-20"), null), null);
  assert.equal(contractMonths(undefined, undefined), null);
});

test("Gồm VAT = trước VAT × (1 + VAT%), làm tròn đồng", () => {
  assert.equal(withVat(100_000_000, 10), 110_000_000);
  assert.equal(withVat(100_000_000, 0), 100_000_000);
  assert.equal(withVat(0, 10), 0);
  assert.equal(withVat(1_000, 8.5), 1_085);
  assert.equal(withVat(333, 10), 366); // 366,3 → 366
});

test("COGS, OGS Profit, % COGS — giá trị 0 thì % COGS để trống", () => {
  const cogs = cogsOf([{ amountExVat: 20_000_000 }, { amountExVat: 5_000_000 }]);
  assert.equal(cogs, 25_000_000);
  assert.equal(cogsOf([]), 0);
  assert.equal(ogsProfit(100_000_000, cogs), 75_000_000);
  assert.equal(ogsProfit(10_000_000, cogs), -15_000_000);
  assert.equal(cogsRatio(cogs, 100_000_000), 0.25);
  assert.equal(cogsRatio(cogs, 0), null);
  assert.equal(cogsRatio(0, 0), null);
});

test("Đã về OGS chỉ tính chặng có đích OGS và đã nối BNK chiều Vào", () => {
  assert.equal(
    receivedByOgs([
      { route: "CLIENT_OGS", amount: 10, bankDirection: "IN" },
      { route: "PARTNER_OGS", amount: 20, bankDirection: "IN" },
      { route: "CLIENT_PARTNER", amount: 40, bankDirection: "IN" },
      { route: "CLIENT_OGS", amount: 80, bankDirection: null },
      { route: "CLIENT_OGS", amount: 160, bankDirection: "OUT" },
    ]),
    30,
  );
  assert.equal(receivedByOgs([]), 0);
});

test("Days Overdue: chỉ khi còn nợ, nhỏ nhất 0, không có hạn → 0", () => {
  assert.equal(daysOverdue(d("2027-03-01"), TODAY, 1), 9);
  assert.equal(daysOverdue(d("2027-03-10"), TODAY, 1), 0);
  assert.equal(daysOverdue(d("2027-04-01"), TODAY, 1), 0);
  assert.equal(daysOverdue(d("2027-03-01"), TODAY, 0), 0);
  assert.equal(daysOverdue(d("2027-03-01"), TODAY, -5), 0);
  assert.equal(daysOverdue(null, TODAY, 100), 0);
});

test("Payment Status theo thứ tự Đã thu → Quá hạn → Thu một phần → Chưa thu", () => {
  assert.equal(paymentStatus({ outstanding: 0, daysOverdue: 5, received: 10 }), PAYMENT_STATUS.PAID);
  assert.equal(paymentStatus({ outstanding: -1, daysOverdue: 0, received: 10 }), PAYMENT_STATUS.PAID);
  assert.equal(paymentStatus({ outstanding: 5, daysOverdue: 3, received: 10 }), PAYMENT_STATUS.OVERDUE);
  assert.equal(paymentStatus({ outstanding: 5, daysOverdue: 0, received: 10 }), PAYMENT_STATUS.PARTIAL);
  assert.equal(paymentStatus({ outstanding: 5, daysOverdue: 0, received: 0 }), PAYMENT_STATUS.UNPAID);
});

test("AC5: 110 triệu quá hạn, mới Client → Đối tác → Đã về 0, Quá hạn; thêm Đối tác → OGS nối BNK Vào → Đã thu", () => {
  const base = { amountExVat: 100_000_000, vatRate: 10, dueDate: d("2027-02-28") };
  const first = invoiceFacts({ ...base, legs: [{ route: "CLIENT_PARTNER", amount: 110_000_000, bankDirection: null }] }, TODAY);
  assert.equal(first.gross, 110_000_000);
  assert.equal(first.received, 0);
  assert.equal(first.status, PAYMENT_STATUS.OVERDUE);
  assert.ok(first.daysOverdue > 0);
  const second = invoiceFacts(
    {
      ...base,
      legs: [
        { route: "CLIENT_PARTNER", amount: 110_000_000, bankDirection: null },
        { route: "PARTNER_OGS", amount: 110_000_000, bankDirection: "IN" },
      ],
    },
    TODAY,
  );
  assert.equal(second.received, 110_000_000);
  assert.equal(second.outstanding, 0);
  assert.equal(second.daysOverdue, 0);
  assert.equal(second.status, PAYMENT_STATUS.PAID);
});

test("Thu vượt: Outstanding âm, Payment Status = Đã thu, cờ cảnh báo", () => {
  const f = invoiceFacts({ amountExVat: 1_000, vatRate: 10, dueDate: d("2027-01-01"), legs: [{ route: "CLIENT_OGS", amount: 1_500, bankDirection: "IN" }] }, TODAY);
  assert.equal(f.outstanding, -400);
  assert.equal(f.status, PAYMENT_STATUS.PAID);
  assert.equal(f.daysOverdue, 0);
  assert.equal(f.overReceived, true);
  assert.equal(ogsLegsExceedGross([{ route: "CLIENT_OGS", amount: 1_500 }], 1_100), true);
  assert.equal(ogsLegsExceedGross([{ route: "CLIENT_PARTNER", amount: 1_500 }], 1_100), false);
  assert.equal(ogsLegsExceedGross([{ route: "PARTNER_OGS", amount: 1_100 }], 1_100), false);
});

test("Hợp đồng: Outstanding = tổng hóa đơn (gồm phụ lục), Days Overdue = lớn nhất, chưa có hóa đơn", () => {
  const inv = (amount: number, due: string, received: number) =>
    invoiceFacts({ amountExVat: amount, vatRate: 10, dueDate: d(due), legs: received ? [{ route: "CLIENT_OGS", amount: received, bankDirection: "IN" }] : [] }, TODAY);
  const facts = contractFacts({
    valueExVat: 200_000_000,
    vatRate: 10,
    startDate: d("2026-07-01"),
    endDate: d("2027-06-30"),
    expenses: [{ amountExVat: 50_000_000 }],
    invoices: [inv(100_000_000, "2027-03-05", 110_000_000), inv(50_000_000, "2027-02-08", 0), inv(10_000_000, "2027-03-20", 0)],
  });
  assert.equal(facts.months, 12);
  assert.equal(facts.gross, 220_000_000);
  assert.equal(facts.cogs, 50_000_000);
  assert.equal(facts.profit, 150_000_000);
  assert.equal(facts.cogsRatio, 0.25);
  assert.equal(facts.outstanding, 55_000_000 + 11_000_000);
  assert.equal(facts.received, 110_000_000);
  assert.equal(facts.daysOverdue, 30);
  assert.equal(facts.status, PAYMENT_STATUS.OVERDUE);

  const empty = contractFacts({ valueExVat: 0, vatRate: 10, startDate: null, endDate: null, expenses: [], invoices: [] });
  assert.equal(empty.status, PAYMENT_STATUS.NO_INVOICE);
  assert.equal(empty.months, null);
  assert.equal(empty.cogsRatio, null);
  assert.equal(empty.outstanding, 0);
  assert.equal(empty.daysOverdue, 0);
});
