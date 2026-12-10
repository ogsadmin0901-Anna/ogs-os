"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, RotateCw, Target } from "lucide-react";
import { getPersonWeeklyGoal } from "@/actions/weekly-goal";
import type { Ymd } from "@/lib/calendar-time";
import { formatAmount } from "@/lib/projects/format";
import { GOAL_LOAD_ERROR, goalDialogTitle, noProjectMessage, type PersonWeeklyGoal, type WeeklyGoalProject } from "@/lib/team-week/weekly-goal-model";
import { GoalModal } from "@/components/goals/goal-modal";
import { RiskFlagBadge } from "@/components/spaces/risk-flag-badge";
import { projectHref, taskStatusLabel, taskStatusTone, workItemHref } from "@/components/projects/project-ui";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";

// Hộp thoại "Goal tuần · <người> · <dd/mm>–<dd/mm>" (EXC-1797 mục 5) — dùng chung tab Toàn đội + dải Goal tuần của Calendar.
// Mỗi dự án người đó có = 1 khối: định hướng tuần, chỉ tiêu (Đặt · Đạt), US đã chọn cho tuần (US của người này lên đầu). Chỉ xem.

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50";

export interface WeeklyGoalState {
  data: PersonWeeklyGoal | null;
  error: boolean;
  loading: boolean;
  retry: () => void;
}

/** Goal tuần của `person` trong tuần `weekStart`; `null` = chưa cần tải. `projectId` (EXC-1877) = chỉ 1 dự án. */
export function useWeeklyGoal(person: string | null, weekStart: Ymd, projectId: string | null = null): WeeklyGoalState {
  const [data, setData] = useState<PersonWeeklyGoal | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!person) return;
    let alive = true;
    setLoading(true);
    setError(false);
    getPersonWeeklyGoal({ person, weekStart, ...(projectId ? { projectId } : {}) })
      .then((next) => alive && setData(next))
      .catch(() => alive && setError(true))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [person, weekStart, projectId, version]);

  const retry = useCallback(() => setVersion((v) => v + 1), []);
  // Dữ liệu của người / tuần khác (đang đổi) thì coi như chưa có.
  const fresh = data && person && data.person.id === person && data.weekStart === weekStart && data.projectId === projectId ? data : null;
  return { data: fresh, error, loading: loading || (!fresh && !error && !!person), retry };
}

