// node:test — chạy: npx tsx --test src/lib/crm/customer-list-query.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL, NONE, clearCustomerFilters, customerFilterCount, customerListCodec, customerListFilterLabel, hasCustomerFilter } from "@/lib/crm/customer-list-query";
import { canonicalSearch, mergeSearch } from "@/lib/url-state-model";

const codec = customerListCodec({
  showSales: true,
  picIds: new Set(["u1"]),
  sourceIds: new Set(["s1"]),
  statusIds: new Set(["st1"]),
  industryIds: new Set(["i1"]),
});

test("customerListCodec: đọc đủ view sẵn, Deal mở, Tương tác, sắp xếp, PIC, nguồn, trạng thái, ngành, kiểu xem", () => {
  const q = codec.parse(new URLSearchParams("preset=followup&f=open,stale_touch&sort=touch&pic=u1&src=s1&st=st1&ind=i1&view=sheet"));
  assert.deepEqual(q, {
    preset: "followup", deal: "open", touch: "stale_touch", sort: "touch", pic: "u1", source: "s1", status: "st1", industry: "i1", view: "sheet",
  });
  assert.equal(hasCustomerFilter(q), true);
  assert.equal(mergeSearch("", codec, q), "?preset=followup&f=open,stale_touch&sort=touch&pic=u1&src=s1&st=st1&ind=i1&view=sheet");
});

test("customerListCodec: người / nguồn / trạng thái lạ, giá trị sai → mặc định, không báo lỗi", () => {
  const q = codec.parse(new URLSearchParams("preset=zz&f=xx&sort=zz&pic=u9&src=Nguyễn&st=st9&ind=i9&view=map"));
  assert.deepEqual(q, { preset: "all", deal: "", touch: "", sort: "new", pic: ALL, source: ALL, status: ALL, industry: ALL, view: "list" });
  assert.equal(hasCustomerFilter(q), false);
});

test("customerListCodec: 'Chưa gán / Chưa có' ghi là none trên URL", () => {
  const q = codec.parse(new URLSearchParams("src=none&st=none&ind=none"));
  assert.equal(q.source, NONE);
  assert.equal(q.status, NONE);
  assert.equal(q.industry, NONE);
  assert.equal(mergeSearch("?x=1", codec, q), "?x=1&src=none&st=none&ind=none");
});

test("customerListCodec: người xem không thấy deal → bỏ lọc Deal mở", () => {
  const noSales = customerListCodec({ showSales: false, picIds: new Set(), sourceIds: new Set() });
  const q = noSales.parse(new URLSearchParams("f=open,stale_touch"));
  assert.equal(q.deal, "");
  assert.equal(q.touch, "stale_touch");
});

test("clearCustomerFilters: bỏ ô lọc, giữ view sẵn + sắp xếp + kiểu xem", () => {
  const q = clearCustomerFilters(codec.parse(new URLSearchParams("preset=active&f=no_open,touch_7&sort=touch&pic=u1&st=st1&view=sheet")));
  assert.equal(hasCustomerFilter(q), false);
  assert.equal(q.preset, "active");
  assert.equal(q.sort, "touch");
  assert.equal(q.view, "sheet");
});

test("canonicalSearch: URL mặc định rỗng, không mang chữ tự do", () => {
  assert.equal(canonicalSearch(codec, "?q=0912345678&pic=u1"), "pic=u1");
  assert.equal(canonicalSearch(codec, ""), "");
});

test("customerListFilterLabel: nhãn ngắn cho breadcrumb", () => {
  assert.equal(customerListFilterLabel(new URLSearchParams("f=open")), "Có deal mở");
  assert.equal(customerListFilterLabel(new URLSearchParams("pic=u1")), "Đã lọc");
  assert.equal(customerListFilterLabel(new URLSearchParams("f=open&src=s1")), "Có deal mở +");
  assert.equal(customerListFilterLabel(new URLSearchParams("preset=active")), "Đang hợp tác");
  assert.equal(customerListFilterLabel(new URLSearchParams("preset=followup")), "Cần liên hệ lại");
  assert.equal(customerListFilterLabel(new URLSearchParams("preset=nopic&st=st1")), "Thiếu PIC +");
  assert.equal(customerListFilterLabel(new URLSearchParams("f=touch_7")), "Tương tác ≤ 7 ngày");
  assert.equal(customerListFilterLabel(new URLSearchParams("sort=touch")), null);
});

test("customerFilterCount (OGS-113): đếm ô lọc đang bật cho nút Bộ lọc (n) — không tính view sẵn / sắp xếp", () => {
  const base = { deal: "" as const, touch: "" as const, pic: ALL, source: ALL, status: ALL, industry: ALL };
  assert.equal(customerFilterCount(base), 0);
  assert.equal(customerFilterCount({ ...base, pic: "u1", status: NONE }), 2);
  assert.equal(customerFilterCount({ ...base, deal: "open", touch: "touch_7", source: "s1", industry: "i1" }), 4);
});
