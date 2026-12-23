"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { DEFAULT_BLOCK_MINUTES, MINUTES_PER_DAY, addDays, formatBlockRange, vnMinuteOfDay, vnToday, vnYmd, type Ymd } from "@/lib/calendar-time";
import { inRange, rangeContains, weekRange } from "@/lib/calendar-month";
import { EMPTY_UNSCHEDULED, computeUnscheduled, isPlanningWeek, signalsFromBlocks } from "@/lib/calendar-unscheduled";
import type { CalendarContext, CalendarDeadline, CalendarRangeData, CalendarTask, CalendarTaskRef, TimeBlockItem } from "@/lib/time-block-types";
import { BlockDialog, type CalendarDialogState } from "./block-dialog";
import { DEFAULT_SCROLL_MINUTES, HOUR_HEIGHT, fitRange, placeBlock, taskDurationMinutes } from "./calendar-constants";
import { useElementHeight, useMediaQuery, useNowMinute } from "./calendar-hooks";
import { CalendarMainView } from "./calendar-main-view";
import { CalendarMonthPicker } from "./calendar-month-picker";
import { CalendarTasksPanel } from "./calendar-tasks-panel";
import { CalendarToolbar } from "./calendar-toolbar";
import { UnscheduledContext, UnscheduledCounter, useWeekPlan } from "./calendar-unscheduled";
import { CalendarColorModeContext, useStoredColorMode } from "./calendar-color-mode";
import { TaskColorsContext, useTaskColorsState } from "./calendar-task-colors";
import { writeCalendarUrl } from "./calendar-url";
import { createDraftStore, type DraftRange } from "./draft-store";
import { PersonPicker } from "./person-picker";
import { toLinkedTask } from "./task-picker";
import { blockEditValues } from "./block-form";
import { useCalendarMutations } from "./use-calendar-mutations";
import { useCalendarRange } from "./use-calendar-range";
import { useCalendarShortcuts } from "./use-calendar-shortcuts";
import { blockWithTaskProgress, blockWithTaskStatus, type TaskProgressUpdate, type TaskStatusChange } from "./use-task-detail";
import { WeekProgressSummary } from "@/components/calendar/work-week/week-progress-summary";
import { WeeklyGoalStrip } from "@/components/calendar/weekly-goal/weekly-goal-strip";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import { useAppLocale } from "@/components/i18n/use-format";

// Calendar CÁ NHÂN (menu trái → /calendar; QMSDEV-1/7) — kiểu Google Calendar, xem theo tuần, 1 lịch cho mọi space:
// sự kiện của tôi + sự kiện tôi được mời + hạn chót việc giao cho tôi (mọi space). Mọi điều khiển nằm trên 1 thanh công cụ
// (Hôm nay ‹ › · tiêu đề ▾ = lịch tháng nhỏ · Lịch của ▾ · Màu ▾ · Việc cần làm · + Tạo) → lưới tuần dùng hết bề rộng; panel
// "Việc cần làm" (việc giao cho tôi) mở bên phải — bấm để mở chi tiết (tiến độ, checklist, thời gian).
// Sự kiện có màu (QMSDEV-12) và người tham gia (QMSDEV-13 — hiện cả trên lịch của họ, chỉ xem).
// Xem lịch người khác (cùng space / Admin); xếp lịch hộ: Admin / quyền “Xếp lịch cho người khác”.
// Trạng thái xem trên URL (?date=&person=) để chia sẻ được.

interface PersonalCalendarProps {
  context: CalendarContext;
  initialDate: Ymd;
  /** Lịch của ai (đã kiểm quyền xem) — initialData là của người này. */
  initialPerson: string;
  initialData: CalendarRangeData;
  /** Hôm nay (giờ VN) lúc server render — dùng tới khi client tự tính. */
  initialToday: Ymd;
}

/**
 * Chiều cao LƯỚI lịch (không phải cả khung) = phần màn hình còn lại dưới thanh công cụ + khung Tiến độ tuần (đo thật), có sàn
 * tối thiểu → mở chi tiết thì khung cao thêm, trang cuộn, lưới KHÔNG bị ép (owner 2026-10-27: "mở hết ra
 * thì calendar còn có 1 xíu"). Ngoài khung: topbar + breadcrumb + tiêu đề trang + lề (mobile: + thanh điều hướng dưới).
 */
