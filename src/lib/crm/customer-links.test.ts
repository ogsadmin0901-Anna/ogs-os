import { test } from "node:test";
import assert from "node:assert/strict";
import { CUSTOMER_LINK_MAX, LINK_INVALID, LINK_TOO_LONG, isCustomerLinkField, normalizeCustomerLink, openableLink } from "./customer-links";

test("normalizeCustomerLink: thiếu giao thức thì thêm https:// (AC1)", () => {
  assert.deepEqual(normalizeCustomerLink("facebook.com/abc"), { ok: true, value: "https://facebook.com/abc" });
  assert.deepEqual(normalizeCustomerLink("  maps.app.goo.gl/xYz12  "), { ok: true, value: "https://maps.app.goo.gl/xYz12" });
  assert.deepEqual(normalizeCustomerLink("//m.facebook.com/abc"), { ok: true, value: "https://m.facebook.com/abc" });
});

test("normalizeCustomerLink: giữ http / https người dán, chỉ viết thường giao thức", () => {
  assert.deepEqual(normalizeCustomerLink("http://abc.vn/Trang?a=1"), { ok: true, value: "http://abc.vn/Trang?a=1" });
  assert.deepEqual(normalizeCustomerLink("HTTPS://Facebook.com/ABC"), { ok: true, value: "https://Facebook.com/ABC" });
  assert.deepEqual(normalizeCustomerLink("google.com/maps/place/Arena/@10.77,106.69,17z"), {
    ok: true,
    value: "https://google.com/maps/place/Arena/@10.77,106.69,17z",
  });
});

test("normalizeCustomerLink: không bắt buộc tên miền Facebook / Google, nhận cổng", () => {
  assert.deepEqual(normalizeCustomerLink("bit.ly/abc"), { ok: true, value: "https://bit.ly/abc" });
  assert.deepEqual(normalizeCustomerLink("abc.com:8080/x"), { ok: true, value: "https://abc.com:8080/x" });
});

test("normalizeCustomerLink: trống = xoá link", () => {
  assert.deepEqual(normalizeCustomerLink(""), { ok: true, value: null });
  assert.deepEqual(normalizeCustomerLink("   "), { ok: true, value: null });
  assert.deepEqual(normalizeCustomerLink(null), { ok: true, value: null });
  assert.deepEqual(normalizeCustomerLink(undefined), { ok: true, value: null });
});

test("normalizeCustomerLink: link sai → Link không hợp lệ (AC4)", () => {
  for (const bad of ["facebook .com/abc", "abc", "https://", "javascript:alert(1)", "mailto:a@b.vn", "ftp://abc.vn/x", "tel:0901234567", "http://.abc", "abc.", "a\tb.com"]) {
    assert.deepEqual(normalizeCustomerLink(bad), { ok: false, error: LINK_INVALID }, bad);
  }
});

test("normalizeCustomerLink: tối đa 500 ký tự tính cả https:// tự thêm (AC4)", () => {
  const ok = `https://a.vn/${"x".repeat(CUSTOMER_LINK_MAX - "https://a.vn/".length)}`;
  assert.equal(ok.length, CUSTOMER_LINK_MAX);
  assert.deepEqual(normalizeCustomerLink(ok), { ok: true, value: ok });
  assert.deepEqual(normalizeCustomerLink(`${ok}x`), { ok: false, error: LINK_TOO_LONG });
  // Không có https:// thì cộng thêm 8 ký tự → quá giới hạn.
  assert.deepEqual(normalizeCustomerLink(ok.slice("https://".length) + "x".repeat(5)), { ok: false, error: LINK_TOO_LONG });
});

test("openableLink: chỉ mở link http / https", () => {
  assert.equal(openableLink("https://facebook.com/abc"), "https://facebook.com/abc");
  assert.equal(openableLink("javascript:alert(1)"), null);
  assert.equal(openableLink(""), null);
  assert.equal(openableLink(null), null);
});

test("isCustomerLinkField: chỉ 2 cột link", () => {
  assert.equal(isCustomerLinkField("facebookUrl"), true);
  assert.equal(isCustomerLinkField("googleMapsUrl"), true);
  assert.equal(isCustomerLinkField("address"), false);
});
