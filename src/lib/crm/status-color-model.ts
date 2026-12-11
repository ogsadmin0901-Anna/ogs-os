// Màu trạng thái khách / deal (OGS-124 · UX-13) — THUẦN (server, client, test: status-color-model.test.ts).
// 1 mã màu (lưu trên từng dòng Trạng thái hồ sơ / Pipeline Stage) → bộ màu chip: nền nhạt + chữ đậm cùng tông, chữ đạt tương
// phản AA (≥ 4.5:1) trên nền. Mọi chỗ hiện trạng thái dùng bộ màu này (components/crm/status-chip.tsx).
// Bảng màu chuẩn: cùng giá trị với prisma/sql/2026-12-11-ogs124-status-colors.sql.

/** Màu khi trạng thái chưa chọn màu / màu lưu sai: xám xanh (slate) như Pitching. */
export const STATUS_COLOR_DEFAULT = "#94a3b8";

/** Màu của 7 trạng thái chuẩn — dùng khi tạo danh mục cho space mới (tên → màu), sau đó màu đọc từ dữ liệu. */
export const STANDARD_STATUS_COLORS = {
  pitching: "#94a3b8", // xám xanh (slate) — như trước
  dealingContract: "#3b82f6", // xanh dương — như trước
  signOff: "#8b5cf6", // tím — như trước
  active: "#377301", // xanh lá OGS — trước là #22c55e
  pending: "#f59e0b", // vàng hổ phách — như trước
  inactiveClosed: "#737373", // xám — trước là #64748b (slate, dễ lẫn Pitching)
  cancel: "#ef4444", // đỏ — như trước
} as const;

/** Ô chọn màu ở Cài đặt (Trạng thái hồ sơ + Pipeline Stage): 7 màu chuẩn trước, rồi vài màu thêm. */
export const STATUS_COLOR_PRESETS: readonly string[] = [
  STANDARD_STATUS_COLORS.pitching,
  STANDARD_STATUS_COLORS.dealingContract,
  STANDARD_STATUS_COLORS.signOff,
  STANDARD_STATUS_COLORS.active,
  STANDARD_STATUS_COLORS.pending,
  STANDARD_STATUS_COLORS.inactiveClosed,
  STANDARD_STATUS_COLORS.cancel,
  "#06b6d4", // xanh ngọc
  "#14b8a6", // xanh mòng két
  "#ec4899", // hồng
  "#f97316", // cam
  "#22c55e", // xanh lá tươi
  "#64748b", // xám xanh đậm
];

/** Mã màu hợp lệ để lưu: "#rgb", "#rrggbb" (+ kênh alpha "#rgba" / "#rrggbbaa" — bỏ qua alpha khi tô chip). */
export const STATUS_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

interface Rgb { r: number; g: number; b: number }

function parseHex(color: string | null | undefined): Rgb | null {
  const s = color?.trim() ?? "";
  if (!STATUS_COLOR_PATTERN.test(s)) return null;
  let hex = s.slice(1);
  if (hex.length <= 4) hex = hex.split("").map((ch) => ch + ch).join("");
  return { r: parseInt(hex.slice(0, 2), 16), g: parseInt(hex.slice(2, 4), 16), b: parseInt(hex.slice(4, 6), 16) };
}

const toHex = ({ r, g, b }: Rgb) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/** Mã màu dùng để tô: hợp lệ → "#rrggbb" chữ thường; rỗng / sai → slate. */
export function normalizeStatusColor(color: string | null | undefined): string {
  const rgb = parseHex(color);
  return rgb ? toHex(rgb) : STATUS_COLOR_DEFAULT;
}

function rgbToHsl({ r, g, b }: Rgb): { h: number; s: number; l: number } {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return { h: h * 60, s, l };
}

function hslToRgb(h: number, s: number, l: number): Rgb {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: f(0) * 255, g: f(8) * 255, b: f(4) * 255 };
}

function luminance({ r, g, b }: Rgb): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Tỉ lệ tương phản WCAG giữa 2 mã màu (1 – 21). Mã sai tính như slate. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(parseHex(normalizeStatusColor(a))!);
  const lb = luminance(parseHex(normalizeStatusColor(b))!);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Tương phản tối thiểu chữ / nền của chip (AA chữ thường là 4.5 — chừa dư cho chữ 11–12px). */
export const STATUS_CHIP_MIN_CONTRAST = 5;

export interface StatusChipColors {
  /** Màu gốc (chấm màu, cột kanban). */
  dot: string;
  background: string;
  border: string;
  text: string;
}

const chipCache = new Map<string, StatusChipColors>();

/** Bộ màu chip từ 1 mã màu: nền nhạt + viền nhạt + chữ đậm cùng tông, chữ / nền ≥ STATUS_CHIP_MIN_CONTRAST. */
export function statusChipColors(color: string | null | undefined): StatusChipColors {
  const dot = normalizeStatusColor(color);
  const cached = chipCache.get(dot);
  if (cached) return cached;
  const { h, s, l } = rgbToHsl(parseHex(dot)!);
  const background = toHex(hslToRgb(h, Math.min(s, 0.8), 0.94));
  const border = toHex(hslToRgb(h, Math.min(s, 0.7), 0.82));
  let tl = Math.min(l, 0.36);
  let text = toHex(hslToRgb(h, s, tl));
  while (contrastRatio(text, background) < STATUS_CHIP_MIN_CONTRAST && tl > 0.05) {
    tl -= 0.02;
    text = toHex(hslToRgb(h, s, tl));
  }
  const out = { dot, background, border, text };
  chipCache.set(dot, out);
  return out;
}
