"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, RotateCw, Users } from "lucide-react";
import { getTeamWeek } from "@/actions/team-week";
import { actionErrorMessage } from "@/lib/action-error";
import { addDays, calendarWeekStart, type Ymd } from "@/lib/calendar-time";
import {
  BEHIND_SLIGHT,
  buildProjectRows,
  buildTeamRows,
  countByStatus,
  filterTeamRows,
  teamAverage,
  type TeamFilter,
  type TeamGroupMode,
  teamViewWithRiskFlag,
  type TeamRow,
  type TeamWeekView,
} from "@/lib/team-week/model";
import { GOAL_LOAD_ERROR } from "@/lib/team-week/weekly-goal-model";
import { useRoadmapPanel } from "@/components/roadmap/roadmap-panel-host";
import type { RiskFlagChange } from "@/lib/work-item-risk-model";
import { weekLabel } from "@/components/calendar/work-week/work-week-format";
import { TEAM_STATUS, TeamWeekRow } from "./team-week-row";
import { TeamProjectRowView } from "./team-project-row";
import { WeeklyGoalDialog } from "@/components/calendar/weekly-goal/weekly-goal-dialog";

// Calendar → tab "Toàn đội" (?view=team&date=<T2>): công việc tuần của mọi người mình xem được — mỗi người 1 dòng với % tuần
// so với nhịp, On track / Rủi ro / Off track (src/lib/team-week/model.ts). Chỉ xem; bấm tên việc → side panel chi tiết.
// EXC-1840 (thay cách gom "mỗi dự án 1 nhóm" của EXC-1797): nút chuyển "Theo người phụ trách" (mặc định) | "Theo dự án" (&group=project).
//  - Theo người: mỗi người 1 dòng; mở ra = việc chia theo dự án. Nút "Goal tuần" mở hộp thoại Goal tuần của người đó.
//  - Theo dự án: mỗi dự án có việc 1 dòng (A→Z, "Không thuộc dự án" cuối); mở ra = định hướng Goal tuần + từng người, % chỉ trong dự án.
// Bộ lọc trạng thái lọc theo đúng thứ đang hiện ở dòng (người / dự án — G5).

const NAV_BTN =
  "flex h-8 w-8 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50";

const GROUP_MODES: { key: TeamGroupMode; label: string }[] = [
  { key: "person", label: "Theo người phụ trách" },
  { key: "project", label: "Theo dự án" },
];

const SEGMENT = (on: boolean) =>
  `rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 ${
    on ? "bg-blue-50 text-blue-700" : "text-slate-600 hover:bg-slate-50"
  }`;

const FILTERS: { key: TeamFilter; label: string }[] = [
  { key: "all", label: "Tất cả" },
  { key: "off", label: TEAM_STATUS.off.label },
  { key: "risk", label: TEAM_STATUS.risk.label },
  { key: "on", label: TEAM_STATUS.on.label },
];

interface TeamWeekBoardProps {
  initialView: TeamWeekView | null;
  initialError: string | null;
  initialWeekStart: Ymd;
  initialGroup: TeamGroupMode;
  today: Ymd;
}

type Loaded = { view: TeamWeekView | null; error: string | null };

