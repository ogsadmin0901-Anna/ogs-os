// node:test — chạy: npx tsx --test src/lib/chat/external-channel-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EXTERNAL_LABEL_MAX,
  detectPlatform,
  normalizeExternalUrl,
  toExternalPlatform,
  validateExternalLink,
} from "@/lib/chat/external-channel-model";

test("normalizeExternalUrl: chỉ http / https có tên miền", () => {
  assert.equal(normalizeExternalUrl("https://zalo.me/g/abc"), "https://zalo.me/g/abc");
  assert.equal(normalizeExternalUrl("  http://example.com  "), "http://example.com/");
  for (const bad of ["abc", "", "zalo.me/g/abc", "javascript:alert(1)", "ftp://a.com", "https://abc", "https://a b.com", "data:text/html,x", "https://.com"]) {
    assert.equal(normalizeExternalUrl(bad), null, bad);
  }
});

test("detectPlatform theo tên miền", () => {
  assert.equal(detectPlatform("https://zalo.me/g/abc"), "zalo");
  assert.equal(detectPlatform("https://chat.zalo.me/x"), "zalo");
  assert.equal(detectPlatform("https://ogs.slack.com/archives/C1"), "slack");
  assert.equal(detectPlatform("https://t.me/joinchat/x"), "telegram");
  assert.equal(detectPlatform("https://example.com"), "other");
  assert.equal(detectPlatform("abc"), "other");
  // "notzalo.me" không phải Zalo.
  assert.equal(detectPlatform("https://notzalo.me"), "other");
});

test("toExternalPlatform: giá trị lạ → other", () => {
  assert.equal(toExternalPlatform("slack"), "slack");
  assert.equal(toExternalPlatform("discord"), "other");
  assert.equal(toExternalPlatform(null), "other");
});

test("validateExternalLink: lỗi theo mã, chuẩn hoá giá trị", () => {
  assert.deepEqual(validateExternalLink({ label: " Nhóm Zalo ", url: "https://zalo.me/g/1", platform: "zalo" }), {
    ok: true,
    value: { label: "Nhóm Zalo", url: "https://zalo.me/g/1", platform: "zalo" },
  });
  assert.deepEqual(validateExternalLink({ label: "Zalo", url: "abc" }), { ok: false, error: "urlInvalid" });
  assert.deepEqual(validateExternalLink({ label: "", url: "https://a.com" }), { ok: false, error: "labelRequired" });
  assert.deepEqual(validateExternalLink({ label: "x".repeat(EXTERNAL_LABEL_MAX + 1), url: "https://a.com" }), { ok: false, error: "labelTooLong" });
  assert.deepEqual(validateExternalLink({ label: "x", url: "  " }), { ok: false, error: "urlRequired" });
  assert.deepEqual(validateExternalLink({ label: "x", url: `https://a.com/${"a".repeat(2100)}` }), { ok: false, error: "urlTooLong" });
  const other = validateExternalLink({ label: "x", url: "https://a.com", platform: "lạ" });
  assert.ok(other.ok && other.value.platform === "other");
});
