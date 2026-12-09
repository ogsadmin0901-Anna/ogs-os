// node:test — chạy: node --import tsx --test src/lib/import/sales.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchColumns, sheetRows } from "@/lib/import/import-model";
import { SALES_CUSTOMER_SHEET, SALES_DEAL_SHEET, type SalesCustomerField, type SalesDealField } from "@/lib/import/mapping";
import { findMember, maxCodeNumber, planSales } from "@/lib/import/sales";
import type { SalesContext } from "@/lib/import/store";

const ctx: SalesContext = {
  stages: [
    { id: "s-pitch", name: "Pitching", phase: "LEAD" },
    { id: "s-inactive", name: "Inactive/ Closed", phase: "WON" },
    { id: "s-cancel", name: "Cancel", phase: "LOST" },
  ],
  members: [
    { id: "u1", username: "lan.nguyen", email: null, name: "Nguyễn Lan" },
    { id: "u2", username: "lan.tran", email: "lan@x.vn", name: "Nguyễn Lan" },
  ],
  customers: [{ id: "c-old", code: "CUS009", name: "Bida Có Sẵn" }],
  dealCodes: ["DEAL020"],
};

const customers = (rows: string[][]) =>
  sheetRows<SalesCustomerField>([["Mã KH", "Tên khách hàng", "Người phụ trách"], ...rows], matchColumns(SALES_CUSTOMER_SHEET, ["Mã KH", "Tên khách hàng", "Người phụ trách"]));
const DEAL_HEADER = ["Mã deal", "Tên deal", "Mã KH", "Giá trị (VND)", "Ngày nhận lead", "Trạng thái", "Lý do mất"];
const deals = (rows: string[][]) => sheetRows<SalesDealField>([DEAL_HEADER, ...rows], matchColumns(SALES_DEAL_SHEET, DEAL_HEADER));

test("người phụ trách: username / email, tên chỉ khi khớp đúng 1 người", () => {
  assert.equal(findMember("LAN.NGUYEN", ctx.members), "u1");
  assert.equal(findMember("lan@x.vn", ctx.members), "u2");
  assert.equal(findMember("Nguyễn Lan", ctx.members), null); // 2 người cùng tên → không đoán
  assert.equal(findMember("", ctx.members), null);
});

test("mã lớn nhất", () => {
  assert.equal(maxCodeNumber(["CUS001", "CUS150", "CUS-200", "KH000999"], "CUS"), 150);
  assert.equal(maxCodeNumber(["DEAL007", "DEAL12"], "DEAL"), 12);
  assert.equal(maxCodeNumber([], "CUS"), 0);
});

test("khách: đã có từ lô trước bỏ qua trước mọi kiểm tra; lỗi gom đủ lý do", () => {
  const plan = planSales({
    customers: customers([
      ["CUS001", "A", ""],
      ["cus002", "", "ai.do"],
      ["CUS009", "Bida có sẵn", ""],
    ]),
    deals: [],
    ctx,
    importedCustomers: new Map([["CUS001", "c1"]]),
    importedDeals: new Map(),
  });
  assert.deepEqual(plan.customers.map((r) => r.outcome), ["ALREADY", "REJECTED", "REJECTED"]);
  assert.deepEqual(plan.customers[1].issues.map((i) => i.kind), ["NONSTANDARD", "INVALID", "MISSING_RELATION"]);
  assert.deepEqual(plan.customers[2].issues.map((i) => i.kind), ["DUPLICATE", "DUPLICATE"]); // mã + tên đã có trong OS
});

test("deal: Pending/ Cancel chờ duyệt; Cancel cần lý do; khách lấy từ file / OS / lô trước", () => {
  const plan = planSales({
    customers: customers([["CUS010", "Khách mới", ""], ["CUS011", "", ""]]),
    deals: deals([
      ["DEAL001", "Mới", "CUS010", "1.000.000", "05/01/2026", "Pitching", ""],
      ["DEAL002", "Khách OS", "CUS009", "2000000", "2026-01-06", "inactive /closed", ""],
      ["DEAL003", "Khách lô trước", "CUS001", "3000000", "2026-01-07", "Cancel", "Giá cao"],
      ["DEAL004", "Chờ duyệt", "CUS999", "", "", "Pending/ Cancel", ""],
      ["DEAL005", "Cancel thiếu lý do", "CUS009", "5000000", "2026-01-08", "Cancel", ""],
      ["DEAL006", "Khách bị loại", "CUS011", "6000000", "2026-01-09", "Pitching", ""],
      ["DEAL020", "Trùng OS", "CUS009", "", "2026-01-10", "Pitching", ""],
      ["DEAL007", "Âm", "CUS009", "-5", "2026-02-30", "Pitching", ""],
    ]),
    ctx: { ...ctx, customers: [...ctx.customers, { id: "c-imp", code: "CUS001", name: "Khách lô trước" }] },
    importedCustomers: new Map([["CUS001", "c-imp"]]),
    importedDeals: new Map(),
  });
  const by = new Map(plan.deals.map((d) => [d.code, d]));
  assert.equal(by.get("DEAL001")!.outcome, "IMPORT");
  assert.equal(by.get("DEAL001")!.data!.customerId, null); // khách nhập cùng lô — gắn sau khi ghi
  assert.equal(by.get("DEAL001")!.data!.leadDate, "2026-01-05");
  assert.equal(by.get("DEAL001")!.data!.value, 1_000_000);
  assert.equal(by.get("DEAL002")!.data!.customerId, "c-old");
  assert.equal(by.get("DEAL002")!.data!.stageId, "s-inactive");
  assert.equal(by.get("DEAL003")!.data!.customerId, "c-imp");
  assert.equal(by.get("DEAL003")!.data!.lossReason, "Giá cao");
  assert.equal(by.get("DEAL004")!.outcome, "PENDING"); // dù khách không có / thiếu ngày — chờ OGS duyệt trước
  assert.match(by.get("DEAL005")!.issues[0].reason, /lý do mất/);
  assert.equal(by.get("DEAL006")!.issues[0].kind, "MISSING_RELATION");
  assert.equal(by.get("DEAL020")!.issues[0].kind, "DUPLICATE");
  assert.deepEqual(by.get("DEAL007")!.issues.map((i) => i.reason), ["Giá trị deal không được âm", "Ngày nhận lead “2026-02-30” không phải ngày"]);
  assert.equal(plan.dealMoney.length, 6); // dòng có số tiền (kể cả bị loại); DEAL004 + DEAL020 trống tiền
});