export function TeamWeekBoard({ initialView, initialError, initialWeekStart, initialGroup, today }: TeamWeekBoardProps) {
  const [weekStart, setWeekStart] = useState<Ymd>(initialWeekStart);
  const [loaded, setLoaded] = useState<Loaded>({ view: initialView, error: initialError });
  const [loading, setLoading] = useState(false);
  const [reload, setReload] = useState(0);
  const [filter, setFilter] = useState<TeamFilter>("all");
  const [group, setGroup] = useState<TeamGroupMode>(initialGroup);
  const [openId, setOpenId] = useState<string | null>(null);
  const [showIdle, setShowIdle] = useState(false);
  // EXC-1877: `project` = mở từ định hướng của 1 nhóm dự án → hộp thoại chỉ có dự án đó.
  const [goalPerson, setGoalPerson] = useState<{ id: string; name: string; project?: { id: string; name: string } } | null>(null);
  // Gắn / gỡ cờ rủi ro trong panel → icon trên dòng việc đổi ngay (EXC-1885); cờ không đổi trạng thái On track / Rủi ro.
  const applyRiskFlag = useCallback((change: RiskFlagChange) => {
    setLoaded((prev) => (prev.view ? { ...prev, view: teamViewWithRiskFlag(prev.view, change) } : prev));
  }, []);
  const panel = useRoadmapPanel({ onClose: () => setReload((n) => n + 1), onRiskFlagChange: applyRiskFlag });
  const first = useRef(true);
  const currentWeek = calendarWeekStart(today);

  useEffect(() => {
    if (first.current && initialView?.weekStart === weekStart) {
      first.current = false;
      return;
    }
    first.current = false;
    let alive = true;
    setLoading(true);
    getTeamWeek({ weekStart })
      .then((view) => alive && setLoaded({ view, error: null }))
      .catch((err: unknown) => alive && setLoaded((prev) => ({ view: prev.view, error: actionErrorMessage(err, "Không tải được công việc của đội") })))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [weekStart, reload, initialView?.weekStart]);

  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("view", "team");
    if (weekStart === currentWeek) url.searchParams.delete("date");
    else url.searchParams.set("date", weekStart);
    if (group === "project") url.searchParams.set("group", "project");
    else url.searchParams.delete("group");
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, [weekStart, currentWeek, group]);

  const view = loaded.view;
  const rows = useMemo(() => (view ? buildTeamRows(view) : []), [view]);
  const projectRows = useMemo(() => (view?.goals ? buildProjectRows(view) : []), [view]);
  const byProject = group === "project";
  const counts = useMemo(() => countByStatus(byProject ? projectRows : rows), [byProject, projectRows, rows]);
  const avg = teamAverage(rows);
  const active = rows.filter((r) => r.stats.status !== "idle");
  const idle = rows.filter((r) => r.stats.status === "idle");
  const shown = filterTeamRows(active, filter);
  const shownProjects = filterTeamRows(projectRows, filter);
  const stale = !!view && view.weekStart !== weekStart;
  const projectCount = projectRows.filter((r) => r.project !== null).length;

  const renderRows = (list: readonly TeamRow[]) => (
    <ul aria-label="Mỗi người một dòng">
      {list.map((row) => {
        const key = `person:${row.member.person.id}`;
        return (
          <TeamWeekRow
            key={key}
            row={row}
            today={view!.today}
            weekStart={view!.weekStart}
            open={openId === key}
            goals={view!.goals}
            onToggle={() => setOpenId(openId === key ? null : key)}
            onOpenItem={(id) => void panel.openItem(id)}
            onOpenGoal={() => setGoalPerson({ id: row.member.person.id, name: row.member.person.name })}
            onOpenProjectGoal={(p) => setGoalPerson({ id: row.member.person.id, name: row.member.person.name, project: { id: p.id, name: p.name } })}
          />
        );
      })}
    </ul>
  );

  const emptyNote = (
    <p className="px-3 py-8 text-center text-[13px] text-slate-500">
      {active.length === 0 ? "Tuần này chưa ai có việc." : byProject ? "Không có dự án nào ở trạng thái này." : "Không có ai ở trạng thái này."}
    </p>
  );

  const idleToggle = (list: readonly TeamRow[]) =>
    list.length > 0 && (
      <div className="border-t border-slate-200 px-3 py-2">
        <button
          type="button"
          onClick={() => setShowIdle((v) => !v)}
          aria-expanded={showIdle}
          className="rounded text-[12px] font-medium text-slate-600 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
        >
          {showIdle ? "Ẩn" : "Hiện"} {list.length} người không có việc trong tuần
        </button>
        {showIdle && <p className="mt-1 text-[12px] text-slate-500">{list.map((r) => r.member.person.name).join(" · ")}</p>}
      </div>
    );

  return (
    <div className="min-w-0 space-y-3" data-team-week>
      <header className="flex flex-wrap items-center gap-x-2 gap-y-2 rounded-lg border border-slate-200 bg-white p-2.5 sm:p-3">
        <div className="flex items-center">
          <button type="button" onClick={() => setWeekStart((w) => addDays(w, -7))} aria-label="Tuần trước" className={NAV_BTN}>
            <ChevronLeft size={18} aria-hidden />
          </button>
          <h2 aria-live="polite" className="min-w-[10.5rem] px-1 text-center text-[15px] font-semibold tabular-nums text-slate-900">
            {weekLabel(weekStart)}
          </h2>
          <button type="button" onClick={() => setWeekStart((w) => addDays(w, 7))} aria-label="Tuần sau" className={NAV_BTN}>
            <ChevronRight size={18} aria-hidden />
          </button>
        </div>
        <button
          type="button"
          onClick={() => setWeekStart(currentWeek)}
          disabled={weekStart === currentWeek}
          className="h-8 rounded-md border border-slate-300 bg-white px-3 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 disabled:cursor-default disabled:border-slate-200 disabled:text-slate-500 disabled:hover:bg-white"
        >
          Tuần này
        </button>
        {loading && <Loader2 size={16} aria-label="Đang tải" className="animate-spin text-slate-500 motion-reduce:animate-none" />}
        <div role="group" aria-label="Gom theo" className="flex flex-wrap gap-1 rounded-lg border border-slate-200 p-0.5">
          {GROUP_MODES.map((m) => (
            <button
              key={m.key}
              type="button"
              aria-pressed={group === m.key}
              onClick={() => {
                setGroup(m.key);
                setOpenId(null);
              }}
              data-team-group={m.key}
              className={SEGMENT(group === m.key)}
            >
              {m.label}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Lọc theo trạng thái" className="flex w-full flex-wrap gap-1 rounded-lg border border-slate-200 p-0.5 sm:ml-auto sm:w-auto">
          {FILTERS.map((f) => {
            const n = f.key === "all" ? (byProject ? projectRows.length : active.length) : counts[f.key];
            const on = filter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                aria-pressed={on}
                onClick={() => setFilter(f.key)}
                data-team-filter={f.key}
                className={SEGMENT(on)}
              >
                {f.label} <span className="tabular-nums">{n}</span>
              </button>
            );
          })}
        </div>
      </header>

      {loaded.error && (
        <p role="alert" className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-700">
          {loaded.error}
          <button type="button" onClick={() => setReload((n) => n + 1)} className="ml-auto inline-flex items-center gap-1 rounded font-medium hover:underline">
            <RotateCw size={13} aria-hidden /> Thử lại
          </button>
        </p>
      )}

      {view && (
        <section
          aria-labelledby="team-week-heading"
          aria-busy={loading}
          className={`rounded-lg border border-slate-200 bg-white transition-opacity motion-reduce:transition-none ${stale ? "opacity-60" : ""}`}
        >
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-slate-200 px-3 py-2.5">
            <h3 id="team-week-heading" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-800">
              <Users size={15} aria-hidden className="text-blue-600" />
              Công việc của đội{" "}
              <span className="font-normal tabular-nums text-slate-500">
                ({active.length} người có việc{byProject && view.goals ? ` · ${projectCount} dự án` : ""})
              </span>
            </h3>
            {avg !== null && (
              <p className="text-[12px] text-slate-600">
                TB đội <span className="font-semibold tabular-nums text-slate-900">{avg}%</span>
              </p>
            )}
            <p className="text-[11px] text-slate-500 sm:ml-auto">
              % = phần việc làm trong tuần (tính từ % lúc vào tuần) · vạch đen = nhịp nên xong tới hôm nay · chậm &gt; {BEHIND_SLIGHT} điểm % là Off track · có việc quá hạn là Rủi ro
            </p>
          </div>
          {view.goals === null && (
            <p role="alert" className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2 text-[12px] text-rose-700">
              {GOAL_LOAD_ERROR}
              <button type="button" onClick={() => setReload((n) => n + 1)} className="inline-flex items-center gap-1 rounded font-medium hover:underline">
                <RotateCw size={12} aria-hidden /> Thử lại
              </button>
            </p>
          )}
          {byProject ? (
            view.goals &&
            (shownProjects.length === 0 ? (
              emptyNote
            ) : (
              <ul aria-label="Mỗi dự án một dòng">
                {shownProjects.map((row) => {
                  const key = `project:${row.project?.id ?? "none"}`;
                  return (
                    <TeamProjectRowView
                      key={key}
                      row={row}
                      today={view.today}
                      weekStart={view.weekStart}
                      open={openId === key}
                      onToggle={() => setOpenId(openId === key ? null : key)}
                      onOpenItem={(id) => void panel.openItem(id)}
                      onOpenGoal={setGoalPerson}
                    />
                  );
                })}
              </ul>
            ))
          ) : (
            <>
              {shown.length === 0 ? emptyNote : renderRows(shown)}
              {filter === "all" && idleToggle(idle)}
            </>
          )}
        </section>
      )}
      {panel.element}
      {goalPerson && view && <WeeklyGoalDialog person={goalPerson} project={goalPerson.project} weekStart={view.weekStart} onClose={() => setGoalPerson(null)} />}
    </div>
  );
}