function TargetTable({ project }: { project: WeeklyGoalProject }) {
  const locale = useAppLocale();
  const tr = useTranslations("components.calendar.weeklyGoal.weeklyGoalDialog");
  if (project.targets.length === 0) return null;
  return (
    <table className="w-full table-fixed border-collapse text-[12px]">
      <thead>
        <tr className="border-b border-slate-200 text-left text-[11px] font-semibold text-slate-500">
          <th scope="col" className="py-1 pr-2 font-semibold">{tr("chiTieu")}</th>
          <th scope="col" className="w-[5.5rem] py-1 pr-2 text-right font-semibold sm:w-28">{tr("datTuanNay")}</th>
          <th scope="col" className="w-[4.5rem] py-1 text-right font-semibold sm:w-24">{tr("dat")}</th>
        </tr>
      </thead>
      <tbody>
        {project.targets.map((t) => (
          <tr key={t.key} className="border-b border-slate-100 last:border-b-0">
            <td className="break-words py-1.5 pr-2 text-slate-800">{t.name}</td>
            <td className="py-1.5 pr-2 text-right tabular-nums text-slate-700">{formatAmount(t.planned, t.unit ?? "", locale)}</td>
            <td className="py-1.5 text-right font-semibold tabular-nums text-slate-900">
              {project.checkedIn ? formatAmount(t.achieved, t.unit ?? "", locale) : "—"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ItemList({ project, personName }: { project: WeeklyGoalProject; personName: string }) {
  const tWorkStatus = useTranslations("common.workStatus");
  const tr = useTranslations("components.calendar.weeklyGoal.weeklyGoalDialog");
  if (project.items.length === 0) return project.direction ? <p className="text-[12px] text-slate-500">{tr("chuaChonUSChoTuan")}</p> : null;
  return (
    <div>
      <p className="mb-1 text-[12px] font-semibold text-slate-700">
        {tr("uSDaChonChoTuan")}
        <span className="tabular-nums">
          {tr("xongUS", { doneCount: project.doneCount, length: project.items.length })}
        </span>
      </p>
      <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
        {project.items.map((item) => {
          const href = item.spaceId ? workItemHref(item.spaceId, item.id) : null;
          const label = (
            <>
              {item.key && <span className="mr-1.5 whitespace-nowrap font-mono text-[11px] text-slate-500">{item.key}</span>}
              <span className="text-slate-800">{item.title}</span>
            </>
          );
          return (
            <li key={item.id} className={`flex flex-wrap items-center gap-x-2 gap-y-1 px-2.5 py-1.5 ${item.mine ? "bg-blue-50/60" : ""}`} data-goal-item={item.id}>
              <span className="min-w-0 flex-1 basis-48 break-words text-[12px]">
                {href ? (
                  <Link href={href} className={`rounded hover:text-blue-700 hover:underline ${FOCUS}`}>
                    {label}
                  </Link>
                ) : (
                  label
                )}
                <RiskFlagBadge item={item} typeName={item.typeName} className="ml-1 h-4 w-4 align-middle" />
              </span>
              <span className="text-[11px] text-slate-500">
                {item.assignee ? item.assignee.name : tr("chuaGiao")}
                {item.mine && <span className="sr-only"> {tr("viecCua", { personName })}</span>}
              </span>
              <span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold ${taskStatusTone(item.status)}`}>{taskStatusLabel(tWorkStatus, item.status)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ProjectBlock({ project, personName }: { project: WeeklyGoalProject; personName: string }) {
  const tlLibText = useTranslations("common.libText");
  return (
    <section className="space-y-2 border-b border-slate-100 pb-4 last:border-b-0 last:pb-0" data-goal-project={project.id}>
      <h3 className="flex min-w-0 items-center gap-1.5 text-[14px] font-semibold text-slate-900">
        <Target size={15} aria-hidden className="shrink-0 text-blue-600" />
        <Link href={projectHref(project.spaceId, project.id)} className={`min-w-0 break-words rounded hover:text-blue-700 hover:underline ${FOCUS}`}>
          {project.name}
        </Link>
      </h3>
      {project.direction ? (
        <p className="whitespace-pre-line break-words text-[13px] text-slate-700">{project.direction}</p>
      ) : (
        <p className="text-[13px] text-slate-500">{tlLibText("NO_DIRECTION")}</p>
      )}
      <TargetTable project={project} />
      <ItemList project={project} personName={personName} />
    </section>
  );
}

interface WeeklyGoalDialogProps {
  /** Người cần xem — tên dùng cho tiêu đề tới khi tải xong. */
  person: { id: string; name: string };
  weekStart: Ymd;
  onClose: () => void;
  /** Dữ liệu đã tải sẵn (dải trên Calendar) — không có thì hộp thoại tự tải. */
  state?: WeeklyGoalState;
  /** EXC-1877 (G4): chỉ hiện khối của dự án này — tiêu đề "Goal tuần · <Tên dự án> · dd/mm–dd/mm". */
  project?: { id: string; name: string } | null;
}

export function WeeklyGoalDialog({ person, weekStart, onClose, state, project }: WeeklyGoalDialogProps) {
  const tlLibText = useTranslations("common.libText");
  const tr = useTranslations("components.calendar.weeklyGoal.weeklyGoalDialog");
  const own = useWeeklyGoal(state ? null : person.id, weekStart, project?.id ?? null);
  const goal = state ?? own;
  const name = goal.data?.person.name ?? person.name;
  return (
    <GoalModal open title={goalDialogTitle(project?.name ?? name, weekStart)} onClose={onClose} width="max-w-2xl">
      <div className="space-y-4" data-weekly-goal-dialog>
        {goal.data ? (
          goal.data.projects.length === 0 ? (
            <p className="py-4 text-center text-[13px] text-slate-500">{noProjectMessage(name)}</p>
          ) : (
            goal.data.projects.map((p) => <ProjectBlock key={p.id} project={p} personName={name} />)
          )
        ) : goal.error ? (
          <p role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-700">
            {tlLibText("GOAL_LOAD_ERROR")}
            <button type="button" onClick={goal.retry} className={`ml-auto inline-flex items-center gap-1 rounded font-medium hover:underline ${FOCUS}`}>
              <RotateCw size={13} aria-hidden /> {tr("thuLai")}
            </button>
          </p>
        ) : (
          <p className="flex items-center justify-center gap-2 py-6 text-[13px] text-slate-500" role="status">
            <Loader2 size={16} aria-hidden className="animate-spin motion-reduce:animate-none" /> {tr("dangTaiGoalTuan")}
          </p>
        )}
      </div>
    </GoalModal>
  );
}
