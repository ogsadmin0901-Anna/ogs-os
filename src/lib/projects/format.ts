// Dự án trong space — hiển thị ngày / số (dùng chung mọi màn hình Dự án). THUẦN, dùng được cả server + client.

import type { AppLocale } from "@/i18n/locale";
import type { Ymd } from "@/lib/calendar-time";
import { formatDate, formatDayMonth, formatMoneyCompact, formatNumber as formatLocaleNumber } from "@/lib/locale-format";

const NUMBER = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });
const WHOLE = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });

/** Chưa có số → "—" (khác 0). */
export const EMPTY_VALUE = "—";

/** Số kiểu Việt: 200000000 → "200.000.000" · 4.5 → "4,5". */
export function formatNumber(value: number | null | undefined, locale: AppLocale = "vi"): string {
  if (locale !== "vi") return formatLocaleNumber(value, locale, 2);
  return value === null || value === undefined ? EMPTY_VALUE : NUMBER.format(value);
}

/** Số kèm đơn vị phía sau, không để đơn vị rơi xuống dòng riêng: (200000000, "đ") → "200.000.000 đ". */
export function formatAmount(value: number | null | undefined, unit: string, locale: AppLocale = "vi"): string {
  const text = formatNumber(value, locale);
  const u = unit.trim();
  return u && text !== EMPTY_VALUE ? `${text} ${u}` : text;
}

const COMPACT = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

/** Số gọn cho ô hẹp (danh sách dự án): 1.250.000.000 → "1,3 tỷ" · 164.000.000 → "164 tr" · dưới 1 triệu giữ đủ "12.500". */
export function formatCompact(value: number | null | undefined, locale: AppLocale = "vi"): string {
  if (value === null || value === undefined) return EMPTY_VALUE;
  if (locale !== "vi") return Math.abs(value) >= 1e6 ? formatMoneyCompact(value, locale) : formatLocaleNumber(value, locale, 2);
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${COMPACT.format(value / 1e9)} tỷ`;
  if (abs >= 1e6) return `${COMPACT.format(value / 1e6)} tr`;
  return NUMBER.format(value);
}

/** formatCompact kèm đơn vị: (200000000, "đ") → "200 tr đ". */
export function formatCompactAmount(value: number | null | undefined, unit: string, locale: AppLocale = "vi"): string {
  const text = formatCompact(value, locale);
  const u = unit.trim();
  return u && text !== EMPTY_VALUE ? `${text} ${u}` : text;
}

/** % làm tròn số nguyên: 80.4 → "80%". */
export function formatPct(pct: number | null | undefined, locale: AppLocale = "vi"): string {
  if (locale !== "vi") return pct === null || pct === undefined ? EMPTY_VALUE : `${formatLocaleNumber(pct, locale, 0)}%`;
  return pct === null || pct === undefined ? EMPTY_VALUE : `${WHOLE.format(pct)}%`;
}

/** "2026-11-04" → "04/11" · có năm: "04/11/2026". */
export function formatYmd(ymd: Ymd, withYear = false, locale: AppLocale = "vi"): string {
  if (locale !== "vi") return withYear ? formatDate(ymd, locale) : formatDayMonth(ymd, locale);
  const dm = `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
  return withYear ? `${dm}/${ymd.slice(0, 4)}` : dm;
}

/**
 * Khoảng ngày: "04/11 – 30/11/2026" (khác năm: ghi năm cả 2 đầu) · 1 ngày: "04/11/2026" · chỉ 1 đầu: "Từ 04/11/2026" /
 * "Đến 30/11/2026" · không có ngày → null.
 */
export function formatRange(start: Ymd | null, end: Ymd | null, locale: AppLocale = "vi"): string | null {
  const ymd = (v: Ymd, withYear = false) => formatYmd(v, withYear, locale);
  if (start && end) {
    if (start === end) return ymd(start, true);
    if (start.slice(0, 4) !== end.slice(0, 4)) return `${ymd(start, true)} – ${ymd(end, true)}`;
    return `${ymd(start)} – ${ymd(end, true)}`;
  }
  if (locale === "en") return start ? `From ${ymd(start, true)}` : end ? `Until ${ymd(end, true)}` : null; // i18n-ignore — bản EN của "Từ / Đến"
  if (start) return `Từ ${ymd(start, true)}`; // i18n-ignore
  if (end) return `Đến ${ymd(end, true)}`; // i18n-ignore
  return null;
}
