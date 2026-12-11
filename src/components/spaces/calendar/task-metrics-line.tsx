"use client";

import { ListChecks } from "lucide-react";
import { formatHm, taskTimeMetrics, type TaskTimeMetrics } from "@/lib/calendar-task-metrics";
import { LIB_FORMAT_NS, remainingLabel } from "@/components/i18n/lib-format";
import type { CalendarChecklistCount } from "@/lib/time-block-types";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Số liệu gọn của 1 việc trên Calendar: "Est 8h · Đã làm 3h · Còn 5h" (vượt → "Vượt 1h" đỏ) + "Sắp tới 1h" +
// thanh tiến độ mảnh (đã làm đậm, sắp tới nhạt, so với ước lượng) + ô checklist "2/5". Dùng ở panel "Việc cần làm"
// và popup chi tiết việc. Cách tính: src/lib/calendar-task-metrics.ts.

export function metricsOf(task: { estimate: number | null; spentMinutes: number; upcomingMinutes: number }): TaskTimeMetrics {
  return taskTimeMetrics({ estimateHours: task.estimate, spentMinutes: task.spentMinutes, upcomingMinutes: task.upcomingMinutes });
}

/** "Est 4h · Đã làm 2h · Còn 2h" — câu đọc được cho trình đọc màn hình / tooltip. */
export function metricsSummary(t: Translate, tLib: Translate, metrics: TaskTimeMetrics): string {
  const estimate = metrics.estimateMinutes === null ? "—" : formatHm(metrics.estimateMinutes);
  return t("estDaLam", { estimate, value: formatHm(metrics.spentMinutes), value2: remainingLabel(tLib, metrics) });
}

/** Dòng chữ gọn; phần "Còn / Vượt" tô màu theo tình trạng. */
export function MetricsText({ metrics, className = "" }: { metrics: TaskTimeMetrics; className?: string }) {
  const t = useTranslations("components.spaces.calendar.taskMetricsLine");
  const tLib = useTranslations(LIB_FORMAT_NS);
  const estimate = metrics.estimateMinutes === null ? "—" : formatHm(metrics.estimateMinutes);
  return (
    <span data-task-metrics className={`tabular-nums ${className}`} title={metricsSummary(t, tLib, metrics)}>
      {t("estDaLam2", { estimate, value: formatHm(metrics.spentMinutes) })}
      <span className={metrics.overrun ? "font-semibold text-red-600" : metrics.remainingMinutes === null ? "" : "font-medium text-slate-700"}>
        {remainingLabel(tLib, metrics)}
      </span>
    </span>
  );
}

/** Thanh mảnh: đã làm (đậm) + sắp tới (nhạt) trên nền ước lượng; vượt → đỏ cả thanh. Không ước lượng → không vẽ. */
export function MetricsBar({ metrics, className = "" }: { metrics: TaskTimeMetrics; className?: string }) {
  const t = useTranslations("components.spaces.calendar.taskMetricsLine");
  const estimate = metrics.estimateMinutes;
  if (estimate === null) return null;
  const spent = Math.min(1, metrics.spentMinutes / estimate);
  const upcoming = Math.max(0, Math.min(1 - spent, metrics.upcomingMinutes / estimate));
  return (
    <span
      role="img"
      aria-label={t("daLamUocLuong", { value: Math.round((metrics.spentMinutes / estimate) * 100) })}
      className={`flex h-1 w-full overflow-hidden rounded-full bg-slate-100 ${className}`}
    >
      <span className={metrics.overrun ? "bg-red-500" : "bg-blue-500"} style={{ width: `${spent * 100}%` }} />
      <span className="bg-blue-200" style={{ width: `${upcoming * 100}%` }} />
    </span>
  );
}

/** Ô checklist "2/5" (subtask đã xong / tổng) — xong hết → xanh lá. */
export function ChecklistPill({ count }: { count: CalendarChecklistCount | null | undefined }) {
  const t = useTranslations("components.spaces.calendar.taskMetricsLine");
  if (!count || count.total === 0) return null;
  const complete = count.done === count.total;
  return (
    <span
      data-checklist-count
      title={t("checklistSubtaskDaXong", { done: count.done, total: count.total })}
      className={`inline-flex shrink-0 items-center gap-0.5 rounded px-1 text-[11px] font-medium tabular-nums ${
        complete ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
      }`}
    >
      <ListChecks size={12} aria-hidden />
      <span>
        {count.done}/{count.total}
      </span>
    </span>
  );
}

/** "Sắp tới 1h" — phút đã xếp lịch nhưng chưa diễn ra. */
export function UpcomingNote({ minutes }: { minutes: number }) {
  const t = useTranslations("components.spaces.calendar.taskMetricsLine");
  if (minutes <= 0) return null;
  return (
    <span data-task-upcoming className="tabular-nums text-slate-500">
      {t("sapToi", { value: formatHm(minutes) })}
    </span>
  );
}
