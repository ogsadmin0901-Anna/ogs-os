"use client";

import { useMemo, useState } from "react";
import { ClipboardList } from "lucide-react";
import type { Ymd } from "@/lib/calendar-time";
import type { WeekChecklistItem, WeekTask } from "@/lib/work-week/types";
import { WeekBurndownCard } from "./week-burndown-card";
import { WeekProgressOverview } from "./week-progress-overview";
import { WeekTaskCard } from "./week-task-card";
import { EMPTY_UNSCHEDULED, computeUnscheduled, isPlanningWeek, planFromWeekTasks, signalsFromWeekTasks } from "@/lib/calendar-unscheduled";
import { WEEK_TASK_FILTERS, filterWeekTasks, isTaskOverdue, isWeekTaskUnscheduled, sortWeekTasks, type WeekTaskFilter } from "./work-week-format";
import { useTranslations } from "next-intl";

// "Công việc tuần": % cả tuần + burndown, biểu đồ % từng việc + danh sách (chưa xong trước, theo hạn) — lọc Tất cả / Chưa xong /
// Quá hạn / Chưa xếp lịch (việc của tuần chưa có khối nào trên lịch — cùng quy tắc với Lịch: src/lib/calendar-unscheduled.ts).

interface WeekTasksSectionProps {
  tasks: WeekTask[];
  /** 7 ngày T2 → CN của tuần đang xem. */
  days: Ymd[];
  today: Ymd;
  isSelf: boolean;
  personName: string;
  onProgress: (task: WeekTask, percent: number) => void;
  onChecklist: (item: WeekChecklistItem, done: boolean) => void;
  onChecklistProgress: (item: WeekChecklistItem, percent: number) => void;
}

export function WeekTasksSection({ tasks, days, today, isSelf, personName, onProgress, onChecklist, onChecklistProgress }: WeekTasksSectionProps) {
  const tWorkWeekFormat = useTranslations("components.calendar.workWeek.workWeekFormat");
  const tr = useTranslations("components.calendar.workWeek.weekTasksSection");
  const [filter, setFilter] = useState<WeekTaskFilter>("all");
  const weekStart = days[0];
  const unscheduled = useMemo(
    () =>
      weekStart && isPlanningWeek(weekStart, today)
        ? computeUnscheduled(planFromWeekTasks(tasks), signalsFromWeekTasks(tasks))
        : EMPTY_UNSCHEDULED,
    [tasks, weekStart, today],
  );
  const sorted = sortWeekTasks(tasks);
  const shown = filterWeekTasks(sorted, filter, today, unscheduled);
  const overdueCount = tasks.filter((t) => isTaskOverdue(t, today)).length;
  const unscheduledCount = filterWeekTasks(tasks, "unscheduled", today, unscheduled).length;
  const counts: Record<WeekTaskFilter, number> = {
    all: tasks.length,
    open: filterWeekTasks(tasks, "open", today).length,
    overdue: overdueCount,
    unscheduled: unscheduledCount,
  };
  const alertTone = (key: WeekTaskFilter) =>
    key === "overdue" && overdueCount > 0
      ? "text-rose-700 hover:bg-rose-50"
      : key === "unscheduled" && unscheduledCount > 0
        ? "text-amber-800 hover:bg-amber-50"
        : "text-slate-600 hover:bg-slate-50";

  return (
    <section aria-labelledby="week-tasks-title" className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 sm:p-4">
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        <ClipboardList size={16} aria-hidden className="text-blue-600" />
        <h3 id="week-tasks-title" className="text-[13px] font-semibold text-slate-800">
          {tr("congViecTuan")}
        </h3>
        <div role="group" aria-label={tr("locCongViec")} className="ml-auto inline-flex max-w-full flex-wrap rounded-md border border-slate-200 bg-white p-0.5">
          {WEEK_TASK_FILTERS(tWorkWeekFormat).map((f) => {
            const active = f.key === filter;
            return (
              <button
                key={f.key}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(f.key)}
                className={`h-7 rounded px-2.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 ${
                  active ? (f.key === "unscheduled" ? "bg-amber-100 text-amber-900" : "bg-blue-50 text-blue-700") : alertTone(f.key)
                }`}
              >
                {f.label} <span className="tabular-nums opacity-80">{counts[f.key]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {tasks.length === 0 ? (
        <p className="rounded-md border border-dashed border-slate-300 bg-white px-3 py-6 text-center text-[13px] text-slate-600">
          {tr("chuaCoViecNaoViec", { value: isSelf ? tr("tuanNayBan") : tr("tuanNay", { personName }) })}
        </p>
      ) : (
        <div className="space-y-2.5">
          <WeekBurndownCard tasks={tasks} days={days} today={today} />
          <WeekProgressOverview tasks={tasks} today={today} />
          {shown.length === 0 ? (
            <p className="rounded-md border border-dashed border-slate-300 bg-white px-3 py-4 text-center text-[13px] text-slate-600">
              {tr("khongCoViecNaoKhop")}
            </p>
          ) : (
            <ul className="space-y-2" aria-label={tr("danhSachCongViecTuan")}>
              {shown.map((t) => (
                <WeekTaskCard key={`${t.kind}:${t.id}`} task={t} today={today} unscheduled={isWeekTaskUnscheduled(t, unscheduled)} onProgress={onProgress} onChecklist={onChecklist} onChecklistProgress={onChecklistProgress} />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
