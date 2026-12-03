import { vnYmd } from "@/lib/calendar-time";
import { diffDays, type TimelineScale } from "@/lib/timeline-scale";

// Điều hướng THÁNG + mức thu phóng của Timeline space. Tháng đang xem nằm trên URL (?month=YYYY-MM, không có = tháng
// hiện tại theo giờ VN, hoặc tháng của goal đang lọc khi hôm nay nằm ngoài goal), thu phóng ?scale=week|month (không có
// = quý — thang mặc định cũ: trục tháng chia tuần). Lưới vẽ theo giờ máy (khớp timeline-scale.ts).
// THUẦN (không React) → dễ kiểm.

type DateLike = Date | string | null | undefined;

/** "YYYY-MM". */
export type MonthKey = string;
export type TimelineZoom = "week" | "month" | "quarter";
export type DayZoom = Exclude<TimelineZoom, "quarter">;

export const MONTH_PARAM = "month";
export const ZOOM_PARAM = "scale";
export const DEFAULT_ZOOM: TimelineZoom = "quarter";

export const TIMELINE_ZOOMS: readonly { value: TimelineZoom; label: string; title: string }[] = [
  { value: "week", label: "Tuần", title: "Xem theo tuần: 1 tuần vừa khung, chia theo ngày" },
  { value: "month", label: "Tháng", title: "Xem theo tháng: tháng đang chọn vừa khung, chia theo ngày" },
  { value: "quarter", label: "Quý", title: "Xem theo quý: nhiều tháng, mỗi tháng chia theo tuần" },
];

const MONTH_RE = /^(\d{4})-(\d{2})$/;
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
const MS_DAY = 86_400_000;
/** Thanh mặc định khi chỉ có ngày bắt đầu (giống DragBar của space-timeline). */
const DEFAULT_BAR_DAYS = 30;
/** Chặn vòng lặp khi đánh dấu tháng có việc (thanh dài bất thường). */
const MAX_BUSY_MONTHS_PER_BAR = 60;
/** Số ngày vừa 1 khung theo mức thu phóng — 31 để tháng dài nhất vẫn trọn khung. */
const VIEW_DAYS: Record<DayZoom, number> = { week: 7, month: 31 };
/** Bề rộng tối thiểu 1 ngày (màn hẹp → cuộn ngang thay vì nhãn ngày chồng nhau). */
const MIN_DAY_PX: Record<DayZoom, number> = { week: 44, month: 26 };
/** Bề rộng khung tạm khi chưa đo được (render đầu). */
const FALLBACK_VIEWPORT_PX = 1100;
/** Thang dài hơn mức này (≈ 2 năm) → xem theo tuần / tháng chỉ dựng cột ngày trong 1 cửa sổ quanh tháng đang xem. */
const MAX_DAY_ZOOM_DAYS = 2 * 366;
/** Cửa sổ cột ngày khi thang quá dài: số tháng trước / sau tháng đang xem. */
const DAY_ZOOM_WINDOW_MONTHS = 6;

const pad2 = (n: number) => String(n).padStart(2, "0");

// ── Khoá tháng ──

export function monthKey(year: number, month: number): MonthKey {
  return `${String(year).padStart(4, "0")}-${pad2(month)}`;
}

export function monthParts(key: MonthKey): { year: number; month: number } {
  const [year, month] = key.split("-").map(Number);
  return { year, month };
}

/** "2026-10" hợp lệ (năm 2000–2100, tháng 01–12) → giữ nguyên; còn lại → null. */
export function parseMonthParam(raw: string | null | undefined): MonthKey | null {
  const match = raw ? MONTH_RE.exec(raw) : null;
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return year >= MIN_YEAR && year <= MAX_YEAR && month >= 1 && month <= 12 ? monthKey(year, month) : null;
}

export function parseZoomParam(raw: string | null | undefined): TimelineZoom {
  return raw === "week" || raw === "month" ? raw : DEFAULT_ZOOM;
}

/** Năm hiển thị được trên Timeline (cùng khoảng 2000–2100 với ?month=) — ngày gõ nhầm năm (0202, 2206…) không được kéo
 *  giãn thang thời gian ra hàng trăm năm. */
export function isTimelineYear(d: Date): boolean {
  const year = d.getFullYear();
  return year >= MIN_YEAR && year <= MAX_YEAR;
}

