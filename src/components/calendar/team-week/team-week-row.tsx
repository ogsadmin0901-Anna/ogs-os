"use client";

import Link from "next/link";
import { AlertTriangle, ArrowUpRight, ChevronDown, Flag, Target } from "lucide-react";
import { formatDayMonth, dayOfWeek, type Ymd, weekdayShort } from "@/lib/calendar-time";
import type { BurndownPoint } from "@/lib/work-week/burndown";
import { groupUnitsByProject, isUnitDone, isUnitOverdue, sortUnits, unitItemId, type TeamRow, type TeamStatus, type TeamWeekTask } from "@/lib/team-week/model";
import { projectGoalLine, type TeamGoalProject, type TeamWeekGoals } from "@/lib/team-week/weekly-goal-model";
import { OptionAvatar } from "@/components/ui/person-option";
import { AiChip } from "@/components/work-kind/assignee-kind-switch";
import { useIsAgentAssignee } from "@/components/work-kind/agent-ids-context";
import { RiskFlagBadge } from "@/components/spaces/risk-flag-badge";
import { projectHref } from "@/components/projects/project-ui";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import { useAppLocale } from "@/components/i18n/use-format";

// 1 dòng của tab "Toàn đội": người · trạng thái · % tuần so với nhịp (vạch) · burndown 7 ngày thu nhỏ · số việc. Bấm dòng →
// % từng việc (như "% hoàn thành từng việc" của Công việc tuần); bấm tên việc → side panel chi tiết.
// EXC-1840: chế độ "Theo người phụ trách" → việc chia nhóm theo dự án ("Không thuộc dự án" cuối); trong 1 dự án (chế độ "Theo dự
// án") → % chỉ tính việc trong dự án, có dòng chữ nhỏ nói rõ.

export const TEAM_STATUS = (tr: Translate): Record<TeamStatus, { label: string; color: string; chip: string }> => ({
  off: { label: tr("offTrack"), color: "#f43f5e", chip: "border-rose-200 bg-rose-50 text-rose-700" },
  risk: { label: tr("ruiRo"), color: "#f59e0b", chip: "border-amber-200 bg-amber-50 text-amber-800" },
  on: { label: tr("onTrack"), color: "#10b981", chip: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  upcoming: { label: tr("chuaToiTuan"), color: "#94a3b8", chip: "border-slate-200 bg-slate-50 text-slate-600" },
  idle: { label: tr("khongCoViec"), color: "#cbd5e1", chip: "border-slate-200 bg-slate-50 text-slate-500" },
});

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50";
const SPARK_W = 112;
const SPARK_H = 30;

export function StatusChip({ status }: { status: TeamStatus }) {
  const tr = useTranslations("components.calendar.teamWeek.teamWeekRow");
  const s = TEAM_STATUS(tr)[status];
  return (
    <span className={`inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${s.chip}`}>
      <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: s.color }} />
      {s.label}
    </span>
  );
}

/** Burndown thu nhỏ: % còn lại cuối ngày (liền) so với nhịp (đứt), 0–100%. */
export function Sparkline({ points, color, today }: { points: readonly BurndownPoint[]; color: string; today: Ymd }) {
  const x = (i: number) => (points.length > 1 ? (i / (points.length - 1)) * (SPARK_W - 4) + 2 : SPARK_W / 2);
  const y = (v: number) => 2 + ((100 - v) / 100) * (SPARK_H - 4);
  const ideal = points.map((p, i) => `${x(i)},${y(p.ideal)}`).join(" ");
  const actual = points.flatMap((p, i) => (p.remaining === null ? [] : [`${x(i)},${y(p.remaining)}`])).join(" ");
  const todayIndex = points.findIndex((p) => p.date === today);
  return (
    <svg width={SPARK_W} height={SPARK_H} viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} aria-hidden className="shrink-0 overflow-visible">
      <polyline points={ideal} fill="none" stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="3 3" />
      {todayIndex >= 0 && <line x1={x(todayIndex)} x2={x(todayIndex)} y1={0} y2={SPARK_H} stroke="#cbd5e1" strokeDasharray="2 2" />}
      {actual && <polyline points={actual} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
    </svg>
  );
}

