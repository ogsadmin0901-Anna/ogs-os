import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  contrastRatio,
  DEFAULT_UI_THEME,
  isUiTheme,
  mixHex,
  normalizeUiTheme,
  UI_THEMES,
  uiThemeForRequest,
} from "./ui-theme-model";

// OGS-184: theme theo tài khoản — luật chọn theme + kiểm bộ màu của 3 theme trong globals.css (AC2: chữ ≥ 4.5:1, kiểm với màu
// chủ đạo mặc định #377301).

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
const CSS = read("src/app/globals.css");
const BRAND = "#377301"; // --brand-600 mặc định (xanh OGS)
const WHITE = "#FFFFFF";
const AA = 4.5;

/** Các biến `--x: value;` của khối CSS bắt đầu đúng bằng `selector {` (khối đầu tiên chứa `marker`). */
function block(selector: string, marker: string): Map<string, string> {
  let from = 0;
  for (;;) {
    const at = CSS.indexOf(`${selector} {`, from);
    assert.ok(at >= 0, `thiếu khối ${selector} có ${marker}`);
    const body = CSS.slice(at, CSS.indexOf("\n}", at));
    if (body.includes(marker)) {
      const vars = new Map<string, string>();
      for (const m of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) vars.set(m[1], m[2].trim());
      return vars;
    }
    from = at + 1;
  }
}

const LIGHT = block(":root", "--os-page: #F7F7F5");
const DARK = block('[data-ui-theme="dark"]', "--os-surface");
const GREEN = block('[data-ui-theme="green-top"]', "--os-topbar-bg");

function hex(vars: Map<string, string>, name: string): string {
  const v = vars.get(name);
  assert.ok(v && /^#[0-9a-f]{6}$/i.test(v), `${name} phải là mã #rrggbb (đang là ${v})`);
  return v;
}

function assertAA(fg: string, bg: string, label: string, min = AA) {
  const r = contrastRatio(fg, bg);
  assert.ok(r >= min, `${label}: ${fg} trên ${bg} = ${r.toFixed(2)}:1 < ${min}:1`);
}

// ── Màu Tailwind oklch → #rrggbb (để kiểm chữ màu ở theme Tối) ──
const TW = readFileSync(join(process.cwd(), "node_modules/tailwindcss/theme.css"), "utf8");
function twColor(name: string): string {
  const m = TW.match(new RegExp(`--color-${name}:\\s*oklch\\(([\\d.]+)%\\s+([\\d.]+)\\s+([\\d.]+)\\)`));
  assert.ok(m, `không thấy màu Tailwind ${name}`);
  const [L, C, H] = [Number(m[1]) / 100, Number(m[2]), (Number(m[3]) * Math.PI) / 180];
  const [a, b] = [C * Math.cos(H), C * Math.sin(H)];
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s,
  ];
  const enc = (v: number) => {
    const c = Math.min(1, Math.max(0, v));
    return Math.round((c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055) * 255);
  };
  return `#${lin.map((v) => enc(v).toString(16).padStart(2, "0")).join("")}`;
}

test("3 theme, mặc định Sáng; giá trị lạ / rỗng → Sáng", () => {
  assert.deepEqual([...UI_THEMES], ["light", "dark", "green-top"]);
  assert.equal(DEFAULT_UI_THEME, "light");
  for (const t of UI_THEMES) {
    assert.ok(isUiTheme(t));
    assert.equal(normalizeUiTheme(t), t);
  }
  for (const bad of ["", " dark", "DARK", "blue", null, undefined, 1, {}]) {
    assert.equal(isUiTheme(bad), false);
    assert.equal(normalizeUiTheme(bad), "light");
  }
});

