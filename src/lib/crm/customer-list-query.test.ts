// node:test — chạy: npx tsx --test src/lib/crm/customer-list-query.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NONE,
  clearCustomerFilters,
  customerFilterCount,
  customerListCodec,
  customerListFilterLabel,
  hasCustomerFilter,
  selectCustomerPreset,
  syncFollowUpPreset,
  type CustomerListQuery,
} from "@/lib/crm/customer-list-query";
import { canonicalSearch, mergeSearch } from "@/lib/url-state-model";

const codec = customerListCodec({
  showSales: true,
  picIds: new Set(["u1", "u2"]),
  sourceIds: new Set(["s1", "s2"]),
  statusIds: new Set(["st1", "st-pit", "st-deal", "st-sign"]),
  industryIds: new Set(["i1", "i2"]),
  followUpStatusIds: ["st-pit", "st-deal"],
});

test("customerListCodec: đọc đủ view sẵn, Deal mở, Tương tác, sắp xếp, PIC, nguồn, trạng thái, ngành, kiểu xem", () => {
  const q = codec.parse(new URLSearchParams("preset=active&f=open,stale_touch&sort=touch&pic=u1&src=s1&st=st1&ind=i1&view=sheet"));
  assert.deepEqual(q, {
    preset: "active", deal: "open", touch: "stale_touch", sort: "touch", pic: ["u1"], source: ["s1"], status: ["st1"], industry: ["i1"], view: "sheet",
  });
  assert.equal(hasCustomerFilter(q), true);
  assert.equal(mergeSearch("", codec, q), "?preset=active&f=open,stale_touch&sort=touch&pic=u1&src=s1&st=st1&ind=i1&view=sheet");
});

test("customerListCodec: người / nguồn / trạng thái lạ, giá trị sai → mặc định, không báo lỗi", () => {
  const q = codec.parse(new URLSearchParams("preset=zz&f=xx&sort=zz&pic=u9,none&src=Nguyễn&st=st9&ind=i9,,&view=map"));
  assert.deepEqual(q, { preset: "all", deal: "", touch: "", sort: "new", pic: [], source: [], status: [], industry: [], view: "list" });
  assert.equal(hasCustomerFilter(q), false);
});

test("customerListCodec: 'Chưa gán / Chưa có' ghi là none trên URL", () => {
  const q = codec.parse(new URLSearchParams("src=none&st=none&ind=none"));
  assert.deepEqual(q.source, [NONE]);
  assert.deepEqual(q.status, [NONE]);
  assert.deepEqual(q.industry, [NONE]);
  assert.equal(mergeSearch("?x=1", codec, q), "?x=1&src=none&st=none&ind=none");
});

test("OGS-133 AC3: chọn nhiều giá trị ghi ?st=id1,id2 — đọc lại ra đúng; bỏ trùng / giá trị lạ; link cũ 1 giá trị vẫn đọc được", () => {
  const q = codec.parse(new URLSearchParams("pic=u1,u2&src=s2,none&st=st1,st-sign,st1,zz&ind=i1,i2"));
  assert.deepEqual(q.pic, ["u1", "u2"]);
  assert.deepEqual(q.source, ["s2", NONE]);
  assert.deepEqual(q.status, ["st1", "st-sign"]);
  assert.deepEqual(q.industry, ["i1", "i2"]);
  const url = mergeSearch("", codec, q);
  assert.equal(url, "?pic=u1,u2&src=s2,none&st=st1,st-sign&ind=i1,i2");
  assert.deepEqual(codec.parse(new URLSearchParams(url.slice(1))), q, "mở link ở tab mới → cùng bộ lọc");
  assert.deepEqual(codec.parse(new URLSearchParams("st=st1")).status, ["st1"], "link cũ ?st=<id>");
  assert.deepEqual(codec.parse(new URLSearchParams("pic=u2")).pic, ["u2"], "link cũ ?pic=<id>");
  assert.equal(canonicalSearch(codec, "?st=st1"), "st=st1");
});