/** Cộng `delta` tháng; ra ngoài 2000–2100 → giữ nguyên. */
export function shiftMonth(key: MonthKey, delta: number): MonthKey {
  const { year, month } = monthParts(key);
  const index = year * 12 + (month - 1) + delta;
  const nextYear = Math.floor(index / 12);
  if (nextYear < MIN_YEAR || nextYear > MAX_YEAR) return key;
  return monthKey(nextYear, (index % 12) + 1);
}

/** Tháng hiện tại theo giờ VN (server UTC và trình duyệt cho cùng kết quả). */
export function currentMonthKey(now: Date = new Date()): MonthKey {
  return vnYmd(now).slice(0, 7);
}

/** Tháng (giờ máy) của 1 mốc trên lưới. */
export function monthKeyOfDate(d: Date): MonthKey {
  return monthKey(d.getFullYear(), d.getMonth() + 1);
}

/** "Tháng 10/2026". */
export function monthTitle(key: MonthKey): string {
  const { year, month } = monthParts(key);
  return `Tháng ${month}/${year}`;
}

/** 00:00 giờ máy ngày 1 của tháng. */
export function monthStartDate(key: MonthKey): Date {
  const { year, month } = monthParts(key);
  return new Date(year, month - 1, 1);
}

/** 00:00 giờ máy ngày 1 của tháng SAU (mốc cuối, không tính). */
export function monthEndDate(key: MonthKey): Date {
  const { year, month } = monthParts(key);
  return new Date(year, month, 1);
}

// ── Ngày trên lưới ──

