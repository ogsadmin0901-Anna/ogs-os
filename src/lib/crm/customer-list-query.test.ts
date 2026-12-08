// node:test — chạy: npx tsx --test src/lib/crm/customer-list-query.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL, NONE, customerListCodec, customerListFilterLabel, hasCustomerFilter } from "@/lib/crm/customer-list-query";
import { canonicalSearch, mergeSearch } from "@/lib/url-state-model";

const codec = customerListCodec({ showSales: true, picIds: new Set(["u1"]), sourceIds: new Set(["s1"]) });

test("customerListCodec: đọc đủ lọc nhanh, sắp xếp, PIC, nguồn lead, kiểu xem", () => {
  const q = codec.parse(new URLSearchParams("f=open,stale_touch&sort=touch&pic=u1&src=s1&view=sheet"));
  assert.deepEqual(q, { flags: ["open", "stale_touch"], sort: "touch", pic: "u1", source: "s1", view: "sheet" });
  assert.equal(hasCustomerFilter(q), true);
});

test("customerListCodec: người / nguồn lạ, giá trị sai → mặc định, không báo lỗi", () => {
  const q = codec.parse(new URLSearchParams("f=xx&sort=zz&pic=u9&src=Nguyễn&view=map"));
  assert.deepEqual(q, { flags: [], sort: "new", pic: ALL, source: ALL, view: "list" });
  assert.equal(hasCustomerFilter(q), false);
});

test("customerListCodec: nguồn 'Chưa gán' ghi là none trên URL", () => {
  const q = codec.parse(new URLSearchParams("src=none"));
  assert.equal(q.source, NONE);
  assert.equal(mergeSearch("?x=1", codec, q), "?x=1&src=none");
});

test("customerListCodec: người xem không thấy deal → bỏ lọc Có deal mở", () => {
  const noSales = customerListCodec({ showSales: false, picIds: new Set(), sourceIds: new Set() });
  assert.deepEqual(noSales.parse(new URLSearchParams("f=open,stale_touch")).flags, ["stale_touch"]);
});

test("canonicalSearch: URL mặc định rỗng, không mang chữ tự do", () => {
  assert.equal(canonicalSearch(codec, "?q=0912345678&pic=u1"), "pic=u1");
  assert.equal(canonicalSearch(codec, ""), "");
});

test("customerListFilterLabel: nhãn ngắn cho breadcrumb", () => {
  assert.equal(customerListFilterLabel(new URLSearchParams("f=open")), "Có deal mở");
  assert.equal(customerListFilterLabel(new URLSearchParams("pic=u1")), "Đã lọc");
  assert.equal(customerListFilterLabel(new URLSearchParams("f=open&src=s1")), "Có deal mở +");
  assert.equal(customerListFilterLabel(new URLSearchParams("sort=touch")), null);
});