// OGS-74: điện thoại bỏ dòng ô tìm dưới thanh trên (−48px) nhưng có thanh đáy 5 mục (+60px) → 248.
const OUTSIDE_SHELL_PX = { mobile: 248, desktop: 196 } as const;
/** Desktop luôn thấy ≥ 12 tiếng (owner 2026-10-27: "hiện 12 tiếng, 6 tiếng còn ít quá") + tiêu đề ngày + dòng hạn chót. */
const VISIBLE_HOURS = 12;
const GRID_HEADER_PX = 130;
const GRID_MIN_PX = { mobile: 440, desktop: VISIBLE_HOURS * HOUR_HEIGHT + GRID_HEADER_PX } as const;
/** Trước khi đo được (SSR): ước lượng chiều cao các khung phía trên. */
const GRID_HEIGHT_FALLBACK_CLASS = "h-[calc(100dvh-520px)] min-h-[440px] md:h-[calc(100dvh-372px)] md:min-h-[706px]";
const DEFAULT_START_MINUTES = 9 * 60;
/** Xem lịch người khác mà không có quyền "Xếp lịch cho người khác" (calendar.manage) ở space nào có người đó. */
const READ_ONLY_REASON = (t: Translate) => (t("canQuyenXepLichCho"));
/** Như OWN_CALENDAR_READ_ONLY (src/lib/time-block-access.ts — file đó có db, không import vào client được). */
const OWN_READ_ONLY_REASON = (t: Translate) => (t("banChiCoQuyenXem"));

/** Mở trang: 07:00, hoặc 1 giờ trước hiện tại khi đã quá 08:00. */
function initialScrollMinutes(): number {
  const nowMin = vnMinuteOfDay(new Date());
  return nowMin > 8 * 60 ? nowMin - 60 : DEFAULT_SCROLL_MINUTES;
}

/** Thay đổi trong popup việc áp lên chip hạn chót: đổi trạng thái hoặc % mới (việc + checklist + việc cha). */
type DeadlineChange = TaskStatusChange | { progress: readonly TaskProgressUpdate[] };

/** Thay đổi trong popup việc, áp lên ĐÚNG mảng hạn chót đã tải (`base`) — dữ liệu tải mới thì bỏ. */
interface DeadlinePatch {
  base: CalendarDeadline[];
  changes: DeadlineChange[];
}

const isDeadlineTask = (item: CalendarDeadline, task: CalendarTaskRef) => item.id === task.id && (item.kind ?? "item") === task.kind;

/** Chip hạn chót sau khi việc / subtask đổi trạng thái / % (giữ nguyên object nếu không liên quan). */
function deadlineWithChange(item: CalendarDeadline, change: DeadlineChange): CalendarDeadline {
  const next = deadlineSelfChange(item, change);
  // Subtask mở dưới chip việc cha cũng đổi % / trạng thái ngay.
  if (!item.subtasks?.length) return next;
  const subtasks = item.subtasks.map((sub) => {
    const ref = { kind: "subtask" as const, id: sub.id };
    if ("progress" in change) {
      const percent = change.progress.find((u) => u.task.kind === ref.kind && u.task.id === ref.id)?.percent;
      return percent !== undefined && sub.progress !== percent ? { ...sub, progress: percent } : sub;
    }
    return change.task.kind === ref.kind && change.task.id === ref.id && sub.status !== change.status ? { ...sub, status: change.status } : sub;
  });
  return subtasks.every((sub, i) => sub === item.subtasks![i]) ? next : { ...next, subtasks };
}

function deadlineSelfChange(item: CalendarDeadline, change: DeadlineChange): CalendarDeadline {
  if ("progress" in change) {
    const percent = change.progress.find((update) => isDeadlineTask(item, update.task))?.percent;
    return percent !== undefined && item.progress !== percent ? { ...item, progress: percent } : item;
  }
  return isDeadlineTask(item, change.task) && item.status !== change.status ? { ...item, status: change.status } : item;
}

