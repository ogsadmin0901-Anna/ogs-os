import { addDays, calendarWeekStart, dayOfWeek, formatDayMonth, type Ymd } from "@/lib/calendar-time";
import type { ReportGranularity } from "@/lib/sales/report-types";

// Chia kỳ báo cáo bán hàng thành bucket theo LỊCH VN — THUẦN (server + client). Ngày "YYYY-MM-DD".
// Bucket: ngày · tuần (T2 → CN) · tháng. Bucket đầu bị CẮT theo `from` (ngày đầu bucket = max(đầu tuần/tháng, from))
// nên mọi ngày của bucket đều nằm trong kỳ. Nhãn trục: "14/10" · "T42" (số tuần ISO-8601) · "10/2026".

const DAY_MS = 86_400_000;

/** Kỳ dài nhất (3 năm, tính cả 1 năm nhuận) — server validate (sales-reports.ts), UI cắt URL / chặn ô tuỳ chọn theo đây. */
export const REPORT_MAX_DAYS = 3 * 365 + 1;

const ymdTime = (ymd: Ymd): number => Date.parse(`${ymd}T00:00:00Z`);

/** Số ngày của khoảng [from, to] (tính cả 2 đầu; NaN nếu ngày sai định dạng). */
export function reportRangeDays(from: Ymd, to: Ymd): number {
  return Math.round((ymdTime(to) - ymdTime(from)) / DAY_MS) + 1;
}

/** Kỳ liền trước cùng độ dài, kết thúc ngay trước `from`: [from − n, from − 1]. */
export function previousPeriod(from: Ymd, to: Ymd): { from: Ymd; to: Ymd } {
  const days = reportRangeDays(from, to);
  return { from: addDays(from, -days), to: addDays(from, -1) };
}

/** Số tuần ISO-8601 (tuần bắt đầu T2; tuần 1 là tuần chứa ngày 4/1). */
export function isoWeekNumber(ymd: Ymd): number {
  const mondayBased = (dayOfWeek(ymd) + 6) % 7;
  const thursday = addDays(ymd, 3 - mondayBased);
  const yearStart = Date.UTC(Number(thursday.slice(0, 4)), 0, 1);
  return Math.floor((ymdTime(thursday) - yearStart) / DAY_MS / 7) + 1;
}

/** Ngày đầu ngày / tuần / tháng chứa `ymd` (chưa cắt theo kỳ). */
function periodStart(ymd: Ymd, granularity: ReportGranularity): Ymd {
  if (granularity === "week") return calendarWeekStart(ymd);
  if (granularity === "month") return `${ymd.slice(0, 7)}-01`;
  return ymd;
}

function nextPeriodStart(start: Ymd, granularity: ReportGranularity): Ymd {
  if (granularity === "day") return addDays(start, 1);
  if (granularity === "week") return addDays(start, 7);
  const year = Number(start.slice(0, 4));
  const month = Number(start.slice(5, 7));
  return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
}

/** "14/10" · "T42" · "10/2026". */
export function bucketLabel(bucket: Ymd, granularity: ReportGranularity): string {
  if (granularity === "week") return `T${isoWeekNumber(bucket)}`;
  if (granularity === "month") return `${Number(bucket.slice(5, 7))}/${bucket.slice(0, 4)}`;
  return formatDayMonth(bucket);
}

/** Bucket (ngày đầu bucket) chứa ngày `day` của kỳ bắt đầu `from`. */
export function bucketOf(day: Ymd, from: Ymd, granularity: ReportGranularity): Ymd {
  const start = periodStart(day, granularity);
  return start < from ? from : start;
}

/** Mọi bucket của kỳ [from, to] theo thứ tự thời gian (kể cả bucket không có số liệu). */
export function reportBuckets(from: Ymd, to: Ymd, granularity: ReportGranularity): { bucket: Ymd; label: string }[] {
  const buckets: { bucket: Ymd; label: string }[] = [];
  for (let start = periodStart(from, granularity); start <= to; start = nextPeriodStart(start, granularity)) {
    const bucket = start < from ? from : start;
    buckets.push({ bucket, label: bucketLabel(bucket, granularity) });
  }
  return buckets;
}
