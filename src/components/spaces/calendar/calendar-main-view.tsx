"use client";

import { useMemo, type RefObject } from "react";
import { Eye, MousePointerClick, RotateCw } from "lucide-react";
import type { Ymd } from "@/lib/calendar-time";
import type { DayRange } from "@/lib/calendar-month";
import type { CalendarDeadline, CalendarRangeData, CalendarTask, TimeBlockItem } from "@/lib/time-block-types";
import { groupBlocksByDay, isBlockVisible, isDeadlineVisible, visibleDays } from "./calendar-constants";
import { CalendarWeekGrid } from "./calendar-week-grid";
import type { DraftRange, DraftStore } from "./draft-store";
import type { BlockRange } from "./grid-gestures";
import { useTranslations } from "next-intl";

// Vùng lịch chính (lưới tuần): lọc khối / hạn chót theo người đang xem + tuần đang xem, gợi ý khi trống
// (hoặc nhắc "chỉ xem" khi không được xếp lịch cho người đó), báo lỗi tải (có "Thử lại").

interface CalendarMainViewProps {
  week: DayRange;
  today: Ymd;
  shown: CalendarRangeData;
  /** Được tạo sự kiện trên lịch này (lịch của tôi, hoặc người có “Xếp lịch cho người khác”). */
  canCreate: boolean;
  /** Ghi chú khi chỉ xem (lịch người khác mà không có “Xếp lịch cho người khác”). */
  readOnlyNote: string;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  dropUserId: string;
  draftStore: DraftStore;
  scrollMinutes: number;
  draggedTask: RefObject<CalendarTask | null>;
  onOpenBlock: (blockId: string) => void;
  onOpenDeadline: (item: CalendarDeadline) => void;
  onCreateRange: (range: DraftRange) => void;
  onMoveBlock: (block: TimeBlockItem, next: BlockRange) => void;
  onDropTask: (task: CalendarTask, range: DraftRange) => void;
}

const FLOATING_NOTE =
  "pointer-events-none absolute bottom-4 left-1/2 z-30 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-2 rounded-full bg-slate-800/90 px-3.5 py-1.5 text-center text-[12px] font-medium text-white shadow-lg";

export function CalendarMainView(props: CalendarMainViewProps) {
  const t = useTranslations("components.spaces.calendar.calendarMainView");
  const { week, shown, canCreate, loading, error } = props;
  const days = useMemo(() => visibleDays(week.from), [week.from]);
  const blocks = useMemo(() => shown.blocks.filter((block) => isBlockVisible(block, week)), [shown.blocks, week]);
  const deadlines = useMemo(() => shown.deadlines.filter((item) => isDeadlineVisible(item, week)), [shown.deadlines, week]);
  const blocksByDay = useMemo(() => groupBlocksByDay(blocks), [blocks]);
  const visibleCount = days.reduce((sum, day) => sum + (blocksByDay.get(day)?.length ?? 0), 0);

  return (
    <div className="relative min-w-0 flex-1">
      <CalendarWeekGrid
        days={days}
        today={props.today}
        blocksByDay={blocksByDay}
        deadlines={deadlines}
        loading={loading}
        dropUserId={props.dropUserId}
        canCreate={canCreate}
        draftStore={props.draftStore}
        initialScrollMinutes={props.scrollMinutes}
        draggedTask={props.draggedTask}
        onOpenBlock={props.onOpenBlock}
        onOpenDeadline={props.onOpenDeadline}
        onCreateRange={props.onCreateRange}
        onMoveBlock={props.onMoveBlock}
        onDropTask={props.onDropTask}
      />

      {!canCreate ? (
        // Lịch chỉ xem (lịch người khác không có "Xếp lịch cho người khác", hoặc vai trò chỉ xem): luôn nhắc — lưới không nhận kéo tạo / thả việc.
        <p data-read-only-note className={FLOATING_NOTE}>
          <Eye size={14} aria-hidden className="shrink-0 text-slate-300" />
          {props.readOnlyNote}
        </p>
      ) : visibleCount === 0 && !loading && !error && (
        // Gợi ý khi trống: nổi trên lưới (không chen vào luồng trang → lưới không nhảy khi ẩn / hiện).
        <p className={FLOATING_NOTE}>
          <MousePointerClick size={14} aria-hidden className="shrink-0 text-slate-300" />
          {t("keoTrenLuoiDeTao")}
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="absolute left-1/2 top-3 z-40 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 rounded-lg border border-red-200 bg-white px-3.5 py-2 text-[13px] text-red-700 shadow-lg"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={props.onRetry}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold text-red-700 transition-colors hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40"
          >
            <RotateCw size={13} aria-hidden /> {t("thuLai")}
          </button>
        </div>
      )}
    </div>
  );
}
