import { addDays, calendarWeekStart, dayOfWeek, type Ymd } from "@/lib/calendar-time";
import { roundMoney } from "@/lib/sales/money";
import type { Translate } from "@/i18n/translate";

// Định dạng số / ngày của Dashboard CRM — THUẦN (server lẫn client).

export type ReportGranularity = "day" | "week" | "month";

const PCT = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });
const INT = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
const AXIS = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

/** % thay đổi so với kỳ trước; null khi kỳ trước = 0 (không so được). Mẫu số lấy trị tuyệt đối (lãi âm). */
export function pctChange(current: number, previous: number | null | undefined): number | null {
  if (previous == null || !Number.isFinite(previous) || previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

/** Tỷ lệ % part / whole; null khi whole ≤ 0. */
export function ratioPct(part: number, whole: number): number | null {
  return whole > 0 ? (part / whole) * 100 : null;
}

/** Làm tròn 1 số lẻ. */
export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** 12.34 → "+12,3%" · −8 → "−8%" · 0 → "0%". */
export function formatSignedPct(value: number): string {
  const r = round1(value);
  if (r === 0) return "0%";
  return `${r > 0 ? "+" : "−"}${PCT.format(Math.abs(r))}%`;
}

/** 23.456 → "23,5%" · null → "—". */
export function formatPct(value: number | null | undefined): string {
  return value == null || !Number.isFinite(value) ? "—" : `${PCT.format(round1(value))}%`;
}

/** 1234 → "1.234". */
export function formatCount(value: number): string {
  return INT.format(value);
}

/** Nhãn trục tiền gọn: 0 · 500k · 1,5tr · 2 tỷ (EN: 500K · 1,5M · 2B — đơn vị theo bộ chữ, OGS-130). */
export function formatAxisMoney(t: Translate, value: number): string {
  const v = roundMoney(value);
  const abs = Math.abs(v);
  if (abs >= 1_000_000_000) return t("ty", { value: AXIS.format(v / 1_000_000_000) });
  if (abs >= 1_000_000) return t("trieu", { value: AXIS.format(v / 1_000_000) });
  if (abs >= 1_000) return t("nghin", { value: AXIS.format(v / 1_000) });
  return AXIS.format(v);
}

/** "2026-10-07" → "07/10/2026". */
export function formatYmd(ymd: Ymd): string {
  const [y, m, d] = ymd.split("-");
  return `${d}/${m}/${y}`;
}

/** "2026-10-07" → "07/10". */
function formatDm(ymd: Ymd): string {
  const [, m, d] = ymd.split("-");
  return `${d}/${m}`;
}

/** Kỳ: "01/10 – 18/10/2026" · khác năm "15/12/2025 – 14/01/2026" · 1 ngày "18/10/2026". */
export function formatPeriod(from: Ymd, to: Ymd): string {
  if (from === to) return formatYmd(from);
  return from.slice(0, 4) === to.slice(0, 4) ? `${formatDm(from)} – ${formatYmd(to)}` : `${formatYmd(from)} – ${formatYmd(to)}`;
}

/** Tiêu đề 1 cột biểu đồ (kẹp trong kỳ báo cáo): "Thứ 4, 14/10/2026" · "Tuần 13/10 – 19/10/2026" · "Tháng 10/2026". */
export function formatBucketTitle(t: Translate, bucket: Ymd, granularity: ReportGranularity, range: { from: Ymd; to: Ymd }): string {
  if (granularity === "day") return t("ngayTrongTuan", { dow: String(dayOfWeek(bucket)), date: formatYmd(bucket) });
  if (granularity === "month") return t("thang", { value: Number(bucket.slice(5, 7)), value2: bucket.slice(0, 4) });
  const start = bucket < range.from ? range.from : bucket;
  const weekEnd = addDays(calendarWeekStart(bucket), 6);
  const end = weekEnd > range.to ? range.to : weekEnd;
  return t("tuan", { value: formatPeriod(start, end) });
}
