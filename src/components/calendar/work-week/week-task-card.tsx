"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { CalendarClock, ChevronDown, ListChecks, Lock } from "lucide-react";
import { CalendarItemIcon } from "@/components/spaces/calendar/calendar-type-icon";
import { MetricsBar, MetricsText, UpcomingNote } from "@/components/spaces/calendar/task-metrics-line";
import { taskTimeMetrics } from "@/lib/calendar-task-metrics";
import { formatDayMonth, type Ymd } from "@/lib/calendar-time";
import type { CalendarWorkItemType } from "@/lib/time-block-types";
import type { WeekChecklistItem, WeekTask } from "@/lib/work-week/types";
import { WeekProgressControl } from "./week-progress-control";
import { weekTaskAnchor } from "./week-progress-overview";
import { WeekTaskSparkline } from "./week-task-sparkline";
import { UnscheduledBadge } from "@/components/spaces/calendar/calendar-unscheduled";
import { RiskFlagBadge } from "@/components/spaces/risk-flag-badge";
import { MiniPercent } from "./mini-percent";
import { REASON_LABEL, isTaskDone, isTaskOverdue, progressSourceText } from "./work-week-format";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import { useAppLocale } from "@/components/i18n/use-format";
import { workItemOpenHref } from "@/lib/my-work-item/my-work-item-model";

// 1 việc trong tuần: mã + tên (mở việc), space / việc cha, lý do có trong tuần, hạn chót, thanh % + nguồn %,
// cập nhật % tay (không có checklist) hoặc tick checklist, giờ Est / Đã làm / Còn, đường tiến độ 7 ngày.

const NO_EDIT_REASON = (t: Translate) => (t("banKhongCoQuyenSua"));

/** Server có thể gửi thêm loại việc (tuỳ chọn) để vẽ icon đúng loại. */
type WeekTaskMaybeTyped = WeekTask & { type?: CalendarWorkItemType | null };

interface WeekTaskCardProps {
  task: WeekTask;
  today: Ymd;
  /** Việc của tuần chưa có khối nào trên lịch (src/lib/calendar-unscheduled.ts). */
  unscheduled?: boolean;
  onProgress: (task: WeekTask, percent: number) => void;
  onChecklist: (item: WeekChecklistItem, done: boolean) => void;
  onChecklistProgress: (item: WeekChecklistItem, percent: number) => void;
}

/** OGS-242: Task (không giao Agent AI) → màn việc gọn; Story / Bug / Epic → trang việc trong không gian. Subtask → việc cha. */
function itemHref(task: WeekTask): string {
  if (task.kind === "subtask") return workItemOpenHref({ spaceId: task.spaceId, workItemId: task.parent?.id ?? task.id });
  return workItemOpenHref({ spaceId: task.spaceId, workItemId: task.id, typeName: task.typeName });
}

function progressBarClass(task: WeekTask, today: Ymd): string {
  if (isTaskDone(task)) return "bg-emerald-500";
  if (isTaskOverdue(task, today)) return "bg-rose-500";
  return "bg-blue-600";
}