test("theme gắn vào trang: chưa đăng nhập / màn đăng nhập luôn Sáng, trang trong app theo tài khoản", () => {
  assert.equal(uiThemeForRequest(null, "dark"), "light");
  assert.equal(uiThemeForRequest("", "dark"), "light");
  assert.equal(uiThemeForRequest("/login", "dark"), "light");
  assert.equal(uiThemeForRequest("/login/x", "green-top"), "light");
  assert.equal(uiThemeForRequest("/oauth/authorize", "dark"), "light");
  assert.equal(uiThemeForRequest("/", "dark"), "dark");
  assert.equal(uiThemeForRequest("/profile", "green-top"), "green-top");
  assert.equal(uiThemeForRequest("/loginx", "dark"), "dark");
  assert.equal(uiThemeForRequest("/profile", "lạ"), "light");
  assert.equal(uiThemeForRequest("/profile", null), "light");
});

test("contrastRatio: trắng / đen = 21, cùng màu = 1", () => {
  assert.equal(Math.round(contrastRatio("#fff", "#000")), 21);
  assert.equal(contrastRatio("#377301", "#377301"), 1);
  assert.equal(mixHex("#000000", "#ffffff", 0.5), "#808080");
});

test("Sáng: chữ chính / chữ phụ trên nền thẻ và nền trang ≥ 4.5:1", () => {
  for (const bg of ["--os-surface", "--os-page"]) {
    assertAA(hex(LIGHT, "--os-ink"), hex(LIGHT, bg), `chữ chính / ${bg}`);
    assertAA(hex(LIGHT, "--os-muted"), hex(LIGHT, bg), `chữ phụ / ${bg}`);
  }
  assertAA(WHITE, BRAND, "chữ trắng trên nút màu nhấn");
});

test("Tối: chữ xám (400…950) trên nền trang / thẻ / ô nhập / nền rê chuột ≥ 4.5:1", () => {
  const bgs = ["--os-page", "--os-surface", "--os-gray-50"].map((n) => hex(DARK, n));
  for (const fg of ["--os-ink", "--os-muted", "--os-ink-soft", "--os-gray-400", "--os-gray-500", "--os-gray-600", "--os-gray-700", "--os-gray-800", "--os-gray-900", "--os-gray-950"]) {
    for (const bg of bgs) assertAA(hex(DARK, fg), bg, `Tối ${fg}`);
  }
  // Chữ phụ trên nền xám 100 (đầu bảng, chip).
  assertAA(hex(DARK, "--os-muted"), hex(DARK, "--os-gray-100"), "Tối chữ phụ / gray-100");
  // Chữ đỏ (lỗi, quá hạn) + chữ cam.
  for (const bg of bgs) {
    assertAA(hex(DARK, "--os-danger"), bg, "Tối chữ đỏ");
    assertAA(hex(DARK, "--os-warning"), bg, "Tối chữ cam");
  }
  // Nền đặc chữ trắng: số chưa đọc (đỏ), nút / tooltip nền xám đậm.
  assertAA(WHITE, hex(DARK, "--os-danger-fill"), "Tối chữ trắng trên nền đỏ");
  for (const n of [500, 600, 700, 800, 900, 950]) assertAA(WHITE, hex(DARK, `--os-bg-gray-${n}`), `Tối chữ trắng trên bg-slate-${n}`);
  // Thang xám đảo chiều đúng hướng: 50 tối hơn 900.
  assert.ok(contrastRatio(hex(DARK, "--os-gray-50"), "#000000") < contrastRatio(hex(DARK, "--os-gray-900"), "#000000"));
});

