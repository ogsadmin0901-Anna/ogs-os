import {
  DEFAULT_BLOCK_MINUTES,
  MINUTES_PER_DAY,
  addDays,
  blockSpan,
  clampNumber,
  dayOfWeek,
  type Ymd,
} from "@/lib/calendar-time";
import type { CalendarChecklistItem, CalendarDeadline, CalendarDeadlineSubtask, CalendarTask, TimeBlockItem } from "@/lib/time-block-types";
import { actionErrorMessage } from "@/lib/action-error";
import { inRange, type DayRange } from "@/lib/calendar-month";

// Hằng số + hàm tiện ích dùng chung của lịch tuần (tab Calendar của space).

/** Chiều cao 1 giờ trên lưới (px). */
export const HOUR_HEIGHT = 48;
/** Chiều cao tối thiểu của 1 block khi vẽ (px) — block 15 phút vẫn bấm được. */
export const MIN_BLOCK_PX = 20;
/** Thời lượng tương ứng MIN_BLOCK_PX — dùng khi xét chồng giờ để chữ không đè nhau. */
export const MIN_BLOCK_VISUAL_MINUTES = Math.ceil((MIN_BLOCK_PX / HOUR_HEIGHT) * 60);
/** Di chuyển chuột dưới ngưỡng này (px) = bấm, không phải kéo. */
export const DRAG_THRESHOLD_PX = 4;
/** Cột giờ bên trái (px) — đủ chỗ cho nhãn "Hạn chót" 1 dòng. */
export const GUTTER_WIDTH = 60;
/**
 * Mép phải của cột giờ dính trái (sticky) khi lưới cuộn ngang: vạch 1px trùng đúng viền trái cột ngày đầu
 * (không cuộn → không thành vạch đôi; cuộn → nội dung trượt dưới cột giờ vẫn có mép rõ).
 */
export const GUTTER_EDGE_CLASS = "shadow-[1px_0_0_0_var(--color-slate-200)]";
/** Bề rộng tối thiểu 1 cột ngày khi màn hình < 768px (lưới cuộn ngang trong khung). */
export const MOBILE_DAY_MIN_WIDTH = 110;
/** Giờ cuộn tới khi mở trang. */
export const DEFAULT_SCROLL_MINUTES = 7 * 60;
/** Bấm 1 ô trống → khối bắt đầu ở đầu ô nửa giờ chứa điểm bấm. */
export const CLICK_SLOT_MINUTES = 30;
/** Kéo việc vào lịch: thời lượng = ước lượng, kẹp trong khoảng này. */
export const TASK_MIN_MINUTES = 30;
export const TASK_MAX_MINUTES = 240;
/** Nhãn múi giờ ở góc trên cột giờ (như Google Calendar) — lịch luôn tính theo giờ VN. */
export const TIMEZONE_LABEL = "GMT+07";
/** Tên thứ in hoa nhỏ trên đầu cột ngày: "THỨ 2" … "THỨ 7", "CN". */
export const WEEKDAY_CAPS = ["CN", "THỨ 2", "THỨ 3", "THỨ 4", "THỨ 5", "THỨ 6", "THỨ 7"] as const;
/** Viền trái của 1 cột ngày: ngày sprint đổi (bắt đầu / kết thúc giữa tuần) → vạch tím đậm hơn. */
export function dayColumnBorder(sprintBoundary: boolean): string {
  return sprintBoundary ? "border-l-2 border-l-violet-500" : "border-l border-slate-200";
}

/** Tên thứ ngắn (mini lịch), T2 trước. */
export const WEEKDAY_HEADERS_MON_FIRST = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"] as const;
/** Như trên — giao diện tiếng Anh (OGS-130). */
export const WEEKDAY_HEADERS_MON_FIRST_EN = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"] as const;
/** Kiểu dữ liệu kéo-thả việc từ panel vào lưới. */
export const TASK_DRAG_MIME = "application/x-arena-calendar-task";

/** Đường kẻ giờ (đậm) + nửa giờ (nhạt) — vẽ bằng nền, không thêm phần tử DOM. */
export const GRID_LINES_STYLE = {
  backgroundImage:
    "linear-gradient(to bottom, rgb(226 232 240) 1px, transparent 1px), linear-gradient(to bottom, rgb(241 245 249) 1px, transparent 1px)",
  backgroundSize: `100% ${HOUR_HEIGHT}px, 100% ${HOUR_HEIGHT / 2}px`,
} as const;

export function minutesToPx(minutes: number): number {
  return (minutes / 60) * HOUR_HEIGHT;
}

export function pxToMinutes(px: number): number {
  return (px / HOUR_HEIGHT) * 60;
}

/** Chiều cao vẽ của block (px): theo thời lượng, chừa 2px khe dưới, tối thiểu MIN_BLOCK_PX. */
export function blockHeightPx(durationMin: number): number {
  return Math.max(MIN_BLOCK_PX, minutesToPx(durationMin) - 2);
}

export function isWeekend(ymd: Ymd): boolean {
  const dow = dayOfWeek(ymd);
  return dow === 0 || dow === 6;
}