function DeadlineChip({ task, today }: { task: WeekTask; today: Ymd }) {
  const locale = useAppLocale();
  const t = useTranslations("components.calendar.workWeek.weekTaskCard");
  if (!task.deadline) return null;
  const overdue = isTaskOverdue(task, today);
  const dueToday = task.deadline === today && !isTaskDone(task);
  const tone = overdue ? "border-rose-200 bg-rose-50 text-rose-700" : dueToday ? "border-amber-200 bg-amber-50 text-amber-800" : "border-slate-200 bg-white text-slate-600";
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 text-[12px] font-medium leading-5 tabular-nums ${tone}`} data-deadline>
      <CalendarClock size={12} aria-hidden />
      {overdue ? t("quaHan") : dueToday ? t("hanHomNay") : t("han")}
      {formatDayMonth(task.deadline, locale)}
    </span>
  );
}

function ChecklistList({ task, onChecklist, onChecklistProgress }: Pick<WeekTaskCardProps, "task" | "onChecklist" | "onChecklistProgress">) {
  const t = useTranslations("components.calendar.workWeek.weekTaskCard");
  const [open, setOpen] = useState(false);
  const listId = useId();
  if (!task.checklist || task.checklistItems.length === 0) return null;
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={listId}
        className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-[12px] font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
      >
        <ListChecks size={14} aria-hidden />
        {open ? t("anChecklist") : t("checklist", { done: task.checklist.done, total: task.checklist.total })}
        <ChevronDown size={13} aria-hidden className={`transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ul id={listId} className="mt-1 space-y-0.5 rounded-md border border-slate-100 bg-slate-50/70 p-1.5">
          {task.checklistItems.map((c) => (
            <li key={c.id} className="flex items-center gap-2 pr-1">
              <label
                title={c.canEdit ? undefined : NO_EDIT_REASON(t)}
                className={`flex min-w-0 flex-1 items-start gap-2 rounded px-1.5 py-1 text-[13px] ${c.canEdit ? "cursor-pointer hover:bg-white" : "cursor-not-allowed"}`}
              >
                <input
                  type="checkbox"
                  checked={c.done}
                  disabled={!c.canEdit}
                  onChange={(e) => onChecklist(c, e.target.checked)}
                  data-checklist-item={c.id}
                  className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 accent-blue-600 disabled:cursor-not-allowed"
                />
                <span className={c.done ? "text-slate-500 line-through" : "text-slate-700"}>{c.title}</span>
              </label>
              {/* % của subtask (đang làm dở cũng tính vào % việc cha). */}
              <MiniPercent value={c.progress} label={t("hoanThanh", { title: c.title })} editable={c.canEdit && !c.done} onCommit={(p) => onChecklistProgress(c, p)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function WeekTaskCard({ task, today, unscheduled = false, onProgress, onChecklist, onChecklistProgress }: WeekTaskCardProps) {
  const tWorkWeekFormat = useTranslations("components.calendar.workWeek.workWeekFormat");
  const t = useTranslations("components.calendar.workWeek.weekTaskCard");
  const metrics = taskTimeMetrics({
    estimateHours: task.estimateMinutes === null ? null : task.estimateMinutes / 60,
    spentMinutes: task.spentMinutes,
    upcomingMinutes: task.upcomingMinutes,
  });
  const manualEditable = task.canEdit && task.progressSource !== "checklist";
  const typed = task as WeekTaskMaybeTyped;
  const done = isTaskDone(task);

  return (
    <li
      id={weekTaskAnchor(task)}
      data-week-task={`${task.kind}:${task.id}`}
      data-unscheduled={unscheduled || undefined}
      className={`scroll-mt-20 rounded-lg border bg-white p-3 transition-shadow target:ring-2 target:ring-blue-400 ${unscheduled ? "border-amber-300" : "border-slate-200"}`}
    >
      <div className="flex flex-wrap items-start gap-x-2 gap-y-1">
        <span className="mt-0.5">
          <CalendarItemIcon kind={task.kind} type={typed.type ?? null} size={15} />
        </span>
        <Link
          href={itemHref(task)}
          title={task.key ? `${task.key} · ${task.title}` : task.title}
          className="min-w-0 flex-1 text-[13px] leading-snug text-slate-800 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
        >
          <span className={`font-semibold ${done ? "text-slate-500 line-through decoration-slate-400" : ""}`}>{task.title}</span>
        </Link>
        {task.kind === "item" && <RiskFlagBadge item={task} typeName={task.typeName} />}
        <DeadlineChip task={task} today={today} />
      </div>

      <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 pl-6 text-[12px] text-slate-500">
        <span className="truncate">{task.spaceName}</span>
        {task.parent && (
          <>
            <span aria-hidden>·</span>
            <span className="min-w-0 truncate" title={[task.parent.key, task.parent.title].filter(Boolean).join(" · ")}>
              {t("viecCha", { title: task.parent.title })}
            </span>
          </>
        )}
        {unscheduled && <UnscheduledBadge />}
        {task.reasons.map((r) => (
          <span key={r} className="rounded bg-slate-100 px-1.5 text-[11px] font-medium leading-[18px] text-slate-600">
            {REASON_LABEL(tWorkWeekFormat)[r]}
          </span>
        ))}
      </div>

      <div className="mt-2.5 flex flex-col gap-3 pl-6 md:flex-row md:items-start">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2">
            <div
              role="progressbar"
              aria-label={t("tienDo", { key: task.key })}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={task.progress}
              className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100"
            >
              <div
                className={`h-full w-full origin-left rounded-full transition-transform duration-300 ease-out motion-reduce:transition-none ${progressBarClass(task, today)}`}
                style={{ transform: `scaleX(${task.progress / 100})` }}
              />
            </div>
            <span data-task-progress className="w-10 text-right text-[13px] font-semibold tabular-nums text-slate-800">
              {task.progress}%
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-slate-500">
            <span data-progress-source>{progressSourceText(tWorkWeekFormat, task)}</span>
            {!task.canEdit && (
              <span title={NO_EDIT_REASON(t)} className="inline-flex items-center gap-1">
                <Lock size={11} aria-hidden /> {t("chiXem")}<span className="sr-only"> — {NO_EDIT_REASON(t)}</span>
              </span>
            )}
          </div>
          {manualEditable && <WeekProgressControl value={task.progress} label={t("capNhatHoanThanh", { key: task.key })} onCommit={(p) => onProgress(task, p)} />}
          <ChecklistList task={task} onChecklist={onChecklist} onChecklistProgress={onChecklistProgress} />
          <div className="space-y-1">
            <p className="flex flex-wrap items-center gap-x-2 text-[12px] text-slate-600">
              <MetricsText metrics={metrics} />
              <UpcomingNote minutes={task.upcomingMinutes} />
            </p>
            <MetricsBar metrics={metrics} className="max-w-xs" />
          </div>
        </div>
        <WeekTaskSparkline history={task.history} today={today} />
      </div>
    </li>
  );
}