test("Tối: màu nhấn theo màu chủ đạo (#377301) — chữ nhấn đọc rõ trên nền tối và nền nhấn nhạt", () => {
  const surface = hex(DARK, "--os-surface");
  const page = hex(DARK, "--os-page");
  const accent = block('[data-ui-theme="dark"],\n[data-ui-theme="dark"] [data-theme]', "--os-accent-soft");
  const resolve = (name: string): string => {
    const v = accent.get(name);
    const m = v?.match(/^color-mix\(in srgb, var\(--brand-600\) (\d+)%, (#[0-9A-Fa-f]{6})\)$/);
    assert.ok(m, `${name} phải pha từ --brand-600 (đang là ${v})`);
    return mixHex(BRAND, m[2], Number(m[1]) / 100);
  };
  const soft = resolve("--os-accent-soft");
  for (const fg of ["--os-accent-text", "--os-accent-ink", "--os-brand-text-500", "--os-brand-text-600", "--os-brand-text-700", "--os-brand-text-800", "--os-brand-text-900"]) {
    assertAA(resolve(fg), surface, `Tối ${fg} / thẻ`);
    assertAA(resolve(fg), page, `Tối ${fg} / trang`);
    assertAA(resolve(fg), soft, `Tối ${fg} / nền nhấn nhạt`);
  }
  for (const bg of ["--os-brand-bg-50", "--os-brand-bg-100", "--os-brand-bg-200"]) {
    assertAA(resolve("--os-brand-text-700"), resolve(bg), `Tối text-blue-700 / ${bg}`);
  }
  assertAA(WHITE, BRAND, "Tối chữ trắng trên nút màu nhấn");
});

test("Tối: chữ màu (đỏ, cam, xanh lá, tím…) đổi sang sắc sáng, đọc rõ trên nền thẻ và nền nhạt cùng màu", () => {
  const surface = hex(DARK, "--os-surface");
  let checked = 0;
  for (const [name, value] of DARK) {
    const t = name.match(/^--text-color-([a-z]+)-(\d+)$/);
    if (!t) continue;
    const to = value.match(/^var\(--color-([a-z]+-\d+)\)$/);
    assert.ok(to, `${name}: ${value}`);
    // red / rose / orange / amber 50–100 đã về xám theo theme (OGS-183) — trỏ vào đó là ra chữ xám tối.
    assert.ok(!/^(red|rose|orange|amber)-(50|100)$/.test(to[1]), `${name} trỏ vào màu đã đổi sang xám: ${to[1]}`);
    const fg = t[1] === "azure" ? twColor(to[1].replace("azure", "blue")) : twColor(to[1]);
    assertAA(fg, surface, `Tối ${name}`);
    // Nền nhạt đậm nhất cùng màu (bg-*-200 = pha màu 500 với nền thẻ theo % khai trong khối Tối).
    const bg200 = DARK.get(`--background-color-${t[1]}-200`)?.match(/var\(--color-[a-z]+-500\) (\d+)%, var\(--os-surface\)/);
    assert.ok(bg200, `thiếu --background-color-${t[1]}-200 ở theme Tối`);
    const base500 = t[1] === "azure" ? twColor("blue-500") : twColor(`${t[1]}-500`);
    assertAA(fg, mixHex(base500, surface, Number(bg200[1]) / 100), `Tối ${name} / bg-${t[1]}-200`);
    checked++;
  }
  assert.ok(checked >= 17 * 6, `chỉ kiểm ${checked} chữ màu`);
});

test("Tối: ô soạn thảo (prose — ô Mô tả form Góp ý, bình luận…) chữ sáng theo thang xám đảo, placeholder nhạt hơn mà vẫn đọc rõ (OGS-325)", () => {
  const prose = block('[data-ui-theme="dark"] .prose', "--tw-prose-body");
  // Mọi biến màu plugin typography đặt cho .prose (bản xám mặc định) đều được khai lại — sót biến nào là màu cứng của Sáng lọt sang Tối.
  const plugin = readFileSync(join(process.cwd(), "node_modules/@tailwindcss/typography/src/styles.js"), "utf8");
  const gray = plugin.slice(plugin.indexOf("  gray: {"), plugin.indexOf("  zinc: {"));
  const names = [...gray.matchAll(/'(--tw-prose-(?!invert-)[\w-]+)'/g)].map((m) => m[1]);
  assert.ok(names.length >= 15, `chỉ đọc được ${names.length} biến prose`);
  for (const n of names) assert.ok(prose.has(n), `theme Tối thiếu ${n} cho .prose`);
  const resolve = (name: string): string => {
    const m = prose.get(name)?.match(/^var\((--os-(?:bg-)?gray-\d+)\)$/);
    assert.ok(m, `${name} phải trỏ vào thang --os-gray-* (đang là ${prose.get(name)})`);
    return hex(DARK, m[1]);
  };
  // Nền ô soạn thảo: bg-white (= nền thẻ ở Tối), nền trang, nền ô nhập.
  const bgs = ["--os-surface", "--os-page", "--os-input"].map((n) => hex(DARK, n));
  for (const fg of ["--tw-prose-body", "--tw-prose-headings", "--tw-prose-bold", "--tw-prose-links", "--tw-prose-quotes", "--tw-prose-code", "--tw-prose-captions", "--tw-prose-counters"]) {
    for (const bg of bgs) assertAA(resolve(fg), bg, `Tối ${fg}`);
  }
  assertAA(resolve("--tw-prose-pre-code"), resolve("--tw-prose-pre-bg"), "Tối chữ khối code");
  // Placeholder ô soạn thảo (text-slate-400 = --os-gray-400): đọc được trên nền ô, nhạt hơn chữ đã gõ.
  const editor = read("src/components/rich-text-editor.tsx");
  assert.match(editor, /is-editor-empty:first-child::before\]:text-slate-400/);
  const placeholder = hex(DARK, "--os-gray-400");
  for (const bg of bgs) assertAA(placeholder, bg, "Tối placeholder ô soạn thảo");
  assert.ok(contrastRatio(placeholder, bgs[0]) < contrastRatio(resolve("--tw-prose-body"), bgs[0]), "placeholder phải nhạt hơn chữ đã gõ");
  // Sáng không bị đổi: chỉ khai trong khối Tối.
  assert.doesNotMatch(CSS, /(^|\n)(:root|\.prose)[^{\n]*\{[^}]*--tw-prose-body/);
});

test("Thanh trên xanh: nền = màu chủ đạo, chữ / icon trắng; nút Tạo nhanh trắng chữ màu chủ đạo", () => {
  assert.equal(GREEN.get("--os-topbar-bg"), "var(--brand-600)");
  assertAA(hex(GREEN, "--os-topbar-ink"), BRAND, "chữ thanh trên");
  assertAA(hex(GREEN, "--os-topbar-muted"), BRAND, "icon thanh trên");
  assert.equal(GREEN.get("--os-topbar-cta-ink"), "var(--brand-700)");
  assertAA("#2C5C01", hex(GREEN, "--os-topbar-cta"), "chữ nút Tạo nhanh");
  assertAA("#2C5C01", "#EEF4E6", "chữ nút Tạo nhanh khi rê chuột (brand-50)");
});

test("nối dây: layout gốc gắn data-ui-theme, màn đăng nhập ép Sáng, thanh trên dùng token --os-topbar-*", () => {
  const root = read("src/app/layout.tsx");
  assert.match(root, /data-ui-theme=\{uiTheme\}/);
  assert.match(root, /data-theme=\{branding\.themeColor\}/, "màu chủ đạo công ty vẫn ở data-theme");
  assert.match(read("src/app/(auth)/layout.tsx"), /<UiThemeSync theme="light" \/>/);
  const header = read("src/components/os/app-header.tsx");
  assert.match(header, /bg-os-topbar\b/);
  assert.doesNotMatch(header, /<header[^>]*bg-os-surface/);
  // CHECK trong SQL khớp 3 theme.
  const sql = read("prisma/sql/2026-12-20-ogs184-user-theme.sql");
  assert.match(sql, /CHECK \("uiTheme" IN \('light', 'dark', 'green-top'\)\)/);
  assert.match(read("prisma/schema.prisma"), /uiTheme\s+String\s+@default\("light"\) @db\.VarChar\(20\)/);
});
