// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/branding-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  APP_NAME_TOO_LONG,
  DEFAULT_APP_NAME,
  LOGO_MAX_BYTES,
  LOGO_TOO_LARGE,
  LOGO_UNSAFE_SVG,
  LOGO_WRONG_TYPE,
  THEME_COLORS,
  isThemeColor,
  logoFileError,
  logoUploadErrorMessage,
  normalizeAppNameInput,
  ownedLogoKey,
  resolveAppName,
  resolveBranding,
  safeLogoUrl,
  svgLogoError,
} from "./branding-model";

const R2 = "https://files.example.com";

test("tên: cài đặt → cấu hình máy chủ → OGS OS", () => {
  assert.equal(DEFAULT_APP_NAME, "OGS OS");
  assert.equal(resolveAppName("Công ty A", "Env Name"), "Công ty A");
  assert.equal(resolveAppName(null, "Env Name"), "Env Name");
  assert.equal(resolveAppName("   ", "Env Name"), "Env Name");
  assert.equal(resolveAppName(null, ""), "OGS OS");
  assert.equal(resolveAppName(undefined, undefined), "OGS OS");
});

test("chưa có cài đặt / dữ liệu hỏng → mặc định (xanh lá, logo gốc)", () => {
  assert.deepEqual(resolveBranding(null, undefined), { appName: "OGS OS", logoUrl: null, themeColor: "green" });
  assert.deepEqual(resolveBranding({ appName: null, logoUrl: "javascript:alert(1)", themeColor: "pink" }, "X"), {
    appName: "X",
    logoUrl: null,
    themeColor: "green",
  });
  assert.deepEqual(resolveBranding({ appName: "Tên", logoUrl: `${R2}/app-logo/1.png`, themeColor: "orange" }, "X"), {
    appName: "Tên",
    logoUrl: `${R2}/app-logo/1.png`,
    themeColor: "orange",
  });
});

test("5 màu, mặc định xanh lá đứng đầu", () => {
  assert.deepEqual(THEME_COLORS.map((c) => c.key), ["green", "blue", "orange", "purple", "red"]);
  for (const c of THEME_COLORS) assert.equal(isThemeColor(c.key), true);
  for (const bad of ["", "Green", "pink", null, 1, undefined]) assert.equal(isThemeColor(bad), false);
});

test("safeLogoUrl chỉ nhận http(s) hoặc đường dẫn trong app", () => {
  assert.equal(safeLogoUrl("/brand/x.png"), "/brand/x.png");
  assert.equal(safeLogoUrl(`${R2}/app-logo/1.svg`), `${R2}/app-logo/1.svg`);
  for (const bad of ["", "  ", null, "//evil.com/a.png", "/\\evil.com", "javascript:alert(1)", "data:image/png;base64,AA", 'https://a.com/"x']) {
    assert.equal(safeLogoUrl(bad), null, String(bad));
  }
});

test("tên nhập: gọn khoảng trắng, trống = mặc định, tối đa 40 ký tự", () => {
  assert.deepEqual(normalizeAppNameInput("  OGS   OS  "), { ok: true, value: "OGS OS" });
  assert.deepEqual(normalizeAppNameInput(""), { ok: true, value: null });
  assert.deepEqual(normalizeAppNameInput(null), { ok: true, value: null });
  assert.deepEqual(normalizeAppNameInput("a".repeat(40)), { ok: true, value: "a".repeat(40) });
  assert.deepEqual(normalizeAppNameInput("Đ".repeat(40)), { ok: true, value: "Đ".repeat(40) });
  assert.deepEqual(normalizeAppNameInput("a".repeat(41)), { ok: false, error: APP_NAME_TOO_LONG });
  assert.equal(normalizeAppNameInput(12).ok, false);
});

test("file logo: chỉ PNG/SVG, tối đa 1 MB", () => {
  assert.equal(logoFileError({ name: "logo.png", size: 1000 }), null);
  assert.equal(logoFileError({ name: "LOGO.SVG", size: LOGO_MAX_BYTES }), null);
  assert.equal(logoFileError({ name: "logo.jpg", size: 1000 }), LOGO_WRONG_TYPE);
  assert.equal(logoFileError({ name: "logo.jpeg", size: 1000 }), LOGO_WRONG_TYPE);
  assert.equal(logoFileError({ name: "logo", size: 1000 }), LOGO_WRONG_TYPE);
  assert.equal(logoFileError({ name: "logo.png", size: LOGO_MAX_BYTES + 1 }), LOGO_TOO_LARGE);
  assert.equal(logoFileError({ name: "big.jpg", size: LOGO_MAX_BYTES * 3 }), LOGO_WRONG_TYPE);
});

test("SVG logo: phải là SVG, không có mã chạy", () => {
  assert.equal(svgLogoError('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>'), null);
  assert.equal(svgLogoError("<html>not svg</html>"), LOGO_WRONG_TYPE);
  assert.equal(svgLogoError("<svg><script>alert(1)</script></svg>"), LOGO_UNSAFE_SVG);
  assert.equal(svgLogoError('<svg onload="alert(1)"></svg>'), LOGO_UNSAFE_SVG);
  assert.equal(svgLogoError('<svg><a href="javascript:alert(1)"/></svg>'), LOGO_UNSAFE_SVG);
  assert.equal(svgLogoError("<svg><foreignObject></foreignObject></svg>"), LOGO_UNSAFE_SVG);
});

test("lỗi tải logo từ server → câu dễ hiểu", () => {
  assert.equal(logoUploadErrorMessage(413, "File quá lớn (tối đa 1MB)"), LOGO_TOO_LARGE);
  assert.equal(logoUploadErrorMessage(415, "Không hỗ trợ loại file này (.jpg)"), LOGO_WRONG_TYPE);
  assert.equal(logoUploadErrorMessage(403, "Chỉ admin"), "Chỉ admin");
  assert.equal(logoUploadErrorMessage(500, ""), "Không tải được logo lên, vui lòng thử lại");
});

test("ownedLogoKey chỉ nhận logo do route tải lên tạo", () => {
  assert.equal(ownedLogoKey(`${R2}/app-logo/1733300000000.png`, R2), "app-logo/1733300000000.png");
  assert.equal(ownedLogoKey(`${R2}/app-logo/1.svg`, R2), "app-logo/1.svg");
  for (const bad of [
    `${R2}/avatars/u1-1.webp`,
    `${R2}/app-logo/1.jpg`,
    `${R2}/app-logo/../avatars/1.png`,
    `https://other.com/app-logo/1.png`,
    null,
    "",
  ]) {
    assert.equal(ownedLogoKey(bad, R2), null, String(bad));
  }
  assert.equal(ownedLogoKey(`${R2}/app-logo/1.png`, ""), null);
});
