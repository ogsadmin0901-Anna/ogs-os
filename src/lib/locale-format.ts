// Bộ định dạng ngày / giờ / số / tiền DÙNG CHUNG theo ngôn ngữ giao diện (OGS-73). THUẦN — server + client; test: locale-format.test.ts.
//   VI: ngày 09/12/2026 · số 1.234.567 · tiền "1.234.567 ₫"
//   EN: ngày "Dec 9, 2026" · số 1,234,567 · tiền "VND 1,234,567"
//   Cả 2: giờ 24h, theo GMT+7 (Asia/Ho_Chi_Minh) — không phụ thuộc múi giờ của máy chủ / trình duyệt.
// Client: useFormat() (src/components/i18n/use-format.ts). Server: getFormat() (src/i18n/server-format.ts).
// Các hàm định dạng cũ (format-number.ts, sales/money.ts, finance/finance-format.ts, projects/format.ts…) gọi về đây.

import { APP_TIME_ZONE, intlLocaleOf, type AppLocale } from "@/i18n/locale";

export type DateInput = Date | string | number;

/** Chưa có giá trị → "—". */
export const EMPTY = "—";

const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_EN_LONG = [
  "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAYS_EN_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WEEKDAYS_VI = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const WEEKDAYS_VI_LONG = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];

const YMD_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Ngày "YYYY-MM-DD" (chỉ ngày) giữ đúng ngày đó; Date / ISO → giờ GMT+7. */
function toDate(value: DateInput): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "string" && YMD_ONLY.test(value)) {
    const [y, m, d] = value.split("-").map(Number);
    // 12:00 UTC = 19:00 GMT+7 cùng ngày → không lệch ngày.
    return new Date(Date.UTC(y, m - 1, d, 12));
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

const PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
  weekday: "short",
  hourCycle: "h23",
});
const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export interface VnParts {
  year: number;
  /** 1–12 */
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 = Chủ nhật … 6 = Thứ Bảy */
  weekday: number;
}

/** Các phần ngày giờ theo GMT+7. */
export function vnParts(value: DateInput): VnParts | null {
  const d = toDate(value);
  if (!d) return null;
  const parts: Record<string, string> = {};
  for (const p of PARTS.formatToParts(d)) parts[p.type] = p.value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: WEEKDAY_INDEX[parts.weekday] ?? 0,
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** VI "09/12/2026" · EN "Dec 9, 2026". */
export function formatDate(value: DateInput | null | undefined, locale: AppLocale): string {
  const p = value === null || value === undefined ? null : vnParts(value);
  if (!p) return EMPTY;
  return locale === "en" ? `${MONTHS_EN[p.month - 1]} ${p.day}, ${p.year}` : `${pad(p.day)}/${pad(p.month)}/${p.year}`;
}

/** Ngày không năm: VI "09/12" · EN "Dec 9". */
export function formatDayMonth(value: DateInput | null | undefined, locale: AppLocale): string {
  const p = value === null || value === undefined ? null : vnParts(value);
  if (!p) return EMPTY;
  return locale === "en" ? `${MONTHS_EN[p.month - 1]} ${p.day}` : `${pad(p.day)}/${pad(p.month)}`;
}

/** Tháng: VI "12/2026" · EN "Dec 2026"; long → VI "Tháng 12/2026" · EN "December 2026". */
export function formatMonthYear(value: DateInput | null | undefined, locale: AppLocale, long = false): string {
  const p = value === null || value === undefined ? null : vnParts(value);
  if (!p) return EMPTY;
  if (locale === "en") return `${(long ? MONTHS_EN_LONG : MONTHS_EN)[p.month - 1]} ${p.year}`;
  return long ? `Tháng ${p.month}/${p.year}` : `${pad(p.month)}/${p.year}`;
}

/** Giờ 24h GMT+7: "14:05" (seconds → "14:05:09"). */
export function formatTime(value: DateInput | null | undefined, withSeconds = false): string {
  const p = value === null || value === undefined ? null : vnParts(value);
  if (!p) return EMPTY;
  return withSeconds ? `${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}` : `${pad(p.hour)}:${pad(p.minute)}`;
}

/** VI "09/12/2026 14:05" · EN "Dec 9, 2026, 14:05". */
export function formatDateTime(value: DateInput | null | undefined, locale: AppLocale, withSeconds = false): string {
  if (value === null || value === undefined || !toDate(value)) return EMPTY;
  const date = formatDate(value, locale);
  const time = formatTime(value, withSeconds);
  return locale === "en" ? `${date}, ${time}` : `${date} ${time}`;
}

/** Thứ: VI "T2" / "Thứ Hai" · EN "Mon" / "Monday". */
export function formatWeekday(value: DateInput | null | undefined, locale: AppLocale, long = false): string {
  const p = value === null || value === undefined ? null : vnParts(value);
  if (!p) return EMPTY;
  if (locale === "en") return (long ? WEEKDAYS_EN_LONG : WEEKDAYS_EN)[p.weekday];
  return (long ? WEEKDAYS_VI_LONG : WEEKDAYS_VI)[p.weekday];
}

/** Tên thứ theo chỉ số (0 = Chủ nhật). */
export function weekdayName(index: number, locale: AppLocale, long = false): string {
  const i = ((index % 7) + 7) % 7;
  if (locale === "en") return (long ? WEEKDAYS_EN_LONG : WEEKDAYS_EN)[i];
  return (long ? WEEKDAYS_VI_LONG : WEEKDAYS_VI)[i];
}

/** Tên tháng theo số (1–12): VI "Tháng 12" · EN "Dec" / "December". */
export function monthName(month: number, locale: AppLocale, long = false): string {
  const i = Math.min(12, Math.max(1, Math.trunc(month))) - 1;
  if (locale === "en") return (long ? MONTHS_EN_LONG : MONTHS_EN)[i];
  return `Tháng ${i + 1}`;
}

/** Thời gian tương đối: VI "vừa xong" / "5 phút trước" · EN "just now" / "5 minutes ago". */
export function formatRelative(value: DateInput | null | undefined, locale: AppLocale, now: Date = new Date()): string {
  const d = value === null || value === undefined ? null : toDate(value);
  if (!d) return EMPTY;
  const diffSec = Math.round((now.getTime() - d.getTime()) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 60) return locale === "en" ? "just now" : "vừa xong";
  const rtf = new Intl.RelativeTimeFormat(intlLocaleOf(locale), { numeric: "always" });
  const sign = diffSec >= 0 ? -1 : 1;
  const steps: [number, Intl.RelativeTimeFormatUnit][] = [
    [60, "minute"],
    [3600, "hour"],
    [86400, "day"],
    [604800, "week"],
    [2592000, "month"],
    [31536000, "year"],
  ];
  let unit: Intl.RelativeTimeFormatUnit = "minute";
  let size = 60;
  for (const [s, u] of steps) {
    if (abs >= s) {
      unit = u;
      size = s;
    }
  }
  return rtf.format(sign * Math.floor(abs / size), unit);
}

const NUMBER_CACHE = new Map<string, Intl.NumberFormat>();
function numberFormat(locale: AppLocale, maxDecimals: number, minDecimals = 0): Intl.NumberFormat {
  const key = `${locale}:${maxDecimals}:${minDecimals}`;
  let f = NUMBER_CACHE.get(key);
  if (!f) {
    f = new Intl.NumberFormat(intlLocaleOf(locale), {
      maximumFractionDigits: maxDecimals,
      minimumFractionDigits: Math.min(minDecimals, maxDecimals),
    });
    NUMBER_CACHE.set(key, f);
  }
  return f;
}

/** VI 1.234.567 / 4,5 · EN 1,234,567 / 4.5. Không có số → "—". */
export function formatNumber(value: number | null | undefined, locale: AppLocale, maxDecimals = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return EMPTY;
  return numberFormat(locale, maxDecimals).format(value);
}

/** Tiền VND làm tròn tới đồng: VI "1.234.567 ₫" · EN "VND 1,234,567". */
export function formatMoney(value: number | null | undefined, locale: AppLocale): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return EMPTY;
  const rounded = Math.round(value);
  const digits = numberFormat(locale, 0).format(Math.abs(rounded));
  const sign = rounded < 0 ? "-" : "";
  return locale === "en" ? `${sign}VND ${digits}` : `${sign}${digits} ₫`;
}

