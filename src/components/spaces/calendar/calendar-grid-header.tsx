"use client";

import { useMemo, useState, type DragEvent as ReactDragEvent, type ReactNode } from "react";
import type { AppLocale } from "@/i18n/locale";
import { CalendarX, Check, ChevronRight, ChevronUp } from "lucide-react";
import { dayOfWeek, formatDayMonth, type Ymd, weekdayLong } from "@/lib/calendar-time";
import type { CalendarDeadline } from "@/lib/time-block-types";
import { isUnscheduled } from "@/lib/calendar-unscheduled";
import { GUTTER_EDGE_CLASS, GUTTER_WIDTH, TIMEZONE_LABEL, WEEKDAY_CAPS, dayColumnBorder, isWeekend, subtaskAsDeadline } from "./calendar-constants";
import { subjectColor } from "./calendar-colors";
import { useCalendarColorMode } from "./calendar-color-mode";
import { TaskMarker, useTaskMarker } from "./calendar-task-colors";
import type { CalendarSprint } from "./calendar-sprints";
import { CalendarItemIcon } from "./calendar-type-icon";
import { useUnscheduled } from "./calendar-unscheduled";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import { useAppLocale } from "@/components/i18n/use-format";
import { withDueTime } from "@/lib/work-item-deadline-model";

/** Số hạn chót hiện mỗi ngày khi thu gọn. */
const DEADLINES_COLLAPSED = 3;

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50";
/** Vòng focus trên nền đặc màu (chip / khối): đậm + tách nền bằng offset trắng. */
export const FILLED_FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-1";

export function GutterCell({ children }: { children?: ReactNode }) {
  return (
    <div
      className={`sticky left-0 z-10 flex shrink-0 flex-col items-end gap-1 bg-white px-1.5 py-1.5 ${GUTTER_EDGE_CLASS}`}
      style={{ width: GUTTER_WIDTH }}
    >
      {children}
    </div>
  );
}

export function GutterLabel({ children }: { children: ReactNode }) {
  return <span className="whitespace-nowrap text-[11px] font-medium leading-5 text-slate-500">{children}</span>;
}

interface DayHeaderProps {
  days: Ymd[];
  today: Ymd;
  /** Sprint của tuần — ngày nằm ngoài sprint có đầu cột nhạt hơn. */
  sprint: CalendarSprint | null;
  /** Ngày sprint đổi → vạch ranh giới tím bên trái. */
  boundaries: ReadonlySet<Ymd>;
}

