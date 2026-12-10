"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronDown, ListChecks } from "lucide-react";
import { getWorkWeek } from "@/actions/work-week";
import { useStoredFlag } from "@/components/spaces/calendar/calendar-hooks";
import type { Ymd } from "@/lib/calendar-time";
import type { WorkWeekView } from "@/lib/work-week/types";
import { buildTeamRows } from "@/lib/team-week/model";
import { TeamWeekRow } from "@/components/calendar/team-week/team-week-row";
import { useRoadmapPanel } from "@/components/roadmap/roadmap-panel-host";
import { withRiskFlagChange, type RiskFlagChange } from "@/lib/work-item-risk-model";
import { useTranslations } from "next-intl";

// Khung "Tiến độ công việc tuần" của tab Calendar (QMSDEV-65): 1 dòng giống từng người ở tab Toàn đội
// (trạng thái · % so với nhịp · burndown thu nhỏ · số việc); bấm dòng → % từng việc, bấm tên việc → chi tiết.

export function WeekProgressSummary({ person, weekStart, meId }: { person: string; weekStart: Ymd; meId: string }) {
  const t = useTranslations("components.calendar.workWeek.weekProgressSummary");
  const [view, setView] = useState<WorkWeekView | null>(null);
  const [error, setError] = useState(false);
  const [version, setVersion] = useState(0);
  const [open, setOpen] = useState(false);
  // Gắn / gỡ cờ rủi ro trong panel → icon trên dòng việc đổi ngay (EXC-1885).
  const applyRiskFlag = useCallback((change: RiskFlagChange) => {
    setView((v) => {
      if (!v) return v;
      const tasks = withRiskFlagChange(v.tasks, change);
      return tasks === v.tasks ? v : { ...v, tasks: [...tasks] };
    });
  }, []);
  const panel = useRoadmapPanel({ onClose: () => setVersion((v) => v + 1), onRiskFlagChange: applyRiskFlag });
  const [collapsed, setCollapsed] = useStoredFlag("calendar-week-progress-collapsed", false);

  useEffect(() => {
    let alive = true;
    setError(false);
    getWorkWeek({ person, weekStart })
      .then((data) => {
        if (alive) setView(data);
      })
      .catch(() => {
        if (alive) setError(true);
      });
    return () => {
      alive = false;
    };
  }, [person, weekStart, version]);

  const stale = view !== null && (view.weekStart !== weekStart || view.person.id !== person);
  const detailHref = `/calendar?view=week&date=${weekStart}${person === meId ? "" : `&person=${encodeURIComponent(person)}`}`;

  return (
    <section
      aria-label={t("tienDoCongViecTuan")}
      className="min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
      data-week-progress-summary
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          aria-expanded={!collapsed}
          className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-[12px] font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
        >
          <ListChecks size={14} aria-hidden className="text-blue-600" />
          {t("tienDoCongViecTuan")}
          <ChevronDown size={14} aria-hidden className={`transition-transform motion-reduce:transition-none ${collapsed ? "-rotate-90" : ""}`} />
        </button>
        <Link
          href={detailHref}
          className="ml-auto inline-flex items-center gap-0.5 text-[12px] font-medium text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
        >
          {t("xemChiTiet")} <ArrowUpRight size={13} aria-hidden />
        </Link>
      </div>
      {!collapsed && (
        <div className={`mt-2 ${stale ? "opacity-50 transition-opacity motion-reduce:transition-none" : ""}`}>
          {error ? (
            <p className="flex items-center gap-2 text-[12px] text-rose-700" role="alert">
              {t("khongTaiDuocTienDo")}
              <button type="button" onClick={() => setVersion((v) => v + 1)} className="font-medium text-blue-700 hover:underline">
                {t("thuLai")}
              </button>
            </p>
          ) : !view ? (
            <div className="h-[120px] animate-pulse rounded-md bg-slate-50 motion-reduce:animate-none" />
          ) : view.tasks.length === 0 ? (
            <p className="text-[12px] text-slate-500">{t("tuanNayChuaCoViec")}</p>
          ) : (
            <ul className="-mx-3 -mb-2">
              {buildTeamRows({ members: [{ person: view.person, tasks: view.tasks }], days: view.days, today: view.today }).map((row) => (
                <TeamWeekRow
                  key={row.member.person.id}
                  row={row}
                  today={view.today}
                  weekStart={view.weekStart}
                  open={open}
                  onToggle={() => setOpen((v) => !v)}
                  onOpenItem={(id) => void panel.openItem(id)}
                />
              ))}
            </ul>
          )}
        </div>
      )}
      {panel.element}
    </section>
  );
}
