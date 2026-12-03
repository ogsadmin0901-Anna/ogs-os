// Màu riêng của 1 khối lịch (như "màu sự kiện" của Google Calendar) — người tạo / sửa tự chọn; null = màu mặc định của
// lịch (xanh dương). Dùng chung cho validate (server) và bảng màu (src/components/spaces/calendar/calendar-colors.ts).

export const CALENDAR_EVENT_COLORS = [
  "blue",
  "emerald",
  "violet",
  "rose",
  "cyan",
  "orange",
  "fuchsia",
  "teal",
  "indigo",
  "pink",
  "lime",
  "slate",
] as const;

export type CalendarEventColor = (typeof CALENDAR_EVENT_COLORS)[number];

export const DEFAULT_EVENT_COLOR: CalendarEventColor = "blue";

export const CALENDAR_EVENT_COLOR_LABELS: Record<CalendarEventColor, string> = {
  blue: "Xanh dương",
  emerald: "Xanh lá",
  violet: "Tím",
  rose: "Đỏ",
  cyan: "Xanh lơ",
  orange: "Cam",
  fuchsia: "Tím hồng",
  teal: "Xanh ngọc",
  indigo: "Chàm",
  pink: "Hồng",
  lime: "Xanh nõn chuối",
  slate: "Xám",
};

export function isCalendarEventColor(value: unknown): value is CalendarEventColor {
  return typeof value === "string" && (CALENDAR_EVENT_COLORS as readonly string[]).includes(value);
}