test("OGS-133 AC4: tab Cần liên hệ lại = ô Trạng thái tick Pitching + Dealing contract; tab chỉ sáng khi đúng 2 giá trị đó", () => {
  const base = codec.parse(new URLSearchParams("pic=u1"));
  const follow = selectCustomerPreset(base, "followup", ["st-pit", "st-deal"]);
  assert.equal(follow.preset, "followup");
  assert.deepEqual(follow.status, ["st-pit", "st-deal"]);
  assert.deepEqual(follow.pic, ["u1"], "giữ các ô lọc khác");
  assert.equal(mergeSearch("", codec, follow), "?preset=followup&pic=u1&st=st-pit,st-deal");
  // Link cũ ?preset=followup (không có ?st) → tự tick 2 trạng thái.
  assert.deepEqual(codec.parse(new URLSearchParams("preset=followup")), { ...codec.parse(new URLSearchParams("")), preset: "followup", status: ["st-pit", "st-deal"] });
  // Bỏ tick 1 trạng thái → tab tắt (về Tất cả); tự tick đúng 2 trạng thái → tab sáng.
  const ids = ["st-pit", "st-deal"];
  assert.equal(syncFollowUpPreset({ ...follow, status: ["st-pit"] }, ids).preset, "all");
  assert.equal(syncFollowUpPreset({ ...follow, status: ["st-pit", "st-deal", "st-sign"] }, ids).preset, "all");
  assert.equal(syncFollowUpPreset({ ...base, status: ["st-deal", "st-pit"] }, ids).preset, "followup");
  assert.equal(codec.parse(new URLSearchParams("st=st-deal,st-pit")).preset, "followup");
  assert.equal(codec.parse(new URLSearchParams("preset=followup&st=st-pit")).preset, "all");
  assert.equal(syncFollowUpPreset({ ...base, preset: "active" as const, status: ids }, ids).preset, "active", "tab khác không bị đổi");
  // Rời tab → bỏ 2 trạng thái đó; tab khác giữ ô lọc.
  const all = selectCustomerPreset(follow, "all", ids);
  assert.equal(all.preset, "all");
  assert.deepEqual(all.status, []);
  const active: CustomerListQuery = selectCustomerPreset({ ...base, status: ["st1"] }, "active", ids);
  assert.deepEqual(active.status, ["st1"]);
  // Space không có trạng thái follow up → không tự đổi gì.
  assert.equal(syncFollowUpPreset({ ...follow, status: [] }, []).preset, "followup");
  // Xoá lọc ở tab Cần liên hệ lại → về Tất cả.
  assert.equal(clearCustomerFilters(follow).preset, "all");
});

test("customerListCodec: người xem không thấy deal → bỏ lọc Deal mở", () => {
  const noSales = customerListCodec({ showSales: false, picIds: new Set(), sourceIds: new Set() });
  const q = noSales.parse(new URLSearchParams("f=open,stale_touch"));
  assert.equal(q.deal, "");
  assert.equal(q.touch, "stale_touch");
});

test("clearCustomerFilters: bỏ ô lọc, giữ view sẵn + sắp xếp + kiểu xem", () => {
  const q = clearCustomerFilters(codec.parse(new URLSearchParams("preset=active&f=no_open,touch_7&sort=touch&pic=u1,u2&st=st1,none&view=sheet")));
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
  assert.equal(customerListFilterLabel(new URLSearchParams("preset=followup&st=a,b")), "Cần liên hệ lại", "?st của tab không tính lọc thêm");
  assert.equal(customerListFilterLabel(new URLSearchParams("st=a,b")), "Đã lọc");
  assert.equal(customerListFilterLabel(new URLSearchParams("f=open&pic=u1,u2")), "Có deal mở +");
  assert.equal(customerListFilterLabel(new URLSearchParams("preset=nopic&st=st1")), "Thiếu PIC +");
  assert.equal(customerListFilterLabel(new URLSearchParams("f=touch_7")), "Tương tác ≤ 7 ngày");
  assert.equal(customerListFilterLabel(new URLSearchParams("sort=touch")), null);
});

test("customerFilterCount (OGS-113): đếm ô lọc đang bật cho nút Bộ lọc (n) — không tính view sẵn / sắp xếp", () => {
  const base = { deal: "" as const, touch: "" as const, pic: [], source: [], status: [], industry: [] };
  assert.equal(customerFilterCount(base), 0);
  assert.equal(hasCustomerFilter(base), false);
  assert.equal(customerFilterCount({ ...base, pic: ["u1"], status: [NONE] }), 2);
  assert.equal(customerFilterCount({ ...base, deal: "open", touch: "touch_7", source: ["s1"], industry: ["i1"] }), 4);
  // OGS-133: 1 ô chọn nhiều giá trị vẫn tính 1.
  assert.equal(customerFilterCount({ ...base, status: ["st1", "st-pit", "st-sign"], pic: ["u1", "u2"] }), 2);
});