/** 7 ngày hiển thị của tuần (luôn đủ T2 → CN). */
export function visibleDays(weekStart: Ymd): Ymd[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

/** Vị trí 1 block trên lưới (ngày + phút) theo giờ VN. */
export interface BlockPlacement {
  block: TimeBlockItem;
  day: Ymd;
  startMin: number;
  endMin: number;
}

export function placeBlock(block: TimeBlockItem): BlockPlacement {
  const span = blockSpan(new Date(block.startAt), new Date(block.endAt));
  return { block, day: span.day, startMin: span.startMin, endMin: Math.min(span.endMin, MINUTES_PER_DAY) };
}

/** Gom block theo ngày — mảng mới mỗi lần, không sửa đầu vào. */
export function groupBlocksByDay(blocks: readonly TimeBlockItem[]): Map<Ymd, BlockPlacement[]> {
  const groups = new Map<Ymd, BlockPlacement[]>();
  for (const block of blocks) {
    const placement = placeBlock(block);
    groups.set(placement.day, [...(groups.get(placement.day) ?? []), placement]);
  }
  return groups;
}

/** Sự kiện có hiện không: nằm trong khoảng ngày đang xem (server chỉ trả sự kiện của mình + được mời). */
export function isBlockVisible(block: TimeBlockItem, range: DayRange): boolean {
  return inRange(placeBlock(block).day, range);
}

/** Hạn chót hiện khi nằm trong khoảng ngày đang xem (server chỉ trả việc giao cho người xem). */
export function isDeadlineVisible(item: CalendarDeadline, range: DayRange): boolean {
  return inRange(item.deadline, range);
}

/** Link trang chi tiết công việc (theo space của việc) — việc không thuộc space nào → null. */
export function workItemHref(spaceId: string | null | undefined, workItemId: string): string | null {
  return spaceId ? `/spaces/${spaceId}/work-items/${workItemId}` : null;
}

/** Thời lượng khi kéo 1 việc vào lịch: ước lượng (giờ) kẹp 30–240 phút, không có → 60 phút. */
export function taskDurationMinutes(estimateHours: number | null): number {
  if (estimateHours === null || !Number.isFinite(estimateHours) || estimateHours <= 0) return DEFAULT_BLOCK_MINUTES;
  return clampNumber(Math.round(estimateHours * 60), TASK_MIN_MINUTES, TASK_MAX_MINUTES);
}

/** Đặt khoảng [start, start + duration] vào trong ngày (kết thúc muộn nhất 24:00). */
export function fitRange(startMin: number, durationMin: number): { startMin: number; endMin: number } {
  const start = clampNumber(startMin, 0, MINUTES_PER_DAY - durationMin);
  return { startMin: start, endMin: start + durationMin };
}

export function errorMessage(err: unknown, fallback: string): string {
  return actionErrorMessage(err, fallback);
}

/** Chip hạn chót → "việc" như panel Việc cần làm, để kéo thả xuống lưới tạo khối (cùng luồng onDropTask). */
export function deadlineAsTask(item: CalendarDeadline): CalendarTask {
  return {
    id: item.id,
    key: item.key,
    title: item.title,
    status: item.status,
    type: item.type,
    assignee: item.assignee,
    estimate: item.estimate,
    deadline: item.deadline,
    scheduledMinutes: 0,
    spentMinutes: 0,
    upcomingMinutes: 0,
    checklist: null,
    kind: item.kind ?? "item",
    parent: item.parent ?? null,
  };
}

/** 1 subtask trong checklist của popup việc → "việc" để kéo xuống lưới / bấm Xếp lịch (cùng luồng onDropTask / openCreate). */
export function checklistAsTask(item: CalendarChecklistItem, parent: { id: string; key: string | null; title: string }): CalendarTask {
  return {
    id: item.id,
    key: item.key,
    title: item.title,
    status: item.status,
    type: null,
    assignee: item.assignee,
    estimate: item.estimate,
    deadline: null,
    scheduledMinutes: 0,
    spentMinutes: 0,
    upcomingMinutes: 0,
    checklist: null,
    kind: "subtask",
    parent,
  };
}

/** Bắt đầu kéo 1 việc xuống lưới lịch: payload giống panel "Việc cần làm" (calendar-week-grid nhận TASK_DRAG_MIME). */
export function setTaskDragData(e: { dataTransfer: DataTransfer }, task: Pick<CalendarTask, "id" | "key" | "title">): void {
  e.dataTransfer.setData(TASK_DRAG_MIME, task.id);
  e.dataTransfer.setData("text/plain", task.key ? `${task.key} ${task.title}` : task.title);
  e.dataTransfer.effectAllowed = "copy";
}

/** Subtask hiện dưới chip của việc cha → "chip" subtask (mở popup / kéo xuống lưới dùng chung luồng của chip hạn chót). */
export function subtaskAsDeadline(parent: CalendarDeadline, sub: CalendarDeadlineSubtask): CalendarDeadline {
  return {
    id: sub.id,
    key: sub.key,
    title: sub.title,
    status: sub.status,
    type: null,
    deadline: parent.deadline,
    assignee: sub.assignee,
    spaceId: parent.spaceId,
    kind: "subtask",
    parent: { id: parent.id, key: parent.key, title: parent.title },
    epic: parent.epic,
    progress: sub.progress,
    estimate: sub.estimate,
  };
}
