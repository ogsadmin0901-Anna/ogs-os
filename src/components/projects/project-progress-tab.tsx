"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Ban, CalendarClock, CalendarDays, Clock, Flag, RefreshCw } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { getProjectProgress } from "@/actions/project-progress";
import { actionErrorMessage } from "@/lib/action-error";
import {
  filterProgressByPic,
  NO_PIC,
  PROGRESS_BUCKETS,
  type ProgressMilestone,
  type ProgressTask,
  type ProjectProgress,
} from "@/lib/projects/project-progress-model";
import type { ProgressBucket } from "@/lib/work-reminder-model";
import { cn } from "@/lib/utils";
import { STATUS_BADGE, statusLabel } from "@/lib/work-item-status";
import { TaskTitleLink } from "./tasks/task-panel";
import { CARD, GHOST_BUTTON, workItemHref } from "./project-ui";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";
import type { Translate } from "@/i18n/translate";

// Tab "Tiến độ" của trang dự án (OGS-66): ô lọc PIC · Quá hạn / Hôm nay / Tuần này (tuần T2 → CN, giờ VN, chỉ việc còn mở) · Bị chặn
// kèm lý do · Mốc chưa có người phụ trách. Bấm 1 dòng → mở việc / mốc gốc (side panel của trang dự án). Tải mỗi lần mở tab.

type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: ProjectProgress };

const BUCKET_STYLE: Record<ProgressBucket, { icon: typeof Clock; tone: string }> = {
  overdue: { icon: AlertTriangle, tone: "text-rose-700 bg-rose-50 border-rose-200" },
  today: { icon: Clock, tone: "text-amber-800 bg-amber-50 border-amber-200" },
  week: { icon: CalendarDays, tone: "text-blue-700 bg-blue-50 border-blue-200" },
};

function Block({ title, count, icon: Icon, tone, children }: { title: string; count: number; icon: typeof Clock; tone: string; children: React.ReactNode }) {
  return (
    <section className={cn(CARD, "overflow-hidden")} aria-label={title}>
      <header className="flex items-center gap-2 border-b border-slate-100 px-4 py-2.5">
        <span className={cn("inline-flex h-6 w-6 items-center justify-center rounded-md border", tone)}>
          <Icon size={14} aria-hidden />
        </span>
        <h3 className="text-[14px] font-semibold text-slate-900">{title}</h3>
        <span className="rounded-full bg-slate-100 px-1.5 py-px text-[11px] font-semibold tabular-nums text-slate-600">{count}</span>
      </header>
      {children}
    </section>
  );
}

// i18n-ns: components.projects.projectProgressTab
const BUCKET_LABEL = (tr: Translate): Record<ProgressBucket, string> => ({ overdue: tr("quaHan"), today: tr("homNay"), week: tr("tuanNay") });

const Empty = ({ text }: { text?: string }) => {
  const tr = useTranslations("components.projects.projectProgressTab");
  return <p className="px-4 py-3 text-[13px] text-slate-500">{text ?? tr("khongCoViec")}</p>;
};

function TaskRow({ task, showReason }: { task: ProgressTask; showReason?: boolean }) {
  const tr = useTranslations("components.projects.projectProgressTab");
  const tWorkStatus = useTranslations("common.workStatus");
  const fmt = useFormat();
  return (
    <li className="px-4 py-2 hover:bg-slate-50" data-progress-task={task.id}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {task.code && <span className="shrink-0 font-mono text-[11px] text-slate-500">{task.code}</span>}
        <TaskTitleLink taskId={task.id} href={task.spaceId ? workItemHref(task.spaceId, task.id) : "#"}
          className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-800 hover:text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60">
          {task.title}
        </TaskTitleLink>
        <span className={cn("shrink-0 rounded-full border px-1.5 py-px text-[11px] font-medium", STATUS_BADGE[task.status as keyof typeof STATUS_BADGE])}>
          {tWorkStatus.has(task.status) ? tWorkStatus(task.status) : statusLabel(task.status)}
        </span>
        <span className="w-[120px] shrink-0 truncate text-[12px] text-slate-600">{task.assignee?.name ?? tr("chuaGiao")}</span>
        <span className="w-[92px] shrink-0 text-right text-[12px] tabular-nums text-slate-600">{task.due ? `${fmt.dayMonth(task.due)} ${fmt.time(task.due)}` : tr("khongHan")}</span>
      </div>
      {task.epicTitle && <p className="mt-0.5 truncate text-[11px] text-slate-400">{tr("moc", { epicTitle: task.epicTitle })}</p>}
      {showReason && (
        <p className="mt-1 whitespace-pre-line rounded-md border border-red-100 bg-red-50 px-2 py-1 text-[12px] text-red-800">
          {task.blockedReason || tr("chuaGhiLyDo")}
        </p>
      )}
    </li>
  );
}

