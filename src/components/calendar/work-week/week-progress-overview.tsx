"use client";

import { useState } from "react";
import type { Ymd } from "@/lib/calendar-time";
import type { WeekTask } from "@/lib/work-week/types";
import { RiskFlagBadge } from "@/components/spaces/risk-flag-badge";
import { isTaskDone, isTaskOverdue } from "./work-week-format";
import { useTranslations } from "next-intl";

// Biểu đồ tổng của tuần: mỗi việc 1 thanh % (sắp từ cao → thấp), xanh lá = xong, đỏ = quá hạn. Bấm 1 thanh → cuộn tới việc.

const COLLAPSED_COUNT = 8;

export function weekTaskAnchor(task: Pick<WeekTask, "kind" | "id">): string {
  return `week-task-${task.kind}-${task.id}`;
}

function barClass(task: WeekTask, today: Ymd): string {
  if (isTaskDone(task)) return "bg-emerald-500";
  if (isTaskOverdue(task, today)) return "bg-rose-500";
  return "bg-blue-600";
}

export function WeekProgressOverview({ tasks, today }: { tasks: readonly WeekTask[]; today: Ymd }) {
  const tr = useTranslations("components.calendar.workWeek.weekProgressOverview");
  const [expanded, setExpanded] = useState(false);
  const sorted = [...tasks].sort((a, b) => b.progress - a.progress || a.key.localeCompare(b.key, "vi", { numeric: true }));
  const shown = expanded ? sorted : sorted.slice(0, COLLAPSED_COUNT);
  if (sorted.length === 0) return null;

  return (
    <figure className="rounded-md border border-slate-200 bg-white p-2.5" aria-labelledby="week-overview-caption">
      <figcaption id="week-overview-caption" className="mb-1.5 flex items-center gap-3 text-[12px] text-slate-500">
        <span className="font-medium text-slate-700">{tr("hoanThanhTungViec")}</span>
        <span className="ml-auto hidden items-center gap-2 sm:flex" aria-hidden>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-blue-600" />{tr("dangLam")}</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-emerald-500" />{tr("xong")}</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-rose-500" />{tr("quaHan")}</span>
        </span>
      </figcaption>
      <ul className="space-y-1">
        {shown.map((t) => (
          <li key={`${t.kind}:${t.id}`}>
            <a
              href={`#${weekTaskAnchor(t)}`}
              title={`${t.key} · ${t.title}: ${t.progress}%`}
              className="group grid grid-cols-[minmax(0,8rem)_1fr_2.5rem] items-center gap-2 rounded px-1 py-0.5 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 sm:grid-cols-[minmax(0,14rem)_1fr_2.5rem]"
            >
              <span className="flex min-w-0 items-center gap-0.5">
                <span className="min-w-0 truncate text-[12px] text-slate-700">{t.title}</span>
                {t.kind === "item" && <RiskFlagBadge item={t} typeName={t.typeName} className="h-4 w-4" />}
              </span>
              <span className="h-2 overflow-hidden rounded-full bg-slate-100">
                <span
                  className={`block h-full w-full origin-left rounded-full transition-transform duration-500 ease-out motion-reduce:transition-none ${barClass(t, today)}`}
                  style={{ transform: `scaleX(${t.progress / 100})` }}
                />
              </span>
              <span className="text-right text-[12px] font-semibold tabular-nums text-slate-700">{t.progress}%</span>
            </a>
          </li>
        ))}
      </ul>
      {sorted.length > COLLAPSED_COUNT && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="mt-1.5 text-[12px] font-medium text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
        >
          {expanded ? tr("thuGon") : tr("xemTatCa", { length: sorted.length })}
        </button>
      )}
    </figure>
  );
}