/** Thanh % tuần + vạch "nên xong tới hôm nay". */
export function PaceBar({ percent, expected, color, label }: { percent: number | null; expected: number | null; color: string; label: string }) {
  const tr = useTranslations("components.calendar.teamWeek.teamWeekRow");
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? undefined}
      aria-valuetext={percent === null ? tr("khongCoViec") : `${percent}%${expected !== null ? tr("theoNhipNenXong", { expected }) : ""}`}
      className="relative h-2 w-full rounded-full bg-slate-100"
    >
      <div
        className="h-full w-full origin-left rounded-full transition-transform duration-500 motion-reduce:transition-none"
        style={{ transform: `scaleX(${(percent ?? 0) / 100})`, background: color }}
      />
      {expected !== null && (
        <span aria-hidden className="absolute -top-1 h-4 w-0.5 -translate-x-1/2 rounded bg-slate-700" style={{ left: `${expected}%` }} title={tr("nhip", { expected })} />
      )}
    </div>
  );
}

function UnitLine({ task, today, onOpenItem }: { task: TeamWeekTask; today: Ymd; onOpenItem: (id: string) => void }) {
  const locale = useAppLocale();
  const tr = useTranslations("components.calendar.teamWeek.teamWeekRow");
  const done = isUnitDone(task);
  const overdue = isUnitOverdue(task, today);
  const bar = done ? "bg-emerald-500" : overdue ? "bg-rose-500" : "bg-blue-600";
  const label = `${task.key} ${task.title}`;
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_3rem] items-center gap-x-3 gap-y-1 py-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(80px,40%)_3rem]" data-team-unit={`${task.kind}:${task.id}`}>
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => onOpenItem(unitItemId(task))}
            aria-haspopup="dialog"
            title={label}
            className={`block min-w-0 max-w-full truncate rounded text-left text-[12px] font-medium text-slate-800 hover:text-blue-700 hover:underline ${FOCUS}`}
          >
            {task.title}
          </button>
          {task.kind === "item" && <RiskFlagBadge item={task} typeName={task.typeName} className="h-4 w-4" />}
        </div>
        <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <span className="whitespace-nowrap font-mono">{task.key}</span>
          {task.deadline && (
            <span className={`inline-flex items-center gap-0.5 tabular-nums ${overdue ? "font-semibold text-rose-700" : ""}`}>
              {overdue ? <AlertTriangle size={11} aria-hidden /> : <Flag size={10} aria-hidden />}
              {formatDayMonth(task.deadline, locale)}
              {overdue && <span className="sr-only"> {tr("quaHan")}</span>}
            </span>
          )}
        </p>
      </div>
      <div className="order-last col-span-2 h-1.5 overflow-hidden rounded-full bg-slate-100 sm:order-none sm:col-span-1" aria-hidden>
        <div className={`h-full w-full origin-left rounded-full ${bar}`} style={{ transform: `scaleX(${task.progress / 100})` }} />
      </div>
      <span className="text-right text-[12px] font-semibold tabular-nums text-slate-700">{task.progress}%</span>
    </li>
  );
}

function UnitList({ units, today, onOpenItem }: { units: readonly TeamWeekTask[]; today: Ymd; onOpenItem: (id: string) => void }) {
  return (
    <ul className="divide-y divide-slate-100 rounded-md border border-slate-200 bg-white px-3">
      {units.map((t) => (
        <UnitLine key={`${t.kind}:${t.id}`} task={t} today={today} onOpenItem={onOpenItem} />
      ))}
    </ul>
  );
}

/** EXC-1877: "Định hướng: …" (1 dòng, cắt …) ở đầu nhóm dự án — bấm mở Goal tuần của dự án; chưa có Goal tuần thì chỉ ghi chữ. */
function ProjectGoalLine({ project, onOpen }: { project: TeamGoalProject; onOpen: (project: TeamGoalProject) => void }) {
  const tr = useTranslations("components.calendar.teamWeek.teamWeekRow");
  const line = projectGoalLine(project);
  if (!line.clickable) {
    return (
      <p className="mb-1 truncate text-[11px] text-slate-500" data-team-project-goal={project.id} data-goal-empty>
        {line.text}
      </p>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onOpen(project)}
      aria-haspopup="dialog"
      title={project.direction ?? line.text}
      aria-label={tr("goalTuanCuaDuAn", { name: project.name, text: line.text })}
      className={`mb-1 flex w-full min-w-0 items-center gap-1 rounded text-left text-[11px] text-slate-600 hover:text-blue-700 ${FOCUS}`}
      data-team-project-goal={project.id}
    >
      <Target size={12} aria-hidden className="shrink-0 text-blue-600" />
      <span className="min-w-0 truncate hover:underline">{line.text}</span>
    </button>
  );
}

