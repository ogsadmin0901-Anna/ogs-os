import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { accountMenuItems } from "../lib/app-shell/v63-frame-model";

// OGS-373 — mở lại nút VI | EN cho mọi người dùng (thay luật khoá tiếng Việt của OGS-288): kiểm nối dây (đọc mã nguồn), vì request config
// của next-intl, server action và layout không chạy được trong test. Luật thuần (pickLocale, localeCookieToSync) test ở locale.test.ts.

const root = join(__dirname, "..", "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

test("AC2/AC4: ngôn ngữ của request lấy theo hồ sơ → cookie → VI (không còn khoá VI cố định)", () => {
  const src = read("src/i18n/request.ts");
  const getAppLocale = src.slice(src.indexOf("export const getAppLocale"), src.indexOf("export async function getUserLocale"));
  assert.match(getAppLocale, /pickLocale\(await profileLocale\(\), await cookieLocale\(\)\)/);
  assert.doesNotMatch(src, /uiLocale|UI_LOCALE_LOCKED/);
  assert.doesNotMatch(read("src/i18n/locale.ts"), /UI_LOCALE_LOCKED|export function uiLocale/);
  // Chỗ gọi truyền ngôn ngữ rõ ràng (getTranslations({ locale })) thì dùng ngôn ngữ đó.
  assert.match(src, /isAppLocale\(explicit\) \? explicit : await getAppLocale\(\)/);
});

test("AC4: cookie khác hồ sơ → layout gốc ghi lại cookie theo hồ sơ; không có chỗ nào chép cookie vào hồ sơ", () => {
  const request = read("src/i18n/request.ts");
  assert.match(request, /localeCookieToSync\(await profileLocale\(\), await cookieLocale\(\)\)/);
  const layout = read("src/app/layout.tsx");
  assert.match(layout, /getLocaleCookieToSync\(\)/);
  assert.match(layout, /<LocaleCookieSync locale=\{cookieToSync\} \/>/);
  const sync = read("src/components/i18n/locale-cookie-sync.tsx");
  assert.match(sync, /document\.cookie = `\$\{LOCALE_COOKIE\}=\$\{locale\}; path=\/;/);
  assert.doesNotMatch(sync, /setMyLocale|@\/actions/);
  // Hồ sơ chỉ đổi khi người dùng bấm VI | EN: User.locale chỉ được ghi trong setMyLocale.
  const profile = read("src/actions/profile.ts");
  assert.equal([...profile.matchAll(/data: \{ locale \}/g)].length, 1);
  const setMyLocale = profile.slice(profile.indexOf("export async function setMyLocale"), profile.indexOf("export async function setMyUiTheme"));
  assert.match(setMyLocale, /requireAuth\(\)/);
  assert.match(setMyLocale, /isAppLocale\(locale\)/);
  assert.match(setMyLocale, /db\.user\.update\(\{ where: \{ id: session\.user\.id \}, data: \{ locale \} \}\)/);
  assert.match(setMyLocale, /\.set\(LOCALE_COOKIE, locale,/);
  assert.doesNotMatch(setMyLocale, /\.get\(LOCALE_COOKIE\)/);
});

test("AC1: mọi người dùng thấy nút VI | EN ở menu tài khoản (cạnh Giao diện) và thẻ Ngôn ngữ ở Hồ sơ", () => {
  assert.ok(existsSync(join(root, "src/components/i18n/language-switch.tsx")));
  assert.ok(existsSync(join(root, "src/components/profile/language-card.tsx")));
  assert.match(read("src/components/i18n/language-switch.tsx"), /await setMyLocale\(next\)/);
  assert.match(read("src/app/(dashboard)/profile/page.tsx"), /<LanguageCard \/>/);
  const menu = read("src/components/account/account-menu.tsx");
  assert.match(menu, /case "language":/);
  assert.match(menu, /<LanguageSwitch \/>/);
  for (const role of ["ceo", "mgr", "staff", "fin", "ppl", "finppl", null] as const) {
    const items = accountMenuItems(role) as string[];
    assert.equal(items.indexOf("language"), items.indexOf("appearance") + 1, String(role));
  }
});

test("AC3: API app (GET /me, cảnh báo CEO) dùng cùng ngôn ngữ đã lưu trong hồ sơ", () => {
  assert.match(read("src/app/api/v1/ceo-alerts/route.ts"), /getUserLocale\(session\.user\.id\)/);
  const getUserLocale = read("src/i18n/request.ts").slice(read("src/i18n/request.ts").indexOf("export async function getUserLocale"));
  assert.match(getUserLocale, /pickLocale\(user\?\.locale, await cookieLocale\(\)\)/);
  const me = read("src/lib/app-shell/me-server.ts");
  assert.match(me, /const locale = normalizeLocale\(user\.locale\)/);
  assert.match(me, /getTranslations\(\{ locale, namespace/);
  assert.match(me, /lang: locale,/);
});