/** 00:00 giờ máy của ngày chứa mốc. */
export function localDayStart(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/**
 * Ngày lịch "YYYY-MM-DD" của 1 mốc trên lưới: làm tròn về 00:00 giờ máy GẦN NHẤT — khớp cách lưới đặt vị trí (diffDays
 * làm tròn). Cột @db.Date về client là 00:00 UTC (= 07:00 giờ VN) → vẫn đúng ngày; mốc snap tuần / thanh chưa có ngày là
 * 00:00 giờ máy. Gửi chuỗi này cho server (new Date("YYYY-MM-DD") = 00:00 UTC = đúng ngày @db.Date) — KHÔNG gửi
 * toISOString() của 00:00 giờ VN (= 17:00 UTC hôm trước → lưu lùi 1 ngày).
 */
export function gridDayYmd(d: Date): string {
  const midnight = localDayStart(d);
  const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  const day = d.getTime() - midnight.getTime() < next.getTime() - d.getTime() ? midnight : next;
  return `${String(day.getFullYear()).padStart(4, "0")}-${pad2(day.getMonth() + 1)}-${pad2(day.getDate())}`;
}

/** Ô tuần đã snap [Thứ Hai, Thứ Hai tuần sau) → ngày bắt đầu + ngày kết thúc TÍNH CẢ (Chủ Nhật), dạng "YYYY-MM-DD". */
export function snappedRangeYmd(range: { start: Date; end: Date }): { start: string; end: string } {
  const lastDay = new Date(range.end.getFullYear(), range.end.getMonth(), range.end.getDate() - 1);
  return { start: gridDayYmd(range.start), end: gridDayYmd(lastDay) };
}

// ── URL ──

/** Chuỗi query mới: giữ tham số khác (goal…); month null → bỏ ?month=, zoom mặc định → bỏ ?scale=. "" khi không còn gì. */
export function timelineMonthSearch(
  currentSearch: string,
  patch: { month?: MonthKey | null; zoom?: TimelineZoom },
): string {
  const params = new URLSearchParams(currentSearch);
  if (patch.month !== undefined) {
    if (patch.month) params.set(MONTH_PARAM, patch.month);
    else params.delete(MONTH_PARAM);
  }
  if (patch.zoom !== undefined) {
    if (patch.zoom === DEFAULT_ZOOM) params.delete(ZOOM_PARAM);
    else params.set(ZOOM_PARAM, patch.zoom);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

// ── Tháng mặc định ──

function toDate(v: DateLike): Date | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Tháng (lịch VN) của ngày goal (@db.Date = 00:00 UTC của ngày VN). */
function vnMonthOf(v: DateLike): MonthKey | null {
  const d = toDate(v);
  return d ? vnYmd(d).slice(0, 7) : null;
}

/**
 * Tháng mở sẵn khi URL không có ?month=: tháng hiện tại; đang lọc 1 goal mà hôm nay nằm ngoài goal → tháng bắt đầu
 * (goal tương lai) / tháng mục tiêu (goal đã qua) — để vừa mở là thấy kế hoạch của goal.
 */
export function defaultTimelineMonth(goal: { startDate: DateLike; endDate: DateLike } | null | undefined, current: MonthKey): MonthKey {
  if (!goal) return current;
  // Ngày goal ngoài 2000–2100 (gõ nhầm năm) bị bỏ qua: mở vào tháng đó thì ‹ › / bộ chọn tháng không điều hướng nổi.
  const start = parseMonthParam(vnMonthOf(goal.startDate));
  const end = parseMonthParam(vnMonthOf(goal.endDate));
  if (start && current < start) return start;
  if (end && current > end) return end;
  return current;
}

/** Mốc cuộn tới (mép trái vùng thời gian): đầu tháng; xem theo tuần ở tháng hiện tại → Thứ Hai tuần này. */
export function monthScrollAnchor(key: MonthKey, zoom: TimelineZoom, current: MonthKey, now: Date = new Date()): Date {
  if (zoom !== "week" || key !== current) return monthStartDate(key);
  const today = localDayStart(now);
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
}

// ── Thang thời gian ──

/** Thang [timelineStart, timelineEnd): mốc tháng = đầu thang + mỗi ngày 1 sau đó. */
function scaleBetween(timelineStart: Date, timelineEnd: Date): TimelineScale {
  const months: Date[] = [timelineStart];
  let m = new Date(timelineStart.getFullYear(), timelineStart.getMonth() + 1, 1);
  while (m < timelineEnd) {
    months.push(m);
    m = new Date(m.getFullYear(), m.getMonth() + 1, 1);
  }
  return { timelineStart, timelineEnd, months, totalDays: diffDays(timelineStart, timelineEnd) };
}

/** Thang đã phủ [from, to) → trả nguyên object; thiếu → nới ra (mốc tháng = đầu thang + mỗi ngày 1). */
export function scaleCovering(scale: TimelineScale, from: Date, to: Date): TimelineScale {
  if (from >= scale.timelineStart && to <= scale.timelineEnd) return scale;
  return scaleBetween(from < scale.timelineStart ? from : scale.timelineStart, to > scale.timelineEnd ? to : scale.timelineEnd);
}

/**
 * Thang cho xem theo tuần / tháng (mỗi ngày 1 cột DOM): thang ≤ ~2 năm giữ nguyên object; dài hơn (dữ liệu trải nhiều
 * năm) → chỉ giữ cửa sổ ±6 tháng quanh tháng đang xem (cắt theo thang, luôn chứa trọn tháng đó) để số cột ngày có giới
 * hạn — ‹ › / bộ chọn tháng dời cửa sổ theo. Thanh nằm ngoài cửa sổ bị kẹp ở mép (barPosition).
 */
export function dayZoomScale(scale: TimelineScale, month: MonthKey): TimelineScale {
  if (scale.totalDays <= MAX_DAY_ZOOM_DAYS) return scale;
  const { year, month: m } = monthParts(month);
  const windowStart = new Date(year, m - 1 - DAY_ZOOM_WINDOW_MONTHS, 1);
  const windowEnd = new Date(year, m + DAY_ZOOM_WINDOW_MONTHS, 1);
  const from = monthStartDate(month);
  const to = monthEndDate(month);
  const clippedStart = windowStart > scale.timelineStart ? windowStart : scale.timelineStart;
  const clippedEnd = windowEnd < scale.timelineEnd ? windowEnd : scale.timelineEnd;
  return scaleBetween(clippedStart < from ? clippedStart : from, clippedEnd > to ? clippedEnd : to);
}

/** Tháng [from, to) có giao thang hiện tại không (không → không cuộn / không tô dải). */
export function rangeInScale(from: Date, to: Date, scale: TimelineScale): boolean {
  return to > scale.timelineStart && from < scale.timelineEnd;
}

/**
 * Bề rộng tối thiểu (px) khi xem theo tuần / tháng: 1 tuần (7 ngày) / 1 tháng (31 ngày) vừa phần nhìn thấy của vùng
 * thời gian. `viewportW` null (chưa đo khung) → tạm tính theo khung desktop.
 */
export function dayZoomMinWidth(zoom: DayZoom, scale: TimelineScale, viewportW: number | null, leftW: number): number {
  const visibleArea = Math.max(0, (viewportW ?? FALLBACK_VIEWPORT_PX) - leftW);
  const dayPx = Math.max(MIN_DAY_PX[zoom], visibleArea / VIEW_DAYS[zoom]);
  return Math.ceil(leftW + scale.totalDays * dayPx);
}

/** Mọi ngày (00:00 giờ máy) của thang — cột ngày khi xem theo tuần / tháng (thang đã qua dayZoomScale → có giới hạn). */
export function scaleDays(scale: TimelineScale): Date[] {
  const s = scale.timelineStart;
  return Array.from({ length: Math.max(0, scale.totalDays) }, (_, i) => new Date(s.getFullYear(), s.getMonth(), s.getDate() + i));
}

// ── Thanh của epic / việc (khớp cách space-timeline vẽ) ──

export interface DateSpan {
  start: Date;
  end: Date;
}

/** Khoảng từ ngày sớm → ngày muộn (thanh "ngược" — bắt đầu sau kết thúc — vẫn phủ cả 2 ngày). */
function orderedSpan(a: Date, b: Date): DateSpan {
  return a <= b ? { start: a, end: b } : { start: b, end: a };
}

/** Thanh epic: bắt đầu (không có → ngày kết thúc) → kết thúc (không có → +30 ngày). Epic chưa có ngày → null. */
export function epicSpan(epic: { startDate: DateLike; endDate: DateLike }): DateSpan | null {
  const end = toDate(epic.endDate);
  const start = toDate(epic.startDate) ?? end;
  if (!start) return null;
  // updateEpic không ép bắt đầu ≤ kết thúc → thanh ngược vẫn tính cả 2 đầu.
  return orderedSpan(start, end ?? new Date(start.getTime() + DEFAULT_BAR_DAYS * MS_DAY));
}

interface SpanItem {
  deadline: DateLike;
  sprintId: string | null;
  createdAt: DateLike;
}

type SprintDatesById = ReadonlyMap<string, { startDate: DateLike; endDate: DateLike }>;

/**
 * Đầu / cuối thanh 1 việc ở chế độ xem thường (CHƯA sắp xếp — `end` là mốc kéo-thả đổi hạn): đầu sprint (không sprint →
 * 00:00 ngày tạo: ngày tạo là thời điểm thật, tạo buổi chiều vẫn thuộc đúng ngày đó) → hạn (không hạn → hết sprint).
 * null: việc không có hạn lẫn sprint (không có thanh).
 */
export function itemBarDates(item: SpanItem, sprintById: SprintDatesById): { start: Date | null; end: Date | null } | null {
  if (!item.deadline && !item.sprintId) return null;
  const sprint = item.sprintId ? sprintById.get(item.sprintId) : undefined;
  const end = toDate(item.deadline) ?? toDate(sprint?.endDate);
  const created = toDate(item.createdAt);
  const start = (sprint ? toDate(sprint.startDate) : created && localDayStart(created)) ?? end;
  return { start, end };
}

/**
 * Thanh 1 việc. Mặc định: itemBarDates (không có cuối → +30 ngày); hạn trước ngày tạo / trước đầu sprint (việc quá hạn mang
 * sang sprint sau) → thanh ngược, lấy từ ngày sớm → ngày muộn. Xem theo goal (`plan`): sprint → thanh đầu sprint → hạn;
 * chỉ hạn → mốc 1 ngày; chưa lên lịch → null.
 */
export function itemSpan(item: SpanItem, sprintById: SprintDatesById, plan: boolean): DateSpan | null {
  if (plan) {
    const sprint = item.sprintId ? sprintById.get(item.sprintId) : undefined;
    const deadline = toDate(item.deadline);
    const sprintStart = toDate(sprint?.startDate);
    const end = deadline ?? toDate(sprint?.endDate);
    if (sprintStart && end) return { start: sprintStart <= end ? sprintStart : end, end };
    return deadline ? { start: deadline, end: deadline } : null;
  }
  const bar = itemBarDates(item, sprintById);
  if (!bar?.start) return null;
  return orderedSpan(bar.start, bar.end ?? new Date(bar.start.getTime() + DEFAULT_BAR_DAYS * MS_DAY));
}

/** Thanh có giao tháng [from, to) không. */
export function spanIntersects(span: DateSpan | null, from: Date, to: Date): boolean {
  return !!span && span.start < to && span.end >= from;
}

/** Các tháng có ít nhất 1 thanh đi qua — chấm "có kế hoạch" trong bộ chọn tháng. */
export function busyMonthKeys(spans: Iterable<DateSpan | null>): Set<MonthKey> {
  const out = new Set<MonthKey>();
  for (const span of spans) {
    if (!span) continue;
    const last = monthKeyOfDate(span.end < span.start ? span.start : span.end);
    let key = monthKeyOfDate(span.start);
    for (let i = 0; i < MAX_BUSY_MONTHS_PER_BAR && key <= last; i++) {
      out.add(key);
      const next = shiftMonth(key, 1);
      if (next === key) break;
      key = next;
    }
  }
  return out;
}
