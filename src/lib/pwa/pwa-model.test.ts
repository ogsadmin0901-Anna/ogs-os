import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  INSTALL_HINT_SNOOZE_MS,
  IOS_SPLASH_DEVICES,
  PWA_PUBLIC_FILES,
  PWA_THEME_COLOR,
  buildPwaManifest,
  installHintKind,
  iosSplashImages,
  isIos,
  splashSize,
} from "./pwa-model";

test("buildPwaManifest: mở dạng app, nền + theme #1E3A2B, icon 192 / 512 / maskable", () => {
  const m = buildPwaManifest("Ogs OS");
  assert.equal(m.name, "Ogs OS");
  assert.equal(m.display, "standalone");
  assert.equal(m.background_color, "#1E3A2B");
  assert.equal(m.theme_color, PWA_THEME_COLOR);
  assert.deepEqual(m.icons.map((i) => `${i.sizes}:${i.purpose}`), ["192x192:any", "512x512:any", "512x512:maskable"]);
  assert.equal(buildPwaManifest("  ").name, "Ogs OS");
  assert.ok(buildPwaManifest("Tên công ty rất dài ABC").short_name.length <= 12);
});

test("iosSplashImages: mỗi máy 1 ảnh, kích thước = điểm × tỉ lệ, media đúng máy", () => {
  const imgs = iosSplashImages();
  assert.equal(imgs.length, IOS_SPLASH_DEVICES.length);
  assert.equal(imgs[0].url, "/pwa-splash?w=640&h=1136");
  assert.match(imgs[0].media, /device-width: 320px.*device-height: 568px.*pixel-ratio: 2/);
});

test("splashSize: chỉ nhận đúng cỡ trong danh sách iPhone, cỡ khác / số lạ → null", () => {
  assert.deepEqual(splashSize("1179", "2556"), { w: 1179, h: 2556 });
  for (const img of iosSplashImages()) {
    const u = new URL(img.url, "https://x.test");
    assert.ok(splashSize(u.searchParams.get("w"), u.searchParams.get("h")), img.url);
  }
  assert.equal(splashSize("1180", "2556"), null);
  assert.equal(splashSize("2556", "1179"), null);
  assert.equal(splashSize("99999", "abc"), null);
  assert.equal(splashSize(null, "2556"), null);
  assert.equal(splashSize("1179.0", "2556"), null);
});

test("isIos: iPhone / iPad (kể cả iPadOS báo là Mac) → true; Android, Mac thường → false", () => {
  assert.equal(isIos("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)"), true);
  assert.equal(isIos("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5), true);
  assert.equal(isIos("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0), false);
  assert.equal(isIos("Mozilla/5.0 (Linux; Android 14; Pixel 8)"), false);
});

test("installHintKind: đã mở như app → không; Android có sự kiện cài → nút Cài; iPhone → hướng dẫn; vừa bấm Để sau → không", () => {
  const now = 1_000_000_000_000;
  const base = { standalone: false, ios: false, hasPrompt: false, dismissedAt: null, now };
  assert.equal(installHintKind({ ...base, standalone: true, hasPrompt: true }), "none");
  assert.equal(installHintKind({ ...base, hasPrompt: true }), "prompt");
  assert.equal(installHintKind({ ...base, ios: true }), "ios");
  assert.equal(installHintKind(base), "none");
  assert.equal(installHintKind({ ...base, ios: true, dismissedAt: now - 1000 }), "none");
  assert.equal(installHintKind({ ...base, ios: true, dismissedAt: now - INSTALL_HINT_SNOOZE_MS - 1 }), "ios");
});

test("middleware cho qua mọi file PWA (trình duyệt tải manifest / service worker không kèm phiên đăng nhập)", () => {
  const src = readFileSync(new URL("../../middleware.ts", import.meta.url), "utf8");
  for (const f of PWA_PUBLIC_FILES) assert.ok(src.includes(`|${f}`), `middleware matcher thiếu ${f}`);
});

test("service worker không lưu trang / API (chỉ khung app công khai)", () => {
  const sw = readFileSync(new URL("../../../public/sw.js", import.meta.url), "utf8");
  assert.match(sw, /req\.mode === "navigate"/);
  assert.doesNotMatch(sw, /cache\.put\(req[^)]*\)[^;]*navigate/);
  // Chỉ lưu khi là file tĩnh của khung app.
  assert.match(sw, /if \(isShellAsset\(url\)\)/);
  assert.match(sw, /startsWith\("\/_next\/static\/"\)/);
  assert.doesNotMatch(sw, /\/api\//);
});