/** Hàng tên thứ ("THỨ 2") + số ngày lớn; hôm nay = vòng tròn xanh đặc; ngày ngoài sprint nhạt hơn. */
export function CalendarDayHeader({ days, today, sprint, boundaries }: DayHeaderProps) {
  const locale = useAppLocale();
  const t = useTranslations("components.spaces.calendar.calendarGridHeader");
  return (
    <div className="flex border-b border-slate-200">
      <GutterCell>
        <span className="mt-auto whitespace-nowrap text-[10px] font-medium leading-4 text-slate-500">{TIMEZONE_LABEL}</span>
      </GutterCell>
      {days.map((day) => {
        const isToday = day === today;
        const outside = sprint !== null && (day < sprint.start || day > sprint.end);
        const dow = dayOfWeek(day);
        return (
          <div
            key={day}
            data-outside-sprint={outside || undefined}
            className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 pb-1.5 pt-2 ${dayColumnBorder(boundaries.has(day))} ${
              outside ? "bg-slate-50" : isWeekend(day) ? "bg-slate-50/60" : "bg-white"
            }`}
          >
            <span
              className={`text-[11px] font-semibold uppercase tracking-wide ${isToday ? "text-blue-700" : "text-slate-500"}`}
              aria-hidden
            >
              {WEEKDAY_CAPS[dow]}
            </span>
            <span
              aria-current={isToday ? "date" : undefined}
              className={`flex h-11 min-w-11 items-center justify-center rounded-full px-1 text-[24px] font-normal tabular-nums leading-none ${
                isToday ? "bg-blue-600 text-white" : outside ? "text-slate-500" : "text-slate-800"
              }`}
            >
              <span aria-hidden>{Number(day.slice(8))}</span>
              <span className="sr-only">
                {weekdayLong(dow, locale)}, {formatDayMonth(day, locale)}
                {isToday ? t("homNay") : ""}
                {outside ? t("ngoaiSprint") : ""}
              </span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Hạn chót của subtask → "thuộc APP-241 Tên việc cha". */
function parentLabel(t: Translate, item: CalendarDeadline): string | null {
  if (item.kind !== "subtask" || !item.parent) return null;
  return t("thuoc", { value: [item.parent.key, item.parent.title].filter(Boolean).join(" ") });
}

function deadlineLabel(t: Translate, item: CalendarDeadline, unscheduled: boolean, locale: AppLocale): string {
  const kind = item.kind === "subtask" ? "subtask" : null;
  const parts = [t("hanChot", { value: withDueTime(formatDayMonth(item.deadline, locale), item.deadlineTime) }), kind, item.key, item.title, parentLabel(t, item)];
  parts.push(item.status === "DONE" ? t("daXong") : t("hoanThanh", { progress: item.progress }));
  if (unscheduled) parts.push(t("chuaXepLichTuanNay"));
  return parts.filter(Boolean).join(", ");
}

function deadlineTooltip(t: Translate, item: CalendarDeadline, unscheduled: boolean): string {
  const head = `${item.deadlineTime ? `${item.deadlineTime} · ` : ""}${item.key ? `${item.key} · ` : ""}${item.title}`;
  const parent = parentLabel(t, item);
  const lines = [
    head,
    parent ? `Subtask ${parent}` : null,
    item.status === "DONE" ? t("daXong2") : t("hoanThanh2", { progress: item.progress }),
    unscheduled ? `⚠ ${t("chuaXepLichTuanNay")}` : null,
  ];
  return lines.filter(Boolean).join("\n");
}

/**
 * Chip việc chưa xếp lịch: viền ngoài nét đứt hổ phách (cách nền 1px để nổi trên mọi màu chip) — kèm icon lịch-gạch ở
 * cuối chip + aria-label / tooltip "chưa xếp lịch" (không chỉ dựa vào màu).
 */
const UNSCHEDULED_CHIP = "outline-2 outline-dashed outline-offset-1 outline-amber-500";

/** % ở cuối chip: xong → dấu ✓ xanh lá; chưa xong → số % nhỏ (cột hẹp thì ẩn, vẫn còn thanh tiến độ). */
function DeadlineProgress({ done, percent }: { done: boolean; percent: number }) {
  if (done) {
    return (
      <span data-deadline-done className="inline-flex shrink-0 rounded-full bg-emerald-500 p-px text-white">
        <Check size={9} strokeWidth={3.5} aria-hidden />
      </span>
    );
  }
  return (
    <span data-deadline-progress className="shrink-0 text-[10px] font-semibold tabular-nums opacity-90 @max-[64px]:hidden">
      {percent}%
    </span>
  );
}

/**
 * Hạn chót (việc cả ngày) — chip đặc màu loại việc như sự kiện cả ngày của Google Calendar: icon + TÊN việc (mã chỉ trong
 * tooltip / aria-label — đỡ tốn chỗ) + % hoàn thành và thanh tiến độ mảnh ở đáy. Bấm → popup cập nhật nhanh (trạng thái,
 * %, checklist) thay vì rời trang.
 */
export function DeadlineChip({ item, onOpen, onDrag }: {
  item: CalendarDeadline;
  onOpen: (item: CalendarDeadline) => void;
  /** Có (lịch tạo được khối, việc chưa xong) → kéo chip xuống lưới để xếp lịch làm việc đó. null = kết thúc kéo. */
  onDrag?: (item: CalendarDeadline | null, e: ReactDragEvent<HTMLButtonElement>) => void;
}) {
  const locale = useAppLocale();
  const t = useTranslations("components.spaces.calendar.calendarGridHeader");
  const done = item.status === "DONE";
  const mode = useCalendarColorMode();
  const unscheduledState = useUnscheduled();
  const unscheduled = !done && isUnscheduled(unscheduledState, { kind: item.kind, id: item.id, parentId: item.parent?.id });
  const color = subjectColor({ epic: item.epic, type: item.type, userId: item.assignee?.id ?? "" }, mode);
  // Dải màu bên trái = màu của việc (subtask: theo việc cha nếu chưa chọn riêng) — khối của việc dưới lưới cùng màu.
  const marker = useTaskMarker(item.kind === "subtask" ? item.parent?.id : item.id, item.kind === "subtask" ? item.id : null);
  const draggable = !!onDrag && !done;
  return (
    <button
      type="button"
      data-deadline-id={item.id}
      data-unscheduled={unscheduled || undefined}
      draggable={draggable}
      onDragStart={draggable ? (e) => onDrag(item, e) : undefined}
      onDragEnd={draggable ? (e) => onDrag(null, e) : undefined}
      aria-haspopup="dialog"
      aria-label={deadlineLabel(t, item, unscheduled, locale)}
      title={deadlineTooltip(t, item, unscheduled)}
      onClick={(e) => {
        // Safari không focus nút khi bấm chuột → focus tay để đóng popup trả focus về chip.
        e.currentTarget.focus();
        onOpen(item);
      }}
      className={`@container relative flex w-full min-w-0 items-center gap-1 overflow-hidden rounded-[5px] pb-[3px] pr-1 pt-px text-left text-[11px] leading-4 transition-colors ${marker ? "pl-2" : "pl-1"} ${color.fill} ${color.hover} ${done ? "opacity-60" : ""} ${unscheduled ? UNSCHEDULED_CHIP : ""} ${FILLED_FOCUS_RING}`}
    >
      <TaskMarker color={marker} />
      <span className="inline-flex shrink-0 rounded-[3px] bg-white p-px">
        <CalendarItemIcon kind={item.kind} type={item.type} size={11} />
      </span>
      {/* OGS-152: hạn có giờ → hiện giờ trước tên (vd 14:00). */}
      {item.deadlineTime && <span data-deadline-time className="shrink-0 font-semibold tabular-nums">{item.deadlineTime}</span>}
      <span className={`min-w-0 flex-1 truncate font-medium ${done ? "line-through" : ""}`}>{item.title}</span>
      {unscheduled && (
        <span data-unscheduled-icon className="inline-flex shrink-0 rounded-full bg-amber-400 p-px text-amber-950">
          <CalendarX size={9} strokeWidth={3} aria-hidden />
        </span>
      )}
      <DeadlineProgress done={done} percent={item.progress} />
      {!done && (
        <span aria-hidden className="absolute inset-x-0 bottom-0 h-[2px] bg-white/25">
          <span className="block h-full bg-white" style={{ width: `${item.progress}%` }} />
        </span>
      )}
    </button>
  );
}

/** 1 subtask dưới chip việc cha: tên + %; chưa xong → kéo xuống lưới để xếp lịch; bấm → popup của subtask. */
function SubtaskChip({ item, onOpen, onDrag }: {
  item: CalendarDeadline;
  onOpen: (item: CalendarDeadline) => void;
  onDrag?: (item: CalendarDeadline | null, e: ReactDragEvent<HTMLButtonElement>) => void;
}) {
  const t = useTranslations("components.spaces.calendar.calendarGridHeader");
  const done = item.status === "DONE";
  const draggable = !!onDrag && !done;
  const marker = useTaskMarker(item.parent?.id, item.id);
  return (
    <button
      type="button"
      data-deadline-subtask={item.id}
      draggable={draggable}
      onDragStart={draggable ? (e) => onDrag(item, e) : undefined}
      onDragEnd={draggable ? (e) => onDrag(null, e) : undefined}
      aria-haspopup="dialog"
      aria-label={t("subtask", { value: item.key ? `${item.key}, ` : "", title: item.title, value2: done ? t("daXong") : t("hoanThanh", { progress: item.progress }), value3: draggable ? t("keoXuongLichDeXep") : "" })}
      title={`${item.key ? `${item.key} · ` : ""}${item.title}${draggable ? t("keoXuongLichDeXep2") : ""}`}
      onClick={(e) => {
        e.currentTarget.focus();
        onOpen(item);
      }}
      className={`@container relative flex w-full min-w-0 items-center gap-1 overflow-hidden rounded-[4px] border border-slate-200 bg-white py-px pl-2 pr-1 text-left text-[11px] leading-4 text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 ${draggable ? "cursor-grab active:cursor-grabbing" : ""} ${FOCUS_RING}`}
    >
      <TaskMarker color={marker} />
      <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${done ? "bg-emerald-500" : "bg-blue-400"}`} />
      <span className={`min-w-0 flex-1 truncate ${done ? "text-slate-400 line-through" : ""}`}>{item.title}</span>
      {!done && <span className="shrink-0 text-[10px] font-semibold tabular-nums text-slate-500 @max-[64px]:hidden">{item.progress}%</span>}
    </button>
  );
}

/** Chip việc + nút mở subtask (▸ x/y) + danh sách subtask ngay dưới chip khi mở. */
function DeadlineGroup({ item, open, onToggle, onOpen, onDrag }: {
  item: CalendarDeadline;
  open: boolean;
  onToggle: () => void;
  onOpen: (item: CalendarDeadline) => void;
  onDrag?: (item: CalendarDeadline | null, e: ReactDragEvent<HTMLButtonElement>) => void;
}) {
  const t = useTranslations("components.spaces.calendar.calendarGridHeader");
  const subtasks = item.subtasks ?? [];
  if (subtasks.length === 0) return <DeadlineChip item={item} onOpen={onOpen} onDrag={onDrag} />;
  const done = subtasks.filter((s) => s.status === "DONE").length;
  return (
    <div data-deadline-group={item.id} className="space-y-0.5">
      <div className="flex min-w-0 items-stretch gap-0.5">
        <div className="min-w-0 flex-1">
          <DeadlineChip item={item} onOpen={onOpen} onDrag={onDrag} />
        </div>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-label={t("subtaskCua", { value: open ? t("thuGon") : "Xem", length: subtasks.length, title: item.title })}
          title={open ? t("thuGonSubtask") : t("xemSubtaskDeKeoXuong")}
          className={`inline-flex shrink-0 items-center gap-0.5 rounded-[5px] border border-slate-200 bg-white px-1 text-[10px] font-semibold tabular-nums text-slate-600 hover:border-blue-300 hover:text-blue-700 ${FOCUS_RING}`}
        >
          <ChevronRight size={11} aria-hidden className={`transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`} />
          {done}/{subtasks.length}
        </button>
      </div>
      {open && (
        <ul aria-label={t("subtaskCua2", { title: item.title })} className="ml-2 space-y-0.5 border-l-2 border-slate-200 pl-1">
          {subtasks.map((sub) => (
            <li key={sub.id}>
              <SubtaskChip item={subtaskAsDeadline(item, sub)} onOpen={onOpen} onDrag={onDrag} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Dòng "Hạn chót": việc có hạn trong ngày (tối đa 3 + "+N" để mở rộng cả dòng). */
export function CalendarDeadlineRow({
  days,
  deadlines,
  boundaries,
  onOpenDeadline,
  onDragDeadline,
}: {
  days: Ymd[];
  deadlines: CalendarDeadline[];
  boundaries: ReadonlySet<Ymd>;
  /** Bấm chip → popup chi tiết việc (cập nhật nhanh). */
  onOpenDeadline: (item: CalendarDeadline) => void;
  /** Kéo chip xuống lưới (lịch tạo được khối). */
  onDragDeadline?: (item: CalendarDeadline | null, e: ReactDragEvent<HTMLButtonElement>) => void;
}) {
  const locale = useAppLocale();
  const t = useTranslations("components.spaces.calendar.calendarGridHeader");
  const [expanded, setExpanded] = useState(false);
  // Việc đang mở danh sách subtask ngay dưới chip.
  const [openSubtasks, setOpenSubtasks] = useState<ReadonlySet<string>>(() => new Set());
  const toggleSubtasks = (id: string) =>
    setOpenSubtasks((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const byDay = useMemo(() => {
    const map = new Map<Ymd, CalendarDeadline[]>();
    for (const item of deadlines) map.set(item.deadline, [...(map.get(item.deadline) ?? []), item]);
    return map;
  }, [deadlines]);
  const canCollapse = expanded && days.some((day) => (byDay.get(day)?.length ?? 0) > DEADLINES_COLLAPSED);

  return (
    <div className="flex border-b border-slate-200">
      <GutterCell>
        <GutterLabel>{t("hanChot2")}</GutterLabel>
        {canCollapse && (
          <button
            type="button"
            onClick={() => setExpanded(false)}
            aria-label={t("thuGonHanChot")}
            className={`rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 ${FOCUS_RING}`}
          >
            <ChevronUp size={14} aria-hidden />
          </button>
        )}
      </GutterCell>
      {days.map((day) => {
        const items = byDay.get(day) ?? [];
        const shown = expanded ? items : items.slice(0, DEADLINES_COLLAPSED);
        const hidden = items.length - shown.length;
        return (
          <div
            key={day}
            className={`min-h-[30px] min-w-0 flex-1 space-y-0.5 p-1 ${dayColumnBorder(boundaries.has(day))} ${isWeekend(day) ? "bg-slate-50/60" : "bg-white"}`}
          >
            {shown.map((item) => (
              <DeadlineGroup
                key={item.id}
                item={item}
                open={openSubtasks.has(item.id)}
                onToggle={() => toggleSubtasks(item.id)}
                onOpen={onOpenDeadline}
                onDrag={onDragDeadline}
              />
            ))}
            {hidden > 0 && (
              <button
                type="button"
                onClick={() => setExpanded(true)}
                aria-label={t("xemThemHanChotNgay", { hidden, value: formatDayMonth(day, locale) })}
                className={`w-full rounded px-1 text-left text-[11px] font-semibold leading-4 text-slate-600 hover:bg-slate-100 hover:text-slate-800 ${FOCUS_RING}`}
              >
                +{hidden}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
