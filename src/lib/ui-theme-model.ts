// Theme giao diện theo từng tài khoản (OGS-184) — THUẦN (server, client, test: ui-theme-model.test.ts).
// 3 theme: Sáng (mặc định — theme tối giản OGS-183), Tối, Thanh trên xanh. Lưu ở User.uiTheme; layout gốc gắn
// <html data-ui-theme="…"> ngay khi trả trang (không nháy). Bộ màu của từng theme: khối "Theme theo tài khoản" trong src/app/globals.css.
// Không dùng data-theme: thuộc tính đó đã là màu chủ đạo của công ty (OGS-9 — src/lib/branding.ts).

export const UI_THEMES = ["light", "dark", "green-top"] as const;
export type UiTheme = (typeof UI_THEMES)[number];

export const DEFAULT_UI_THEME: UiTheme = "light";

/** Thuộc tính trên <html> mang theme của người đang đăng nhập. */
export const UI_THEME_ATTR = "data-ui-theme";

export function isUiTheme(value: unknown): value is UiTheme {
  return typeof value === "string" && (UI_THEMES as readonly string[]).includes(value);
}

/** Giá trị lạ / rỗng / chưa chọn → Sáng. */
export function normalizeUiTheme(value: unknown): UiTheme {
  return isUiTheme(value) ? value : DEFAULT_UI_THEME;
}

/** Trang luôn dùng Sáng (chưa biết / không theo người dùng): đăng nhập + trang Cho phép kết nối ứng dụng (nhóm (auth)). */
const LIGHT_ONLY_PREFIXES = ["/login", "/oauth"];

/**
 * Theme gắn vào <html> cho request hiện tại. `path` = đường dẫn middleware ghi (chỉ có khi đã đăng nhập — src/middleware.ts);
 * không có đường dẫn hoặc là trang đăng nhập → Sáng.
 */
export function uiThemeForRequest(path: string | null | undefined, stored: unknown): UiTheme {
  if (!path) return DEFAULT_UI_THEME;
  if (LIGHT_ONLY_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))) return DEFAULT_UI_THEME;
  return normalizeUiTheme(stored);
}

// ── Độ tương phản chữ (WCAG 2.x) — dùng ở test kiểm bộ màu của 3 theme (AC2: chữ ≥ 4.5:1). ──

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Độ sáng tương đối của "#rgb" / "#rrggbb". */
export function relativeLuminance(hex: string): number {
  let h = hex.trim().replace(/^#/, "");
  if (h.length === 3) h = h.split("").map((ch) => ch + ch).join("");
  if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error(`Mã màu không hợp lệ: ${hex}`);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Tỉ lệ tương phản giữa 2 màu (1 → 21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Trộn màu `a` với `b` theo tỉ lệ `weight` của a (0–1) trong không gian sRGB — như color-mix(in srgb, a w%, b). */
export function mixHex(a: string, b: string, weight: number): string {
  const parse = (hex: string) => {
    let h = hex.replace(/^#/, "");
    if (h.length === 3) h = h.split("").map((ch) => ch + ch).join("");
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  };
  const [x, y] = [parse(a), parse(b)];
  return `#${x.map((v, i) => Math.round(v * weight + y[i] * (1 - weight)).toString(16).padStart(2, "0")).join("")}`;
}
