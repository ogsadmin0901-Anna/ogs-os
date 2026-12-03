import { addDays, vnInstant } from "@/lib/calendar-time";
import type { CalendarDeadline, CalendarRangeData, TimeBlockItem } from "@/lib/time-block-types";

// Lịch của tôi cho Ogs OS App (EXC-1467) — chuyển dữ liệu Calendar cá nhân của Web (loadCalendarRange, src/lib/time-block-queries.ts)
// thành danh sách mục phẳng cho app. THUẦN — test: calendar-model.test.ts. App phải khớp kiểu ở
// arena-os-app/src/features/calendar/types.ts. Giờ trả dạng ISO (UTC); app tự hiển thị theo giờ VN như Web.

export type MobileCalendarKind = "event" | "invite" | "deadline";

export interface MobileCalendarItem {
  /** Duy nhất trong danh sách: "block:<id>" (sự kiện / lời mời) · "item:<id>" / "subtask:<id>" (hạn chót). */
  id: string;
  /** event = sự kiện trên lịch của tôi · invite = sự kiện của người khác mời tôi tham gia · deadline = hạn chót việc giao cho tôi. */
  kind: MobileCalendarKind;
  title: string;
  /** ISO instant. Hạn chót: 00:00 giờ VN của ngày hạn. */
  start: string;
  /** ISO instant. Hạn chót: 00:00 giờ VN hôm sau. */
  end: string;
  /** Mục cả ngày (hạn chót). */
  allDay: boolean;
  /** Space của việc gắn kèm / của hạn chót; null = sự kiện riêng (hoặc space tôi không vào được). */
  spaceName: string | null;
  /** Mã việc "APP-12" — hạn chót, hoặc sự kiện gắn việc (ưu tiên subtask). */
  workItemKey: string | null;
  /** Ghi chú của sự kiện (Web: "Ghi chú"). */
  description: string | null;
  /** Link Google Meet của sự kiện (Web không có ô địa điểm). */
  meetUrl: string | null;
  /** Lời mời: chủ lịch của sự kiện (người mời). */
  organizerName: string | null;
  /** Hạn chót của subtask: tên việc cha. */
  parentTitle: string | null;
  /** Hạn chót: việc đã xong (Web gạch ngang). */
  done: boolean;
  /**
   * Việc gắn với mục (thêm 2026-11-28) — app mở khối cập nhật tiến độ qua `/calendar/tasks/<kind>/<id>` như popup khối
   * trên Calendar của Web. Sự kiện: subtask đang làm (ưu tiên) hoặc work item; sự kiện riêng / việc bị ẩn ("Bận") → null.
   * Hạn chót: chính việc / subtask đó. App cũ bỏ qua được.
   */
  task: MobileCalendarTaskRef | null;
}

export interface MobileCalendarTaskRef {
  kind: "item" | "subtask";
  id: string;
}

function blockTask(block: TimeBlockItem): MobileCalendarTaskRef | null {
  if (block.subtask) return { kind: "subtask", id: block.subtask.id };
  if (block.workItem) return { kind: "item", id: block.workItem.id };
  return null;
}

export interface MobileCalendarRange {
  from: string;
  to: string;
  items: MobileCalendarItem[];
}

/** Tên space theo id — chỉ các space người xem vào được (space khác → null, không lộ tên). */
export type SpaceNames = ReadonlyMap<string, string>;

const spaceName = (spaceId: string | null, names: SpaceNames): string | null => (spaceId ? (names.get(spaceId) ?? null) : null);

export function blockToMobile(block: TimeBlockItem, meId: string, names: SpaceNames): MobileCalendarItem {
  const invite = block.user.id !== meId;
  return {
    id: `block:${block.id}`,
    kind: invite ? "invite" : "event",
    title: block.title,
    start: block.startAt,
    end: block.endAt,
    allDay: false,
    spaceName: spaceName(block.spaceId, names),
    workItemKey: block.subtask?.key ?? block.workItem?.key ?? null,
    description: block.notes?.trim() || null,
    meetUrl: block.meetUrl ?? null,
    organizerName: invite ? block.user.name : null,
    parentTitle: null,
    done: false,
    task: blockTask(block),
  };
}

export function deadlineToMobile(deadline: CalendarDeadline, names: SpaceNames): MobileCalendarItem {
  const kind = deadline.kind ?? "item";
  return {
    id: `${kind}:${deadline.id}`,
    kind: "deadline",
    title: deadline.title,
    start: vnInstant(deadline.deadline, 0).toISOString(),
    end: vnInstant(addDays(deadline.deadline, 1), 0).toISOString(),
    allDay: true,
    spaceName: spaceName(deadline.spaceId, names),
    workItemKey: deadline.key,
    description: null,
    meetUrl: null,
    organizerName: null,
    parentTitle: deadline.parent?.title ?? null,
    done: deadline.status === "DONE",
    task: { kind, id: deadline.id },
  };
}

/** Thứ tự như danh sách theo giờ của app: mục cả ngày trước, rồi theo giờ bắt đầu, giờ kết thúc, tên. */
export function compareMobileItems(a: MobileCalendarItem, b: MobileCalendarItem): number {
  if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
  if (a.start !== b.start) return Date.parse(a.start) - Date.parse(b.start);
  if (a.end !== b.end) return Date.parse(a.end) - Date.parse(b.end);
  return a.title.localeCompare(b.title, "vi");
}

export function toMobileCalendar(range: CalendarRangeData, meId: string, names: SpaceNames): MobileCalendarRange {
  const items = [
    ...range.deadlines.map((deadline) => deadlineToMobile(deadline, names)),
    ...range.blocks.map((block) => blockToMobile(block, meId, names)),
  ].sort(compareMobileItems);
  return { from: range.from, to: range.to, items };
}

/** Space cần tra tên (bỏ trùng, bỏ null). */
export function rangeSpaceIds(range: CalendarRangeData): string[] {
  const ids = [...range.blocks.map((block) => block.spaceId), ...range.deadlines.map((deadline) => deadline.spaceId)];
  return [...new Set(ids.filter((id): id is string => !!id))];
}