function MilestoneRow({ milestone }: { milestone: ProgressMilestone }) {
  const tr = useTranslations("components.projects.projectProgressTab");
  const fmt = useFormat();
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2 hover:bg-slate-50" data-progress-milestone={milestone.id}>
      {milestone.code && <span className="shrink-0 font-mono text-[11px] text-slate-500">{milestone.code}</span>}
      <TaskTitleLink taskId={milestone.id} href={milestone.spaceId ? workItemHref(milestone.spaceId, milestone.id) : "#"}
        className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-800 hover:text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60">
        {milestone.title}
      </TaskTitleLink>
      <span className="shrink-0 text-[12px] text-slate-600">
        {milestone.deliveryDate ? tr("banGiao", { value: fmt.date(milestone.deliveryDate) }) : tr("chuaCoMocBanGiao")}
      </span>
    </li>
  );
}

export function ProjectProgressTab({ projectId }: { projectId: string }) {
  const tr = useTranslations("components.projects.projectProgressTab");
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [pic, setPic] = useState("");

  const reload = useCallback(() => {
    setLoad({ status: "loading" });
    getProjectProgress(projectId)
      .then((data) => setLoad({ status: "ready", data }))
      .catch((err: unknown) => setLoad({ status: "error", message: actionErrorMessage(err, tr("khongTaiDuocTienDo")) }));
  }, [projectId, tr]);

  useEffect(() => {
    let alive = true;
    getProjectProgress(projectId)
      .then((data) => alive && setLoad({ status: "ready", data }))
      .catch((err: unknown) => alive && setLoad({ status: "error", message: actionErrorMessage(err, tr("khongTaiDuocTienDo")) }));
    return () => {
      alive = false;
    };
  }, [projectId, tr]);

  const data = load.status === "ready" ? load.data : null;
  const shown = useMemo(() => (data ? filterProgressByPic(data, pic) : null), [data, pic]);
  const picOptions = useMemo(
    () => [
      { value: "", label: tr("tatCaPIC") },
      ...(data?.pics ?? []).map((p) => ({ value: p.id, label: p.name })),
      ...(data?.hasUnassigned ? [{ value: NO_PIC, label: tr("chuaGiao") }] : []),
    ],
    [data, tr],
  );

  if (load.status === "loading") {
    return (
      <div className="space-y-3" aria-busy="true" aria-label={tr("dangTaiTienDo")}>
        {[0, 1, 2].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-100" />)}
      </div>
    );
  }
  if (load.status === "error" || !shown) {
    return (
      <div className={cn(CARD, "flex flex-col items-center px-6 py-10 text-center")} role="alert">
        <p className="text-[14px] font-semibold text-slate-800">{tr("khongTaiDuocTienDo2")}</p>
        <p className="mt-1 text-[13px] text-slate-500">{load.status === "error" ? load.message : ""}</p>
        <button type="button" onClick={reload} className={cn(GHOST_BUTTON, "mt-3 border border-slate-200")}>
          <RefreshCw size={14} aria-hidden /> {tr("thuLai")}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-project-progress={projectId}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-[220px]">
          <CustomSelect aria-label={tr("locTheoPIC")} size="sm" value={pic} onChange={setPic} options={picOptions} placeholder={tr("tatCaPIC")} />
        </div>
        <p className="text-[12px] text-slate-500">{tr("viecConMoGioViet")}</p>
        <button type="button" onClick={reload} className={cn(GHOST_BUTTON, "ml-auto")} aria-label={tr("taiLaiTienDo")}>
          <RefreshCw size={14} aria-hidden /> {tr("taiLai")}
        </button>
      </div>

      {PROGRESS_BUCKETS.map((key) => {
        const list = shown.groups[key];
        return (
          <Block key={key} title={BUCKET_LABEL(tr)[key]} count={list.length} icon={BUCKET_STYLE[key].icon} tone={BUCKET_STYLE[key].tone}>
            {list.length === 0 ? <Empty /> : <ul className="divide-y divide-slate-100">{list.map((t) => <TaskRow key={t.id} task={t} />)}</ul>}
          </Block>
        );
      })}

      <Block title={tr("biChan")} count={shown.blocked.length} icon={Ban} tone="text-red-700 bg-red-50 border-red-200">
        {shown.blocked.length === 0 ? <Empty /> : (
          <ul className="divide-y divide-slate-100">{shown.blocked.map((t) => <TaskRow key={t.id} task={t} showReason />)}</ul>
        )}
      </Block>

      <Block title={tr("mocChuaCoNguoiPhu")} count={shown.unownedMilestones.length} icon={Flag} tone="text-violet-700 bg-violet-50 border-violet-200">
        {shown.unownedMilestones.length === 0 ? <Empty text={tr("mocNaoCungDaCo")} /> : (
          <ul className="divide-y divide-slate-100">{shown.unownedMilestones.map((m) => <MilestoneRow key={m.id} milestone={m} />)}</ul>
        )}
      </Block>
      <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
        <CalendarClock size={12} aria-hidden /> {tr("nhacHanQuaChuongLuc")}
      </p>
    </div>
  );
}