interface TeamWeekRowProps {
  row: TeamRow;
  today: Ymd;
  weekStart: Ymd;
  open: boolean;
  onToggle: () => void;
  onOpenItem: (id: string) => void;
  /** EXC-1797: nút "Goal tuần" mở hộp thoại Goal tuần của người này (tab Toàn đội). */
  onOpenGoal?: () => void;
  /** EXC-1877: bấm định hướng ở đầu 1 nhóm dự án → hộp thoại Goal tuần chỉ của dự án đó. */
  onOpenProjectGoal?: (project: TeamGoalProject) => void;
  /** Phân biệt khi 1 người hiện ở nhiều dự án (id vùng mở rộng không trùng). */
  groupKey?: string;
  /** Chế độ người: có dự án của từng việc → mở ra chia việc theo dự án; null / không truyền → 1 danh sách. */
  goals?: TeamWeekGoals | null;
  /** Dòng chữ nhỏ dưới % (vd "Chỉ tính việc trong dự án này"). */
  scopeNote?: string;
}

export function TeamWeekRow({ row, today, weekStart, open, onToggle, onOpenItem, onOpenGoal, onOpenProjectGoal, groupKey, goals, scopeNote }: TeamWeekRowProps) {
  const locale = useAppLocale();
  const tlTeamWeek = useTranslations("common.teamWeek");
  const tr = useTranslations("components.calendar.teamWeek.teamWeekRow");
  const { person, tasks } = row.member;
  // OGS-118: dòng của tài khoản agent (Toàn đội ở chế độ Agent AI / Tất cả) → chip "AI" cạnh tên.
  const isAgent = useIsAgentAssignee(person.id);
  const s = row.stats;
  const style = TEAM_STATUS(tr)[s.status];
  const panelId = `team-row-${groupKey ? `${groupKey}-` : ""}${person.id}`;
  const gapText = s.gap === null || s.gap === 0 ? null : s.gap > 0 ? tr("vuot", { gap: s.gap }) : tr("thieu", { value: -s.gap });
  const weekHref = `/calendar?view=work-week&person=${person.id}&date=${weekStart}`;
  return (
    <li className="border-b border-slate-100 last:border-b-0" data-team-person={person.id} data-team-status={s.status}>
      <div className="flex min-w-0 items-stretch">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        disabled={s.units.length === 0}
        className={`grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-3 py-2.5 text-left transition-colors hover:bg-slate-50 disabled:cursor-default disabled:hover:bg-transparent md:grid-cols-[minmax(150px,1.1fr)_96px_minmax(160px,1.6fr)_112px_minmax(120px,0.9fr)_16px] ${FOCUS}`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <OptionAvatar name={person.name} avatarUrl={person.avatarUrl} className="h-7 w-7 text-[10px]" />
          <span className="min-w-0 truncate text-[13px] font-semibold text-slate-800">{person.name}</span>
          {isAgent && <AiChip />}
        </span>
        <span className="justify-self-end md:justify-self-start">
          <StatusChip status={s.status} />
        </span>
        <span className="col-span-2 flex min-w-0 items-center gap-2 md:col-span-1">
          <span className="w-10 shrink-0 text-right text-[14px] font-semibold tabular-nums text-slate-900">{s.percent === null ? "—" : `${s.percent}%`}</span>
          <span className="min-w-0 flex-1">
            <PaceBar percent={s.percent} expected={s.expected} color={style.color} label={tr("tienDoTuanCua", { name: person.name })} />
            <span className="mt-1 block truncate text-[11px] text-slate-500">
              {tasks === null ? (
                <span className="text-rose-700">{tr("khongTaiDuoc")}</span>
              ) : s.expected === null ? (
                s.units.length ? tr("tuanChuaBatDau") : tr("khongCoViecTrongTuan")
              ) : (
                <>
                  {tr("nhip2")} <span className="font-semibold tabular-nums text-slate-700">{s.expected}%</span>
                  {gapText && <span className={s.gap! > 0 ? "text-emerald-700" : "text-rose-700"}> {tr("diem", { gapText })}</span>}
                </>
              )}
            </span>
            {scopeNote && <span className="block truncate text-[11px] italic text-slate-500">{scopeNote}</span>}
          </span>
        </span>
        <span className="hidden md:block">{s.units.length > 0 && <Sparkline points={s.points} color={style.color} today={today} />}</span>
        <span className="col-span-2 flex flex-wrap items-center gap-x-2 text-[12px] text-slate-600 md:col-span-1">
          <span className="tabular-nums">
            <span className="font-semibold text-slate-800">{s.units.length}</span> {tr("viec")}
          </span>
          <span className="tabular-nums">{tr("xong", { doneCount: s.doneCount })}</span>
          {s.overdueCount > 0 && (
            <span className="inline-flex items-center gap-0.5 font-semibold tabular-nums text-rose-700">
              <AlertTriangle size={12} aria-hidden />
              {tr("quaHan2", { overdueCount: s.overdueCount })}
            </span>
          )}
        </span>
        <ChevronDown
          size={16}
          aria-hidden
          className={`hidden text-slate-400 transition-transform motion-reduce:transition-none md:block ${open ? "rotate-180" : ""} ${s.units.length === 0 ? "invisible" : ""}`}
        />
      </button>
      {onOpenGoal && (
        <button
          type="button"
          onClick={onOpenGoal}
          aria-haspopup="dialog"
          aria-label={tr("goalTuanCua", { name: person.name })}
          title={tr("goalTuanCua", { name: person.name })}
          className={`my-2 mr-2 inline-flex shrink-0 items-center gap-1 self-start rounded-md border border-slate-200 px-2 py-1 text-[12px] font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 md:self-center ${FOCUS}`}
          data-team-goal={person.id}
        >
          <Target size={13} aria-hidden className="text-blue-600" />
          <span className="hidden sm:inline">{tr("goalTuan")}</span>
        </button>
      )}
      </div>
      {open && s.units.length > 0 && (
        <div id={panelId} className="border-t border-slate-100 bg-slate-50/60 px-3 pb-3 pt-2 md:pl-12">
          <div className="mb-1 flex items-center justify-between gap-2">
            <p className="text-[12px] font-semibold text-slate-700">{tr("hoanThanhTungViec")}</p>
            <Link href={weekHref} className={`inline-flex items-center gap-0.5 rounded text-[12px] font-medium text-blue-700 hover:underline ${FOCUS}`}>
              {tr("congViecTuanCua", { value: person.name.split(" ").slice(-1)[0] })} <ArrowUpRight size={13} aria-hidden />
            </Link>
          </div>
          {goals ? (
            <div className="space-y-2">
              {groupUnitsByProject(s.units, goals).map((g) => (
                <section key={g.project?.id ?? "none"} aria-label={g.project?.name ?? tlTeamWeek("NO_PROJECT_LABEL")} data-team-unit-group={g.project?.id ?? "none"}>
                  <h5 className="mb-0.5 flex items-baseline gap-1.5 text-[12px] font-semibold text-slate-700">
                    {g.project ? (
                      <Link href={projectHref(g.project.spaceId, g.project.id)} className={`min-w-0 truncate rounded hover:text-blue-700 hover:underline ${FOCUS}`}>
                        {g.project.name}
                      </Link>
                    ) : (
                      <span className="text-slate-500">{tlTeamWeek("NO_PROJECT_LABEL")}</span>
                    )}
                    <span className="shrink-0 font-normal tabular-nums text-slate-500">{tr("viec2", { length: g.items.length })}</span>
                  </h5>
                  {g.project && onOpenProjectGoal && <ProjectGoalLine project={g.project} onOpen={onOpenProjectGoal} />}
                  <UnitList units={g.items} today={today} onOpenItem={onOpenItem} />
                </section>
              ))}
            </div>
          ) : (
            <UnitList units={sortUnits(s.units)} today={today} onOpenItem={onOpenItem} />
          )}
          <p className="mt-1.5 text-[11px] text-slate-500">
            {tr("daXongCuoiNgay", { value: s.points.map((p) => `${weekdayShort(dayOfWeek(p.date), locale)} ${p.remaining === null ? "—" : `${100 - p.remaining}%`}`).join(" · ") })}
          </p>
        </div>
      )}
    </li>
  );
}