function withDeadlinePatch(data: CalendarRangeData, patch: DeadlinePatch | null): CalendarRangeData {
  if (!patch || patch.base !== data.deadlines) return data;
  const deadlines = patch.changes.reduce((list, change) => list.map((item) => deadlineWithChange(item, change)), data.deadlines);
  return { ...data, deadlines };
}

export function PersonalCalendar({ context, initialDate, initialPerson, initialData, initialToday }: PersonalCalendarProps) {
  const locale = useAppLocale();
  const t = useTranslations("components.spaces.calendar.personalCalendar");
  const meId = context.me.id;
  // Lịch của ai: mặc định tôi; xem người khác (cùng space / Admin) — xếp lịch hộ chỉ Admin / OWNER (server cũng chặn).
  const [person, setPerson] = useState<string>(initialPerson);
  const personInfo = context.viewable.find((p) => p.id === person);
  // Lịch của mình: server báo qua canManage (cần "Sửa việc của mình" ở ít nhất 1 space); thiếu thông tin → coi như được.
  const canWriteShown = personInfo ? personInfo.canManage : person === meId;
  const readOnlyReason = canWriteShown ? null : person === meId ? OWN_READ_ONLY_REASON(t) : READ_ONLY_REASON(t);

  const [date, setDate] = useState<Ymd>(initialDate);
  const docked = useMediaQuery("(min-width: 1024px)", true);
  const desktop = useMediaQuery("(min-width: 768px)", true);
  const [toolbarRef, toolbarHeight] = useElementHeight<HTMLDivElement>();
  // QMSDEV-65: khung Tiến độ tuần nằm trên khung lịch → cũng trừ vào chiều cao lưới.
  const [panelsRef, panelsHeight] = useElementHeight<HTMLDivElement>();
  const aboveGridHeight = toolbarHeight === null || panelsHeight === null ? null : toolbarHeight + panelsHeight;
  const gridHeight =
    aboveGridHeight === null
      ? undefined
      : `max(${desktop ? GRID_MIN_PX.desktop : GRID_MIN_PX.mobile}px, calc(100dvh - ${(desktop ? OUTSIDE_SHELL_PX.desktop : OUTSIDE_SHELL_PX.mobile) + aboveGridHeight}px))`;
  const week = useMemo(() => weekRange(date), [date]);

  const [initialShown] = useState(() => ({
    range: { from: initialData.from, to: initialData.to },
    person: initialPerson,
    data: initialData,
  }));
  const { shown, loading, error, retry, reload, updateBlocks, upsertBlock, removeBlock } = useCalendarRange({
    initial: initialShown,
    request: { range: week, person },
  });

  const [tasksOpen, setTasksOpen] = useState(false);
  const [tasksVersion, setTasksVersion] = useState(0);
  const [dialog, setDialog] = useState<CalendarDialogState | null>(null);
  const [draftStore] = useState(createDraftStore);
  const [scrollMinutes] = useState(initialScrollMinutes);
  const draggedTask = useRef<CalendarTask | null>(null);
  const tasksId = useId();
  const [colorMode, setColorMode] = useStoredColorMode();
  // Màu đánh dấu từng việc (dải màu bên trái) — riêng người xem, đổi trong popup chi tiết việc.
  const taskColors = useTaskColorsState(meId);
  const now = useNowMinute();
  const today = now === null ? initialToday : vnYmd(new Date(now));

  // Giữ tuần / người trên URL (replaceState: không gọi lại server; tham số cũ ?people= / ?who= được viết lại).
  useEffect(() => {
    const url = writeCalendarUrl(window.location.href, { date, today: vnToday(), person, meId });
    // OGS-208: lưới giờ này chỉ còn ở ?view=hours (trang Lịch mặc định là màn W14) — giữ view khi ghi lại URL.
    url.searchParams.set("view", "hours");
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, [date, person, meId]);

  const outOfViewNote = useCallback(
    (block: TimeBlockItem): string | undefined =>
      inRange(placeBlock(block).day, week)
        ? undefined
        : t("namNgoaiTuanDangXem", { value: formatBlockRange(new Date(block.startAt), new Date(block.endAt), locale) }),
    [locale, t, week],
  );

  const closeDialog = useCallback(() => {
    setDialog(null);
    draftStore.set(null);
  }, [draftStore]);

  const bumpTasks = useCallback(() => setTasksVersion((v) => v + 1), []);
  const { saveForm, moveBlock, deleteBlock, dropTask } = useCalendarMutations({
    meId,
    dropUserId: person,
    draftStore,
    updateBlocks,
    upsertBlock,
    removeBlock,
    closeDialog,
    outOfViewNote,
    onTasksChanged: bumpTasks,
  });

  const openCreate = useCallback(
    (draft: DraftRange, task?: CalendarTask) => {
      if (readOnlyReason) return;
      draftStore.set(draft);
      setDialog({
        kind: "form",
        blockId: null,
        initial: {
          title: task?.title ?? "",
          notes: "",
          ...draft,
          ownerId: person,
          color: null,
          attendees: [],
          task: task ? toLinkedTask(task) : null,
          productId: null,
        },
      });
    },
    [draftStore, person, readOnlyReason],
  );

  /** "+ Tạo": hôm nay (nếu thuộc tuần đang xem) từ đầu giờ kế tiếp, không thì ngày đang chọn 09:00. */
  const defaultCreateRange = useCallback(
    (durationMin = DEFAULT_BLOCK_MINUTES): DraftRange => {
      const current = vnToday();
      if (inRange(current, week)) {
        const nextHour = (Math.floor(vnMinuteOfDay(new Date()) / 60) + 1) * 60;
        return { day: current, ...fitRange(Math.min(nextHour, MINUTES_PER_DAY), durationMin) };
      }
      return { day: date, ...fitRange(DEFAULT_START_MINUTES, durationMin) };
    },
    [week, date],
  );

  // "+ Tạo" / phím C trên lịch chỉ xem → báo lý do thay vì im lặng.
  const createNow = useCallback(() => {
    if (readOnlyReason) toast.info(readOnlyReason);
    else openCreate(defaultCreateRange());
  }, [readOnlyReason, openCreate, defaultCreateRange]);
  const openBlock = useCallback((blockId: string) => setDialog({ kind: "details", blockId }), []);
  // Chi tiết việc (tiến độ, checklist, thời gian) — từ panel "Việc cần làm" hoặc từ popup 1 khối (quay lại được).
  const openTask = useCallback(
    (task: CalendarTaskRef, title: string, fromBlockId: string | null = null) =>
      setDialog({ kind: "task", blockId: fromBlockId, task, title }),
    [],
  );
  const setTaskTitle = useCallback(
    (title: string) => setDialog((current) => (current?.kind === "task" && current.title !== title ? { ...current, title } : current)),
    [],
  );
  // Hạn chót "Cả ngày" của dữ liệu đang hiện: tuần đã tải không tải lại khi đổi trạng thái → áp thay đổi ở client.
  const [deadlinePatch, setDeadlinePatch] = useState<DeadlinePatch | null>(null);
  const shownData = useMemo(() => withDeadlinePatch(shown.data, deadlinePatch), [shown.data, deadlinePatch]);
  const deadlinesRef = useRef(shown.data.deadlines);
  useEffect(() => {
    deadlinesRef.current = shown.data.deadlines;
  }, [shown.data.deadlines]);

  const patchDeadlines = useCallback((change: DeadlineChange) => {
    const base = deadlinesRef.current;
    setDeadlinePatch((prev) => ({ base, changes: [...(prev?.base === base ? prev.changes : []), change] }));
  }, []);
  // Đổi trạng thái / checklist: khối trên lưới + chip hạn chót đổi ngay (mờ + ✓ / gạch khi xong), panel tải lại số liệu.
  const onTaskChanged = useCallback(
    (change: TaskStatusChange) => {
      updateBlocks((blocks) => blocks.map((block) => blockWithTaskStatus(block, change)));
      patchDeadlines(change);
      bumpTasks();
    },
    [updateBlocks, patchDeadlines, bumpTasks],
  );
  // Đổi hạn (ngày + giờ — OGS-152) trong popup → tải lại tuần (chip hạn chót đổi ngày / giờ) + panel việc.
  const onTaskDueChanged = useCallback(() => {
    reload();
    bumpTasks();
  }, [reload, bumpTasks]);
  // Đã lưu trạng thái / % trong popup → % trên chip hạn chót + khối đổi ngay (không tải lại tuần).
  const onTaskProgress = useCallback(
    (updates: TaskProgressUpdate[]) => {
      if (updates.length === 0) return;
      updateBlocks((blocks) => blocks.map((block) => blockWithTaskProgress(block, updates)));
      patchDeadlines({ progress: updates });
    },
    [updateBlocks, patchDeadlines],
  );
  // Popup việc: subtask trong checklist → "Xếp lịch" (form tạo khối gắn sẵn) hoặc kéo thẳng xuống lưới (owner 2026-10-27).
  const taskSchedule = useMemo(
    () => ({
      onSchedule: (task: CalendarTask) => openCreate(defaultCreateRange(taskDurationMinutes(task.estimate)), task),
      onDrag: (task: CalendarTask | null) => {
        draggedTask.current = task;
        popupDrag.current = task !== null;
      },
    }),
    [openCreate, defaultCreateRange],
  );
  // Thả việc xuống lưới: kéo từ popup việc → đóng popup (không dựa dropEffect lúc dragend — Safari luôn báo "none").
  const popupDrag = useRef(false);
  const dropTaskOnGrid = useCallback(
    (task: CalendarTask, range: DraftRange) => {
      if (popupDrag.current) {
        popupDrag.current = false;
        draggedTask.current = null;
        closeDialog();
      }
      void dropTask(task, range);
    },
    [dropTask, closeDialog],
  );
  // Bấm chip hạn chót → popup chi tiết việc (cập nhật nhanh trạng thái / % / checklist; "Mở trang chi tiết" ở chân popup).
  const openDeadline = useCallback(
    (item: CalendarDeadline) => openTask({ kind: item.kind ?? "item", id: item.id }, item.title),
    [openTask],
  );
  const editBlock = useCallback((block: TimeBlockItem) => {
    setDialog({ kind: "form", blockId: block.id, initial: blockEditValues(block) });
  }, []);

  const step = useCallback((direction: 1 | -1) => setDate((current) => addDays(current, 7 * direction)), []);
  const goToday = useCallback(() => setDate(vnToday()), []);

  useCalendarShortcuts({ onToday: goToday, onStep: step, onCreate: createNow }, dialog === null);

  // "Chưa xếp lịch" (src/lib/calendar-unscheduled.ts): kế hoạch tuần từ server (tải lại khi việc / khối đổi) × khối đang có
  // trên lưới → kéo việc xuống / xoá khối là cảnh báo đổi ngay. Lịch người khác: cùng quy tắc cho người đó (chỉ xem).
  const planningWeek = isPlanningWeek(week.from, today);
  const weekPlan = useWeekPlan(person, week.from, tasksVersion, planningWeek);
  const shownThisWeek = shown.person === person && rangeContains(shown.range, week);
  const unscheduled = useMemo(
    () =>
      weekPlan && shownThisWeek ? computeUnscheduled(weekPlan, signalsFromBlocks(shownData.blocks, person, week.from)) : EMPTY_UNSCHEDULED,
    [weekPlan, shownThisWeek, shownData.blocks, person, week.from],
  );
  const [unscheduledOnly, setUnscheduledOnly] = useState(false);
  const toggleUnscheduled = useCallback(() => {
    if (tasksOpen && unscheduledOnly) {
      setUnscheduledOnly(false);
      return;
    }
    setTasksOpen(true);
    setUnscheduledOnly(true);
  }, [tasksOpen, unscheduledOnly]);
  // Đóng panel → bỏ luôn lọc "Chưa xếp lịch" (mở lại bằng nút "Việc cần làm" = danh sách đầy đủ).
  const closeTasks = useCallback(() => {
    setTasksOpen(false);
    setUnscheduledOnly(false);
  }, []);

  const busyDays = useMemo(
    () => new Set(shown.data.blocks.map((block) => placeBlock(block).day)),
    [shown.data.blocks],
  );
  const dialogBlock = dialog?.blockId ? (shown.data.blocks.find((block) => block.id === dialog.blockId) ?? null) : null;

  return (
    <CalendarColorModeContext.Provider value={colorMode}>
      <TaskColorsContext.Provider value={taskColors}>
      <UnscheduledContext.Provider value={unscheduled}>
      <div className="flex min-w-0 flex-col gap-3">
      <div ref={panelsRef} className="flex min-w-0 flex-col gap-3">
        <WeekProgressSummary person={person} weekStart={week.from} meId={meId} />
      </div>
      <section
        aria-label={t("lich")}
        className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-none"
      >
        <div ref={toolbarRef}>
        <CalendarToolbar
          loading={loading}
          tasksOpen={tasksOpen}
          tasksId={tasksId}
          title={
            <CalendarMonthPicker date={date} today={today} week={week} sprint={null} busyDays={busyDays} onPick={setDate} />
          }
          unscheduledCounter={
            <UnscheduledCounter count={unscheduled.unscheduled.size} active={tasksOpen && unscheduledOnly} onClick={toggleUnscheduled} />
          }
          personPicker={
            context.viewable.length > 1 ? (
              <PersonPicker me={context.me} people={context.viewable} value={person} onChange={setPerson} />
            ) : null
          }
          createDisabledReason={readOnlyReason}
          onToday={goToday}
          onStep={step}
          colorMode={colorMode}
          onColorModeChange={setColorMode}
          blocks={shownData.blocks}
          deadlines={shownData.deadlines}
          onToggleTasks={() => (tasksOpen ? closeTasks() : setTasksOpen(true))}
          onCreate={createNow}
        />
        {/* EXC-1797: Goal tuần (dự án) của người đang xem lịch — tuần chứa ngày đang chọn; tính vào chiều cao phía trên lưới. */}
        <WeeklyGoalStrip person={{ id: person, name: personInfo?.name ?? (person === meId ? context.me.name : "") }} weekStart={week.from} />
        </div>
        <div className={`flex min-h-0 shrink-0 ${gridHeight ? "" : GRID_HEIGHT_FALLBACK_CLASS}`} style={gridHeight ? { height: gridHeight } : undefined}>
          <CalendarMainView
            week={week}
            today={today}
            shown={shownData}
            canCreate={readOnlyReason === null}
            readOnlyNote={person === meId ? OWN_READ_ONLY_REASON(t) : t("dangXemLichCua", { value: personInfo?.name ?? t("nguoiKhac"), READ_ONLY_REASON: READ_ONLY_REASON(t) })}
            loading={loading}
            error={error}
            onRetry={retry}
            dropUserId={person}
            draftStore={draftStore}
            scrollMinutes={scrollMinutes}
            draggedTask={draggedTask}
            onOpenBlock={openBlock}
            onOpenDeadline={openDeadline}
            onCreateRange={openCreate}
            onMoveBlock={moveBlock}
            onDropTask={dropTaskOnGrid}
          />
          {tasksOpen && (
            <CalendarTasksPanel
              id={tasksId}
              key={person}
              person={person}
              spaces={context.spaces}
              scheduleDisabledReason={readOnlyReason}
              today={today}
              refreshKey={tasksVersion}
              docked={docked}
              onClose={closeTasks}
              onSchedule={(task) => openCreate(defaultCreateRange(taskDurationMinutes(task.estimate)), task)}
              onTaskDragStart={(task) => {
                draggedTask.current = task;
              }}
              onTaskDragEnd={() => {
                draggedTask.current = null;
              }}
              onOpenTask={openTask}
              onCompleteChange={(change) => onTaskChanged({ task: change.task, status: change.to })}
              unscheduledOnly={unscheduledOnly}
              onUnscheduledOnlyChange={setUnscheduledOnly}
            />
          )}
        </div>
      </section>
      </div>
      </UnscheduledContext.Provider>

      {dialog && (
        <BlockDialog
          state={dialog}
          block={dialogBlock}
          context={context}
          onClose={closeDialog}
          onEdit={editBlock}
          onDelete={deleteBlock}
          onSubmit={saveForm}
          onRangeChange={draftStore.set}
          onOpenTask={openTask}
          onTaskTitle={setTaskTitle}
          onTaskChanged={onTaskChanged}
          onTaskProgress={onTaskProgress}
          onTaskDueChanged={onTaskDueChanged}
          onShowBlock={openBlock}
          taskSchedule={readOnlyReason ? undefined : taskSchedule}
        />
      )}
      </TaskColorsContext.Provider>
    </CalendarColorModeContext.Provider>
  );
}
