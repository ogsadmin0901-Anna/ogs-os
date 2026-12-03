import { CALENDAR_EVENT_COLORS, isCalendarEventColor, type CalendarEventColor } from "@/lib/calendar-event-colors";

// Màu đánh dấu của việc trên Calendar (dải màu bên trái chip hạn chót / khối lịch — owner 2026-11-02): mỗi US / việc
// một màu để nhìn ra khối nào thuộc việc nào; subtask mặc định theo màu việc cha. Người xem tự đổi màu từng việc —
// RIÊNG người đó, nhớ trên máy (localStorage theo tài khoản — src/components/spaces/calendar/calendar-task-colors.tsx),
// không thêm bảng DB. THUẦN (client + server).

/** Màu người xem đã chọn, theo itemKey ("w:<workItemId>" | "s:<subtaskId>"). Thiếu khoá = màu mặc định. */
export type TaskColorMap = Readonly<Record<string, CalendarEventColor>>;

export const EMPTY_TASK_COLORS: TaskColorMap = {};

/** Màu mặc định của việc: các màu có sắc (bỏ xám). */
const DEFAULT_CHOICES = CALENDAR_EVENT_COLORS.filter((color) => color !== "slate");

/** Băm chuỗi ổn định (FNV-1a 32-bit) — cùng id luôn cùng màu ở server lẫn client. */
export function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Đọc map màu đã lưu (JSON): bỏ khoá / màu lạ, giữ tối đa `limit` mục mới nhất. */
export function parseTaskColors(raw: string | null, limit = TASK_COLORS_MAX): TaskColorMap {
  if (!raw) return EMPTY_TASK_COLORS;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return EMPTY_TASK_COLORS;
    const entries = Object.entries(parsed).filter(
      (entry): entry is [string, CalendarEventColor] => /^[ws]:.{1,40}$/.test(entry[0]) && isCalendarEventColor(entry[1]),
    );
    return Object.fromEntries(entries.slice(-limit));
  } catch {
    return EMPTY_TASK_COLORS;
  }
}

/** Số việc tối đa nhớ màu riêng trên 1 máy (cũ nhất bị bỏ trước). */
export const TASK_COLORS_MAX = 500;

export function taskColorKey(task: { kind: "item" | "subtask"; id: string }): string {
  return `${task.kind === "subtask" ? "s" : "w"}:${task.id}`;
}

export function defaultTaskColor(workItemId: string): CalendarEventColor {
  return DEFAULT_CHOICES[hashString(workItemId) % DEFAULT_CHOICES.length];
}

/** Màu đánh dấu: subtask → màu riêng của subtask, không thì theo việc cha; việc → màu đã chọn, không thì mặc định. */
export function taskMarkerColor(colors: TaskColorMap, workItemId: string, subtaskId?: string | null): CalendarEventColor {
  const own = subtaskId ? colors[`s:${subtaskId}`] : undefined;
  return own ?? colors[`w:${workItemId}`] ?? defaultTaskColor(workItemId);
}
