"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { MINUTES_PER_DAY, SNAP_MINUTES, clampNumber, formatMinutes, type Ymd } from "@/lib/calendar-time";
import type { CalendarDeadline, CalendarTask, TimeBlockItem } from "@/lib/time-block-types";
import {
  GUTTER_EDGE_CLASS,
  GUTTER_WIDTH,
  HOUR_HEIGHT,
  TASK_DRAG_MIME,
  deadlineAsTask,
  fitRange,
  minutesToPx,
  pxToMinutes,
  setTaskDragData,
  taskDurationMinutes,
  type BlockPlacement,
} from "./calendar-constants";
import type { BlockDragMode } from "./calendar-block";
import { CalendarDayColumn } from "./calendar-day-column";
import { CalendarDayHeader, CalendarDeadlineRow } from "./calendar-grid-header";
import { DraftOverlay, NowLine } from "./calendar-overlays";
import type { DraftRange, DraftStore } from "./draft-store";
import { startBlockGesture, startCreateGesture, type BlockRange } from "./grid-gestures";
import { useTranslations } from "next-intl";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const NO_BLOCKS: BlockPlacement[] = [];
/**
 * Bề rộng tối thiểu của lưới → cột ngày không bị bóp tới mức khối không đọc được; lưới cuộn ngang TRONG khung.
 * < 768px: cột giờ 60px + 110px / ngày. Từ 768px theo bề rộng KHUNG (container query, sidebar app chiếm chỗ):
 * khung hẹp hơn 60px + 80px / ngày → giữ 80px / ngày.
 */
const MIN_WIDTH_CLASS: Record<number, string> = {
  7: "max-md:min-w-[830px] md:@max-[620px]:min-w-[620px]",
  5: "max-md:min-w-[610px] md:@max-[460px]:min-w-[460px]",
};

/** Lịch cá nhân không gắn sprint → không có vạch ranh giới sprint. */
const NO_BOUNDARIES: ReadonlySet<Ymd> = new Set();

interface CalendarWeekGridProps {
  days: Ymd[];
  today: Ymd;
  blocksByDay: Map<Ymd, BlockPlacement[]>;
  deadlines: CalendarDeadline[];
  loading: boolean;
  /** Lịch của ai khi thả việc vào (màu khối xem trước). */
  dropUserId: string;
  /** Được tạo khối trên lịch đang xem (kéo tạo / thả việc) — xem lịch người khác mà không phải Admin / OWNER → false. */
  canCreate: boolean;
  draftStore: DraftStore;
  /** Phút cuộn tới lúc mở trang. */
  initialScrollMinutes: number;
  /** Việc đang được kéo từ panel "Việc cần làm" (null = không kéo). */
  draggedTask: RefObject<CalendarTask | null>;
  onOpenBlock: (blockId: string) => void;
  /** Bấm chip hạn chót → popup chi tiết việc. */
  onOpenDeadline: (item: CalendarDeadline) => void;
  onCreateRange: (range: DraftRange) => void;
  onMoveBlock: (block: TimeBlockItem, next: BlockRange) => void;
  onDropTask: (task: CalendarTask, range: DraftRange) => void;
}

function HourGutter() {
  return (
    <div aria-hidden className={`sticky left-0 z-10 shrink-0 bg-white ${GUTTER_EDGE_CLASS}`} style={{ width: GUTTER_WIDTH }}>
      {HOURS.map((hour) => (
        <span
          key={hour}
          className="absolute right-2 text-[11px] font-medium tabular-nums leading-none text-slate-500"
          style={{ top: hour * HOUR_HEIGHT, transform: hour === 0 ? "translateY(3px)" : "translateY(-50%)" }}
        >
          {formatMinutes(hour * 60)}
        </span>
      ))}
    </div>
  );
}

/**
 * Ô thả của việc đang kéo: cột ngày dưới con trỏ, bắt đầu ở ĐẦU ô 15 phút chứa con trỏ (cùng luật
 * bấm / kéo tạo khối), thời lượng theo ước lượng.
 */
function taskDropRange(e: ReactDragEvent<HTMLElement>, task: CalendarTask): DraftRange | null {
  const column = (e.target as Element).closest<HTMLElement>("[data-day-col]");
  const day = column?.dataset.day;
  if (!column || !day) return null;
  const rect = column.getBoundingClientRect();
  const pointerMin = clampNumber(pxToMinutes(e.clientY - rect.top), 0, MINUTES_PER_DAY);
  const start = Math.floor(pointerMin / SNAP_MINUTES) * SNAP_MINUTES;
  return { day, ...fitRange(start, taskDurationMinutes(task.estimate)) };
}