/** Tiền gọn cho ô hẹp: VI "1,3 tỷ" / "164 tr" · EN "1.3B" / "164M"; dưới 1 triệu → đủ số. */
export function formatMoneyCompact(value: number | null | undefined, locale: AppLocale, maxDecimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return EMPTY;
  const abs = Math.abs(value);
  const f = numberFormat(locale, maxDecimals);
  if (abs >= 1e9) return locale === "en" ? `${f.format(value / 1e9)}B` : `${f.format(value / 1e9)} tỷ`;
  if (abs >= 1e6) return locale === "en" ? `${f.format(value / 1e6)}M` : `${f.format(value / 1e6)} tr`;
  return numberFormat(locale, 0).format(Math.round(value));
}

/** Phần trăm: (80.4) → "80%" · (4.25, 1) → VI "4,3%" · EN "4.3%". */
export function formatPercent(pct: number | null | undefined, locale: AppLocale, maxDecimals = 0): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return EMPTY;
  return `${numberFormat(locale, maxDecimals).format(pct)}%`;
}

/** Bộ hàm đã gắn sẵn ngôn ngữ (useFormat / getFormat trả về). */
export function bindFormat(locale: AppLocale) {
  return {
    locale,
    date: (v: DateInput | null | undefined) => formatDate(v, locale),
    dayMonth: (v: DateInput | null | undefined) => formatDayMonth(v, locale),
    monthYear: (v: DateInput | null | undefined, long = false) => formatMonthYear(v, locale, long),
    time: (v: DateInput | null | undefined, withSeconds = false) => formatTime(v, withSeconds),
    dateTime: (v: DateInput | null | undefined, withSeconds = false) => formatDateTime(v, locale, withSeconds),
    weekday: (v: DateInput | null | undefined, long = false) => formatWeekday(v, locale, long),
    relative: (v: DateInput | null | undefined, now?: Date) => formatRelative(v, locale, now),
    number: (v: number | null | undefined, maxDecimals?: number) => formatNumber(v, locale, maxDecimals),
    money: (v: number | null | undefined) => formatMoney(v, locale),
    moneyCompact: (v: number | null | undefined, maxDecimals?: number) => formatMoneyCompact(v, locale, maxDecimals),
    percent: (v: number | null | undefined, maxDecimals?: number) => formatPercent(v, locale, maxDecimals),
  };
}

export type BoundFormat = ReturnType<typeof bindFormat>;
