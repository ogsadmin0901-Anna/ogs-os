import {
  addDays,
  blockSpan,
  dayOfWeek,
  formatDayMonth,
  formatMinutes,
  vnInstant,
  vnMinuteOfDay,
  vnYmd,
  VN_WEEKDAY_SHORT,
  type Ymd,
} from "@/lib/calendar-time";

// Ca live (OGS-64) — THUẦN, có test (live-shift-model.test.ts). Ca live = sự kiện Lịch (TimeBlock) có cờ isLiveShift + gắn việc;
// người được giao = người làm của sự kiện (TimeBlock.userId). Khung check-in: từ CHECK_IN_LEAD_MINUTES phút trước giờ bắt đầu tới
// hết ca, mỗi người 1 lần / ca (PO chốt Q4). Đổi luật khung giờ → chỉ sửa file này. Giờ hiển thị theo giờ VN (calendar-time.ts).

/** Mở check-in trước giờ bắt đầu ngần này phút. */
export const CHECK_IN_LEAD_MINUTES = 30;
/** Ghi chú check-in tối đa (cột VarChar(500)). */
export const LIVE_SHIFT_NOTE_MAX = 500;
/** Danh sách "Ca live của tôi": ca hôm nay + ca trong ngần này ngày tới. */
export const LIVE_SHIFT_AHEAD_DAYS = 7;
/** Trần số ca trả về 1 lần. */
export const LIVE_SHIFT_LIST_CAP = 100;

const MINUTE_MS = 60_000;

/** Câu báo khi ca bị xoá / bỏ đánh dấu ca live / gỡ việc trong lúc đang mở màn. */
export const LIVE_SHIFT_GONE = "Ca không còn — danh sách đã được tải lại";
/** Gọi check-in ca của người khác. */
export const LIVE_SHIFT_NOT_YOURS = "Bạn chỉ check-in được ca live của chính mình";
/** Bật "Ca live" cho sự kiện chưa gắn việc. */
export const LIVE_SHIFT_NEEDS_WORK = "Ca live phải gắn công việc — chọn công việc liên quan trước khi đánh dấu";

/**
 * Trạng thái của ca với người được giao: Chưa tới giờ → Có thể check-in → Đã check-in, hoặc → Hết ca (chưa check-in).
 * Nút Check-in chỉ bật ở "open".
 */
export type LiveShiftPhase = "upcoming" | "open" | "checked-in" | "ended";

export const LIVE_SHIFT_PHASE_LABEL: Record<LiveShiftPhase, string> = {
  upcoming: "Chưa tới giờ",
  open: "Có thể check-in",
  "checked-in": "Đã check-in",
  ended: "Hết ca",
};

export interface ShiftTimes {
  startAt: Date;
  endAt: Date;
}

/** Lúc mở check-in = giờ bắt đầu − 30 phút. */
export function checkInOpensAt(startAt: Date): Date {
  return new Date(startAt.getTime() - CHECK_IN_LEAD_MINUTES * MINUTE_MS);
}

/** Đang trong khung check-in: [bắt đầu − 30 phút, hết ca]. */
export function isInCheckInWindow(shift: ShiftTimes, now: Date): boolean {
  const t = now.getTime();
  return t >= checkInOpensAt(shift.startAt).getTime() && t <= shift.endAt.getTime();
}

export function liveShiftPhase(shift: ShiftTimes & { checkedInAt: Date | null }, now: Date): LiveShiftPhase {
  if (shift.checkedInAt) return "checked-in";
  if (now.getTime() > shift.endAt.getTime()) return "ended";
  return isInCheckInWindow(shift, now) ? "open" : "upcoming";
}

/** "09:30" (cùng ngày với `now`) · "09:30 ngày 12/12" (khác ngày) — giờ VN. */
function clockText(at: Date, now: Date): string {
  const time = formatMinutes(vnMinuteOfDay(at));
  return vnYmd(at) === vnYmd(now) ? time : `${time} ngày ${formatDayMonth(vnYmd(at))}`;
}

/** Lý do server từ chối check-in theo giờ (null = đang trong khung). */
export function checkInDenial(shift: ShiftTimes, now: Date): string | null {
  if (now.getTime() < checkInOpensAt(shift.startAt).getTime()) {
    return `Chưa tới giờ check-in — mở từ ${clockText(checkInOpensAt(shift.startAt), now)} (${CHECK_IN_LEAD_MINUTES} phút trước giờ bắt đầu)`;
  }
  if (now.getTime() > shift.endAt.getTime()) {
    return `Ca đã kết thúc lúc ${clockText(shift.endAt, now)} — không check-in được nữa`;
  }
  return null;
}

/** Khoảng đọc danh sách: ca kết thúc từ 00:00 hôm nay (giờ VN) và bắt đầu trước 00:00 ngày thứ LIVE_SHIFT_AHEAD_DAYS + 1. */
export function liveShiftListRange(today: Ymd): { from: Date; to: Date } {
  return { from: vnInstant(today, 0), to: vnInstant(addDays(today, LIVE_SHIFT_AHEAD_DAYS + 1), 0) };
}

/** Ngày của ca: "Hôm nay" · "Mai" · "T5 30/10". */
export function shiftDayText(day: Ymd, today: Ymd): string {
  if (day === today) return "Hôm nay";
  if (day === addDays(today, 1)) return "Mai";
  return `${VN_WEEKDAY_SHORT[dayOfWeek(day)]} ${formatDayMonth(day)}`;
}

/** "Hôm nay · 19:00–22:00" (giờ VN). */
export function shiftTimeText(shift: ShiftTimes, today: Ymd): string {
  const { day, startMin, endMin } = blockSpan(shift.startAt, shift.endAt);
  return `${shiftDayText(day, today)} · ${formatMinutes(startMin)}–${formatMinutes(endMin)}`;
}

/** "Đã check-in lúc 18:42" (giờ VN). */
export function checkedInText(checkedInAt: Date): string {
  return `Đã check-in lúc ${formatMinutes(vnMinuteOfDay(checkedInAt))}`;
}

/** Ghi chú check-in: cắt khoảng trắng; rỗng → null. */
export function normalizeCheckInNote(note: string | null | undefined): string | null {
  const trimmed = (note ?? "").trim();
  return trimmed ? trimmed : null;
}

/**
 * Cờ "Ca live" sau khi lưu sự kiện. requested: true / false = người sửa chọn · undefined = không đổi. hasWork = sự kiện (sau khi
 * sửa) còn gắn việc. Bật mà không gắn việc → lỗi; gỡ việc khỏi ca live → tự tắt.
 */
export function resolveLiveShiftFlag(
  requested: boolean | undefined,
  current: boolean,
  hasWork: boolean,
): { value: boolean; error: null } | { value: null; error: string } {
  if (requested === true && !hasWork) return { value: null, error: LIVE_SHIFT_NEEDS_WORK };
  const value = requested ?? current;
  return { value: value && hasWork, error: null };
}

/** Nhóm danh sách: ca hôm nay (kể cả đã qua) / ca sắp tới — theo giờ bắt đầu. */
export function groupShiftsByDay<T extends { startAt: string }>(shifts: readonly T[], today: Ymd): { today: T[]; upcoming: T[] } {
  const sorted = [...shifts].sort((a, b) => a.startAt.localeCompare(b.startAt));
  return {
    today: sorted.filter((s) => vnYmd(new Date(s.startAt)) <= today),
    upcoming: sorted.filter((s) => vnYmd(new Date(s.startAt)) > today),
  };
}