export function CalendarWeekGrid({
  days,
  today,
  blocksByDay,
  deadlines,
  loading,
  dropUserId,
  canCreate,
  draftStore,
  initialScrollMinutes,
  draggedTask,
  onOpenBlock,
  onOpenDeadline,
  onCreateRange,
  onMoveBlock,
  onDropTask,
}: CalendarWeekGridProps) {
  const t = useTranslations("components.spaces.calendar.calendarWeekGrid");
  const boundaries = NO_BOUNDARIES;
  const scrollRef = useRef<HTMLDivElement>(null);
  const columnsRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<(() => void) | null>(null);
  // Handler mới nhất cho thao tác chuột đang chạy (listener DOM giữ closure lúc bắt đầu kéo).
  const handlersRef = useRef({ onCreateRange, onMoveBlock, onDropTask });
  useLayoutEffect(() => {
    handlersRef.current = { onCreateRange, onMoveBlock, onDropTask };
  });

  // Mở trang: cuộn tới 07:00 (hoặc 1 giờ trước hiện tại) — chỉ lần đầu, đổi tuần giữ nguyên vị trí cuộn.
  // Lưới cuộn ngang (màn hẹp) + tuần có hôm nay → cuộn ngang để cột hôm nay nằm ngay sau cột giờ.
  const initialRef = useRef({ minutes: initialScrollMinutes, today });
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = minutesToPx(initialRef.current.minutes);
    if (el.scrollWidth <= el.clientWidth) return;
    const todayColumn = columnsRef.current?.querySelector<HTMLElement>(`[data-day-col][data-day="${initialRef.current.today}"]`);
    if (todayColumn) {
      const contentLeft = el.getBoundingClientRect().left + el.clientLeft; // trừ viền khung
      el.scrollLeft += todayColumn.getBoundingClientRect().left - contentLeft - GUTTER_WIDTH;
    }
  }, []);

  // Unmount giữa lúc kéo → gỡ listener, trả phần tử về nguyên trạng.
  useEffect(() => () => gestureRef.current?.(), []);

  const getColumns = useCallback(
    () => Array.from(columnsRef.current?.querySelectorAll<HTMLElement>("[data-day-col]") ?? []),
    [],
  );

  const onColumnPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>, day: Ymd) => {
      if (!canCreate || e.button !== 0 || gestureRef.current) return;
      if ((e.target as Element).closest("[data-cal-block]")) return;
      // Chuột: chặn bôi đen chữ khi kéo. Cảm ứng: để trình duyệt cuộn (kéo bị huỷ), chạm = bấm.
      if (e.pointerType === "mouse") e.preventDefault();
      gestureRef.current = startCreateGesture({
        pointerId: e.pointerId,
        clientX: e.clientX,
        clientY: e.clientY,
        column: e.currentTarget,
        day,
        onPreview: draftStore.set,
        onCommit: (range) => {
          draftStore.set(range);
          handlersRef.current.onCreateRange(range);
        },
        onEnd: () => {
          gestureRef.current = null;
        },
      });
    },
    [draftStore, canCreate],
  );

  const onBlockDragStart = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>, placement: BlockPlacement, mode: BlockDragMode) => {
      if (gestureRef.current) return;
      gestureRef.current = startBlockGesture({
        pointerId: e.pointerId,
        clientX: e.clientX,
        clientY: e.clientY,
        mode,
        element: e.currentTarget,
        getColumns,
        day: placement.day,
        startMin: placement.startMin,
        endMin: placement.endMin,
        onCommit: (next) => handlersRef.current.onMoveBlock(placement.block, next),
        onEnd: () => {
          gestureRef.current = null;
        },
      });
    },
    [getColumns],
  );

  // Kéo chip hạn chót xuống lưới = kéo việc đó như từ panel "Việc cần làm" (thả → tạo khối gắn việc).
  const dragDeadline = (item: CalendarDeadline | null, e: ReactDragEvent<HTMLButtonElement>) => {
    if (!item) {
      draggedTask.current = null;
      return;
    }
    const task = deadlineAsTask(item);
    setTaskDragData(e, task);
    draggedTask.current = task;
  };

  const isTaskDrag = (e: ReactDragEvent<HTMLElement>) =>
    canCreate && draggedTask.current !== null && e.dataTransfer.types.includes(TASK_DRAG_MIME);

  const handleDragOver = (e: ReactDragEvent<HTMLDivElement>) => {
    const task = draggedTask.current;
    if (!task || !isTaskDrag(e)) return;
    const range = taskDropRange(e, task);
    if (!range) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    draftStore.set({ ...range, preview: { title: task.title, userId: dropUserId, type: task.type } });
  };

  const handleDragLeave = (e: ReactDragEvent<HTMLDivElement>) => {
    if (!isTaskDrag(e)) return;
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) draftStore.set(null);
  };

  const handleDrop = (e: ReactDragEvent<HTMLDivElement>) => {
    const task = draggedTask.current;
    if (!task || !isTaskDrag(e)) return;
    e.preventDefault();
    const range = taskDropRange(e, task);
    draftStore.set(range);
    if (range) handlersRef.current.onDropTask(task, range);
  };

  return (
    <div
      ref={scrollRef}
      role="region"
      aria-label={t("luoiLichTuan")}
      aria-busy={loading}
      tabIndex={0}
      className="@container relative h-full min-h-0 select-none overflow-auto bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500/40"
    >
      <div className={MIN_WIDTH_CLASS[days.length] ?? MIN_WIDTH_CLASS[7]}>
        <div className="sticky top-0 z-20 bg-white">
          <CalendarDayHeader days={days} today={today} sprint={null} boundaries={boundaries} />
          <CalendarDeadlineRow days={days} deadlines={deadlines} boundaries={boundaries} onOpenDeadline={onOpenDeadline} onDragDeadline={canCreate ? dragDeadline : undefined} />
        </div>
        <div className="flex" style={{ height: 24 * HOUR_HEIGHT }}>
          <HourGutter />
          <div
            ref={columnsRef}
            className={`relative flex min-w-0 flex-1 transition-opacity duration-150 ${loading ? "opacity-60" : ""}`}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            {days.map((day) => (
              <CalendarDayColumn
                key={day}
                day={day}
                placements={blocksByDay.get(day) ?? NO_BLOCKS}
                sprintBoundary={boundaries.has(day)}
                onOpenBlock={onOpenBlock}
                onBlockDragStart={onBlockDragStart}
                onColumnPointerDown={onColumnPointerDown}
              />
            ))}
            <DraftOverlay store={draftStore} days={days} />
            <NowLine days={days} />
          </div>
        </div>
      </div>
    </div>
  );
}
