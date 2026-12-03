// Chỉ số đo của Key Result (nhập tay): Target = mục tiêu, Current = số đã đạt.
// Hàm THUẦN (không React, không DB) — chỉ để HIỂN THỊ / đọc ô nhập. Trạng thái/điểm KR KHÔNG suy ra từ các số này.

/** Giới hạn |x| của Target/Current (khớp validation server). */
export const KR_METRIC_MAX_ABS = 1e15;
/** Số chữ số thập phân tối đa của Target/Current (khớp validation server) → hiển thị 2 số lẻ luôn đúng số đã lưu. */
export const KR_METRIC_MAX_DECIMALS = 2;
/** Thanh tiến độ dừng ở 100%; chữ % vẫn có thể vượt (VD 150%). */
const BAR_MAX_PERCENT = 100;

const NUMBER_FORMAT = new Intl.NumberFormat("vi-VN", {
  maximumFractionDigits: KR_METRIC_MAX_DECIMALS,
  signDisplay: "negative", // không bao giờ hiện "-0"
});
/** Số → chuỗi ô nhập: không phân cách nghìn, không ký hiệu mũ (1e-7 → "0.0000001"). */
const INPUT_FORMAT = new Intl.NumberFormat("en-US", { useGrouping: false, maximumFractionDigits: 20 });

/** 1234567.891 → "1.234.567,89" (vi-VN, tối đa 2 số lẻ). */
export function formatKrNumber(value: number): string {
  return NUMBER_FORMAT.format(value);
}

/**
 * % đạt so với mục tiêu (làm tròn). Current = Target → 100% (kể cả "giảm về 0": 0 / 0).
 * null khi thiếu Current / Target, hoặc Target = 0 mà chưa đạt (không chia được).
 * KR "càng thấp càng tốt" (Target < giá trị ban đầu) chưa có baseline/chiều trong dữ liệu → % chỉ là Current / Target.
 */
export function krProgressPercent(current: number | null, target: number | null): number | null {
  if (current == null || target == null) return null;
  if (current === target) return 100;
  if (target === 0) return null;
  const percent = Math.round((current / target) * 100);
  return Number.isFinite(percent) ? percent : null;
}

/** Bề rộng thanh tiến độ: kẹp trong 0–100. */
export function krBarPercent(percent: number | null): number {
  if (percent == null || percent <= 0) return 0;
  return Math.min(percent, BAR_MAX_PERCENT);
}

export interface KrMetricView {
  /** "120 / 200 · 60%" · "— / 200" · "120". */
  text: string;
  percent: number | null;
  /** Hiện thanh tiến độ: có Target ≠ 0 (Target = 0 chỉ khi đã đạt — 100%). */
  hasTarget: boolean;
}

/** Dữ liệu hiển thị chỉ số KR; null khi chưa có Target lẫn Current (không hiện gì). */
export function krMetricView(current: number | null, target: number | null): KrMetricView | null {
  if (target == null) {
    return current == null ? null : { text: formatKrNumber(current), percent: null, hasTarget: false };
  }
  const percent = krProgressPercent(current, target);
  const head = `${current == null ? "—" : formatKrNumber(current)} / ${formatKrNumber(target)}`;
  return { text: percent == null ? head : `${head} · ${percent}%`, percent, hasTarget: target !== 0 || percent != null };
}

/** Kết quả đọc ô số: "" → null (bỏ trống) · số hợp lệ → number · còn lại → "invalid". */
export type KrNumberInput = number | null | "invalid";

// Ô nhập là text (không phải type=number): số hiển thị khắp nơi theo vi-VN ("1.500" = một nghìn năm trăm) nên
// '.' theo sau đúng nhóm 3 chữ số là PHÂN CÁCH NGHÌN, ',' là dấu thập phân. '.' không theo nhóm 3 ("1200.5",
// "1.5", "0.25") vẫn đọc là dấu thập phân. Viết kiểu Anh có cả ',' lẫn '.' ("1,500.5") → không hợp lệ.
/** "1.500", "100.000", "1.500.000" — chữ số đầu khác 0. */
const GROUPED_INT = /^[1-9]\d{0,2}(?:\.\d{3})+$/;
/** "1.500,25", "1500,5", "0,5". */
const VI_DECIMAL = /^(?:\d+|[1-9]\d{0,2}(?:\.\d{3})+),\d+$/;
/** "1500", "1200.5", "0.25". */
const PLAIN = /^\d+(?:\.\d+)?$/;

/** "1.500" → "1500"; "1.500,25" → "1500.25"; "1200.5" giữ nguyên. null = không đúng dạng số. */
function normalizeUnsigned(text: string): string | null {
  if (GROUPED_INT.test(text)) return text.replace(/\./g, "");
  if (VI_DECIMAL.test(text)) return text.replace(/\./g, "").replace(",", ".");
  return PLAIN.test(text) ? text : null;
}

/** Đọc chuỗi trong ô Target / Current (vi-VN). Chuỗi rỗng = chưa nhập. */
export function parseKrNumberInput(raw: string): KrNumberInput {
  const text = raw.replace(/\s+/g, "");
  if (text === "") return null;
  const negative = text.startsWith("-");
  const normalized = normalizeUnsigned(negative || text.startsWith("+") ? text.slice(1) : text);
  if (normalized == null) return "invalid";
  const decimals = (normalized.split(".")[1] ?? "").replace(/0+$/, "");
  if (decimals.length > KR_METRIC_MAX_DECIMALS) return "invalid";
  const value = Number(normalized) * (negative ? -1 : 1);
  if (!Number.isFinite(value) || Math.abs(value) > KR_METRIC_MAX_ABS) return "invalid";
  return value === 0 ? 0 : value; // không lưu -0
}

/** Số → chuỗi cho ô nhập (null → ""): dấu thập phân ',' như mọi chỗ hiển thị (1200.5 → "1200,5"), không phân cách nghìn. */
export function krNumberToInput(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "";
  return INPUT_FORMAT.format(value === 0 ? 0 : value).replace(".", ",");
}

/**
 * Nháp của 1 ô số. `bad` = ô báo chuỗi đang gõ chưa phải số dù raw rỗng (giữ cho tương thích; ô text luôn false)
 * → không được hiểu nhầm thành "bỏ trống".
 */
export interface KrNumberDraft {
  raw: string;
  bad: boolean;
}

export function krNumberDraft(value: number | null): KrNumberDraft {
  return { raw: krNumberToInput(value), bad: false };
}

export function readKrNumberDraft(draft: KrNumberDraft): KrNumberInput {
  return draft.bad ? "invalid" : parseKrNumberInput(draft.raw);
}

export const KR_NUMBER_ERROR = "Nhập số hợp lệ: tối đa 2 số lẻ, không quá 1 triệu tỷ (VD 1.500 hoặc 1.500,25)";
