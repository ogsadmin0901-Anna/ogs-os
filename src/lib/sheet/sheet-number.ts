// Lưới kiểu Excel dùng chung — đọc số người dùng gõ / dán từ Excel, Google Sheets ("1.200.000", "1,2tr", "45%"…).
// THUẦN (không DOM, không server). Tách từ Sheet KPI (src/lib/biz-kpi/sheet-parse.ts) cho Sheet khách hàng (EXC-2027).

export type ParsedNumber = { ok: true; value: number | null } | { ok: false; error: string };

/** Hậu tố đơn vị → hệ số nhân (đã bỏ dấu, chữ thường). */
const MULTIPLIERS: readonly (readonly [RegExp, number])[] = [
  [/(ty|ti|b|bn)$/, 1e9],
  [/(trieu|tr|m)$/, 1e6],
  [/(nghin|ngan|k)$/, 1e3],
];

/** Hậu tố chỉ là đơn vị hiển thị (không nhân). */
const NOISE_SUFFIX = /(vnd|vnđ|dong|đong|d|đ|₫|%|diem|lead|leads)$/;

function stripDiacritics(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
}

/**
 * "1.200.000" / "1,200,000" / "1.200" → số nguyên (dấu ngăn cách nghìn) · "1,25" / "12.5" → số lẻ.
 * Cả "." lẫn "," → dấu xuất hiện SAU là dấu thập phân. `hasUnit` (có "tr" / "tỷ"…) → 1 dấu duy nhất luôn là thập phân.
 */
function normalizeDigits(text: string, hasUnit: boolean): string | null {
  if (!/^\d[\d.,]*$/.test(text) && !/^[.,]\d+$/.test(text)) return null;
  const dots = (text.match(/\./g) ?? []).length;
  const commas = (text.match(/,/g) ?? []).length;
  if (dots === 0 && commas === 0) return text;
  if (dots > 0 && commas > 0) {
    const decimal = text.lastIndexOf(".") > text.lastIndexOf(",") ? "." : ",";
    const thousands = decimal === "." ? "," : ".";
    const [intPart, frac, ...rest] = text.split(decimal);
    if (rest.length > 0) return null;
    if (!/^\d{1,3}([.,]\d{3})*$/.test(intPart) || intPart.includes(decimal)) return null;
    return `${intPart.split(thousands).join("")}.${frac}`;
  }
  const sep = dots > 0 ? "." : ",";
  const parts = text.split(sep);
  if (parts.length > 2) {
    // Nhiều dấu cùng loại → ngăn cách nghìn, mỗi nhóm sau đúng 3 chữ số.
    if (!/^\d{1,3}$/.test(parts[0]) || parts.slice(1).some((p) => !/^\d{3}$/.test(p))) return null;
    return parts.join("");
  }
  const [intPart, frac] = parts;
  // "1.200" / "1,200" = nghìn (thói quen VN + Excel US); "0,125" vẫn là số lẻ.
  if (!hasUnit && /^[1-9]\d{0,2}$/.test(intPart) && /^\d{3}$/.test(frac)) return `${intPart}${frac}`;
  if (frac === "") return intPart;
  return `${intPart || "0"}.${frac}`;
}

/**
 * Đọc 1 ô: "1.200.000", "1,2tr", "350tr", "1,25 tỷ", "45%", "8,5 điểm", "(1.000)", "-2tr", khoảng trắng / NBSP.
 * Chuỗi rỗng / "—" / "-" → null (xoá ô).
 */
export function parseSheetNumber(raw: string): ParsedNumber {
  let text = stripDiacritics(raw.replace(/[\s  ]/g, "")).toLowerCase();
  if (text === "" || text === "-" || text === "—" || text === "–") return { ok: true, value: null };
  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (text.startsWith("-") || text.startsWith("−")) {
    negative = !negative;
    text = text.slice(1);
  } else if (text.startsWith("+")) {
    text = text.slice(1);
  }
  text = text.replace(NOISE_SUFFIX, "");
  let multiplier = 1;
  for (const [re, mul] of MULTIPLIERS) {
    if (re.test(text)) {
      text = text.replace(re, "");
      multiplier = mul;
      break;
    }
  }
  text = text.replace(NOISE_SUFFIX, "");
  const digits = normalizeDigits(text, multiplier !== 1);
  if (digits === null) return { ok: false, error: `"${raw.trim()}" không phải số` };
  const value = Number(digits) * multiplier;
  if (!Number.isFinite(value)) return { ok: false, error: `"${raw.trim()}" không phải số` };
  // Bỏ sai số dấu phẩy động của phép nhân (1,2 × 1e6 = 1199999.9999…).
  const rounded = Math.round(value * 1e6) / 1e6;
  return { ok: true, value: negative ? -rounded : rounded };
}

