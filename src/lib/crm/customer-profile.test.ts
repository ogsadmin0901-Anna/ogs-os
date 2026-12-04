// node:test — chạy: node --import tsx --test src/lib/crm/customer-profile.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  customerPageViews,
  parseCustomerPageView,
  contactTypeLabel,
  canonicalProvince,
} from "@/lib/crm/customer-profile";

test("kiểu xem trang Khách hàng (OGS-16): chỉ còn Danh sách | Sheet, không còn Kanban / Bản đồ", () => {
  assert.deepEqual(customerPageViews({ hasSheet: true }).map((v) => v.label), ["Danh sách", "Sheet"]);
  assert.deepEqual(customerPageViews({ hasSheet: false }).map((v) => v.value), ["list"]);
});

test("OGS-16 AC1: vào trang không có ?view (hay link cũ ?view=kanban / map) → luôn mở Danh sách", () => {
  assert.equal(parseCustomerPageView(undefined), "list");
  assert.equal(parseCustomerPageView(null), "list");
  assert.equal(parseCustomerPageView(""), "list");
  assert.equal(parseCustomerPageView("kanban"), "list");
  assert.equal(parseCustomerPageView("map"), "list");
  assert.equal(parseCustomerPageView("list"), "list");
  assert.equal(parseCustomerPageView("sheet"), "sheet");
  assert.equal(parseCustomerPageView("SHEET"), "list");
});

test("nhãn loại liên hệ (lịch sử thay đổi cũ / chiến dịch)", () => {
  assert.equal(contactTypeLabel("B2B"), "B2B");
  assert.equal(contactTypeLabel("CUSTOMER"), "Khách hàng");
  assert.equal(contactTypeLabel(null), "");
});

test("canonicalProvince: không dấu / tiền tố tỉnh → tên chuẩn, không khớp giữ nguyên", () => {
  assert.equal(canonicalProvince("khanh hoa"), "Khánh Hòa");
  assert.equal(canonicalProvince("Thành phố Hà Nội"), "Hà Nội");
  assert.equal(canonicalProvince(" Nơi khác "), "Nơi khác");
});
