import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { accountMenuItems } from "../lib/app-shell/v63-frame-model";

// OGS-288 — khoá giao diện tiếng Việt: kiểm nối dây (đọc mã nguồn), vì request config của next-intl không chạy được trong test.

const root = join(__dirname, "..", "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

test("AC1: ngôn ngữ giao diện của request luôn VI — không đọc hồ sơ / cookie", () => {
  const src = read("src/i18n/request.ts");
  const getAppLocale = src.slice(src.indexOf("export const getAppLocale"), src.indexOf("export const getStoredLocale"));
  assert.match(getAppLocale, /uiLocale\(\)/);
  assert.doesNotMatch(getAppLocale, /cookies|profileLocale|pickLocale/);
  // Chỉ dùng ngôn ngữ khác khi chỗ gọi truyền rõ (API app di động: GET /me, cảnh báo CEO).
  assert.match(src, /isAppLocale\(explicit\) \? explicit : await getAppLocale\(\)/);
});

test("AC2: không còn nút VI | EN ở menu tài khoản và thẻ Ngôn ngữ ở Hồ sơ", () => {
  assert.equal(existsSync(join(root, "src/components/i18n/language-switch.tsx")), false);
  assert.equal(existsSync(join(root, "src/components/profile/language-card.tsx")), false);
  assert.doesNotMatch(read("src/app/(dashboard)/profile/page.tsx"), /LanguageCard/);
  assert.doesNotMatch(read("src/components/account/account-menu.tsx"), /LanguageSwitch|case "language"/);
  for (const role of ["ceo", "mgr", "staff", "fin", "ppl", null] as const) {
    assert.ok(!(accountMenuItems(role) as string[]).includes("language"), String(role));
  }
  assert.doesNotMatch(read("src/actions/profile.ts"), /setMyLocale/);
});

test("API app di động giữ ngôn ngữ đã lưu (OGS-288 Q3-B: để nguyên)", () => {
  assert.match(read("src/app/api/v1/ceo-alerts/route.ts"), /getStoredLocale\(\)/);
  assert.match(read("src/lib/app-shell/me-server.ts"), /getTranslations\(\{ locale: user\.locale/);
});
