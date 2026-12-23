"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, RotateCw } from "lucide-react";
import { addDays, calendarWeekStart, type Ymd } from "@/lib/calendar-time";
import type { CalendarContext } from "@/lib/time-block-types";
import type { WeekChecklistItem, WeekTask, WorkWeekView } from "@/lib/work-week/types";
import { DailyReportPanel } from "./daily/daily-report-panel";
import { useWorkWeek } from "./use-work-week";
import { WeekTasksSection } from "./week-tasks-section";
import { WeekTimeByKind } from "./week-time-by-kind";
import { WorkWeekHeader } from "./work-week-header";
import { liveSummary } from "./work-week-format";
import { useTranslations } from "next-intl";

// Calendar → tab "Tuần làm việc" (docs/calendar/WORK-WEEK.md): 1 chỗ cập nhật hết trong tuần — tiến độ từng việc (% tay / checklist / giờ đã làm + đường theo ngày), Daily Report (cột phải; mobile ở dưới).
// URL: ?view=work-week&date=<T2 của tuần>&person=<id> (bỏ date khi là tuần này, bỏ person khi là tôi).

interface WorkWeekBoardProps {
  context: CalendarContext;
  initialPerson: string;
  initialWeekStart: Ymd;
  initialView: WorkWeekView | null;
  initialError: string | null;
  initialToday: Ymd;
}

function ErrorCard({ message, onRetry }: { message: string; onRetry: () => void }) {
  const t = useTranslations("components.calendar.workWeek.workWeekBoard");
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-700">
      <AlertTriangle size={16} aria-hidden className="shrink-0" />
      <span className="min-w-0 flex-1">{message}</span>
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 text-[12px] font-medium text-red-700 hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40"
      >
        <RotateCw size={13} aria-hidden /> {t("thuLai")}
      </button>
    </div>
  );
}

function LoadingSkeleton() {
  return (
    <div aria-hidden className="space-y-3">
      {[0, 1].map((i) => (
        <div key={i} className="h-40 animate-pulse rounded-lg border border-slate-200 bg-slate-100/70 motion-reduce:animate-none" />
      ))}
    </div>
  );
}

export function WorkWeekBoard({ context, initialPerson, initialWeekStart, initialView, initialError, initialToday }: WorkWeekBoardProps) {
  const t = useTranslations("components.calendar.workWeek.workWeekBoard");
  const meId = context.me.id;
  const [person, setPerson] = useState(initialPerson);
  const [weekStart, setWeekStart] = useState<Ymd>(initialWeekStart);
  const request = useMemo(() => ({ person, weekStart }), [person, weekStart]);
  const { view, error, loading, retry, setProgress, toggleChecklist, setChecklistProgress } = useWorkWeek({ request, initialView, initialError });
  const today = view?.today ?? initialToday;
  const currentWeek = calendarWeekStart(today);
  const people = context.viewable.length > 0 ? context.viewable : [context.me];

  // Giữ tab / tuần / người trên URL (replaceState — không gọi lại server; chia sẻ link được).
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("view", "work-week");
    if (weekStart === currentWeek) url.searchParams.delete("date");
    else url.searchParams.set("date", weekStart);
    if (person === meId) url.searchParams.delete("person");
    else url.searchParams.set("person", person);
    for (const legacy of ["week", "who", "people"]) url.searchParams.delete(legacy);
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, [weekStart, person, meId, currentWeek]);

  const onProgress = useCallback((task: WeekTask, percent: number) => void setProgress(task, percent, today), [setProgress, today]);
  const onChecklist = useCallback((item: WeekChecklistItem, done: boolean) => void toggleChecklist(item, done, today), [toggleChecklist, today]);
  const onChecklistProgress = useCallback(
    (item: WeekChecklistItem, percent: number) => void setChecklistProgress(item, percent, today),
    [setChecklistProgress, today],
  );

  // Đang tải tuần / người khác: vẫn hiện dữ liệu cũ (mờ) tới khi có số mới.
  const stale = !!view && (view.weekStart !== weekStart || view.person.id !== person);
  const viewed = view?.person ?? people.find((p) => p.id === person) ?? context.me;
  const personName = viewed.name;

  return (
    <div className="space-y-3" data-work-week>
      <WorkWeekHeader
        weekStart={weekStart}
        isCurrentWeek={weekStart === currentWeek}
        loading={loading}
        onShift={(n) => setWeekStart((w) => addDays(w, n * 7))}
        onToday={() => setWeekStart(currentWeek)}
        me={context.me}
        people={people}
        person={person}
        onPerson={setPerson}
        summary={view && !stale ? liveSummary(view) : null}
      />
      {error && !loading && <ErrorCard message={error} onRetry={retry} />}
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className={`min-w-0 space-y-3 transition-opacity motion-reduce:transition-none ${stale ? "pointer-events-none opacity-60" : ""}`} aria-busy={loading}>
          {view ? (
            <>
              <WeekTasksSection
                tasks={view.tasks}
                days={view.days}
                today={today}
                isSelf={view.isSelf}
                personName={view.person.name}
                onProgress={onProgress}
                onChecklist={onChecklist}
                onChecklistProgress={onChecklistProgress}
              />
              <WeekTimeByKind personId={view.person.id} weekStart={view.weekStart} />
            </>
          ) : loading ? (
            <LoadingSkeleton />
          ) : null}
        </div>
        <aside className="min-w-0 lg:sticky lg:top-3 lg:self-start" aria-label={t("dailyReportCua", { personName })}>
          <DailyReportPanel
            key={viewed.id}
            person={{ id: viewed.id, name: viewed.name, avatarUrl: viewed.avatarUrl ?? null }}
            isSelf={view ? view.isSelf : person === meId}
            today={today}
            weekStart={weekStart}
          />
        </aside>
      </div>
    </div>
  );
}
