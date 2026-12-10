"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowUpRight, ChevronDown, FolderKanban } from "lucide-react";
import type { Ymd } from "@/lib/calendar-time";
import { type TeamProjectRow } from "@/lib/team-week/model";
import { projectHref } from "@/components/projects/project-ui";
import { PaceBar, Sparkline, StatusChip, TEAM_STATUS, TeamWeekRow } from "./team-week-row";
import { useTranslations } from "next-intl";

// Tab Toàn đội, chế độ "Theo dự án" (EXC-1840): 1 dòng = 1 dự án với % tuần, nhịp, trạng thái gộp mọi việc của dự án (cùng công
// thức dòng người — src/lib/team-week/model.ts). Bấm dòng → định hướng Goal tuần của dự án (EXC-1797, tối đa 2 dòng, "Xem thêm")
// rồi từng người có việc trong dự án, % chỉ tính việc trong dự án. Dòng cuối "Không thuộc dự án" (project = null).

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50";

function Direction({ text }: { text: string }) {
  const t = useTranslations("components.calendar.teamWeek.teamProjectRow");
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [clamped, setClamped] = useState(false);

  // Chỉ hiện "Xem thêm" khi chữ thật sự bị cắt (đo lại khi đổi bề rộng).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    const measure = () => setClamped(el.scrollHeight > el.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, expanded]);

  return (
    <div className="min-w-0">
      <p ref={ref} className={`whitespace-pre-line break-words text-[12px] text-slate-700 ${expanded ? "" : "line-clamp-2"}`}>
        {text}
      </p>
      {(clamped || expanded) && (
        <button type="button" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded} className={`rounded text-[12px] font-medium text-blue-700 hover:underline ${FOCUS}`}>
          {expanded ? t("thuGon") : t("xemThem")}
        </button>
      )}
    </div>
  );
}

interface TeamProjectRowProps {
  row: TeamProjectRow;
  today: Ymd;
  weekStart: Ymd;
  open: boolean;
  onToggle: () => void;
  onOpenItem: (id: string) => void;
  onOpenGoal: (person: { id: string; name: string }) => void;
}

export function TeamProjectRowView({ row, today, weekStart, open, onToggle, onOpenItem, onOpenGoal }: TeamProjectRowProps) {
  const tlLibText = useTranslations("common.libText");
  const tlTeamWeek = useTranslations("common.teamWeek");
  const tTeamWeekRow = useTranslations("components.calendar.teamWeek.teamWeekRow");
  const t = useTranslations("components.calendar.teamWeek.teamProjectRow");
  const { project, stats: s, people } = row;
  const style = TEAM_STATUS(tTeamWeekRow)[s.status];
  const key = project?.id ?? "none";
  const name = project?.name ?? tlTeamWeek("NO_PROJECT_LABEL");
  const panelId = `team-project-${key}`;
  const gapText = s.gap === null || s.gap === 0 ? null : s.gap > 0 ? t("vuot", { gap: s.gap }) : t("thieu", { value: -s.gap });
  // Mở dự án là thấy ngay việc + % của từng người; bấm người để thu gọn.
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) =>
    setClosed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <li className="border-b border-slate-100 last:border-b-0" data-team-project={key} data-team-status={s.status}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className={`grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-3 py-2.5 text-left transition-colors hover:bg-slate-50 md:grid-cols-[minmax(150px,1.1fr)_96px_minmax(160px,1.6fr)_112px_minmax(120px,0.9fr)_16px] ${FOCUS}`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${project ? "bg-blue-50 text-blue-600" : "bg-slate-100 text-slate-500"}`}>
            <FolderKanban size={15} aria-hidden />
          </span>
          <span className={`min-w-0 truncate text-[13px] font-semibold ${project ? "text-slate-800" : "text-slate-600"}`} title={name}>
            {name}
          </span>
        </span>
        <span className="justify-self-end md:justify-self-start">
          <StatusChip status={s.status} />
        </span>
        <span className="col-span-2 flex min-w-0 items-center gap-2 md:col-span-1">
          <span className="w-10 shrink-0 text-right text-[14px] font-semibold tabular-nums text-slate-900">{s.percent === null ? "—" : `${s.percent}%`}</span>
          <span className="min-w-0 flex-1">
            <PaceBar percent={s.percent} expected={s.expected} color={style.color} label={t("tienDoTuanCua", { name })} />
            <span className="mt-1 block truncate text-[11px] text-slate-500">
              {s.expected === null ? (
                t("tuanChuaBatDau")
              ) : (
                <>
                  {t("nhip")} <span className="font-semibold tabular-nums text-slate-700">{s.expected}%</span>
                  {gapText && <span className={s.gap! > 0 ? "text-emerald-700" : "text-rose-700"}> {t("diem", { gapText })}</span>}
                </>
              )}
            </span>
          </span>
        </span>
        <span className="hidden md:block">
          <Sparkline points={s.points} color={style.color} today={today} />
        </span>
        <span className="col-span-2 flex flex-wrap items-center gap-x-2 text-[12px] text-slate-600 md:col-span-1">
          <span className="tabular-nums">
            <span className="font-semibold text-slate-800">{s.units.length}</span> {t("viec")}
          </span>
          <span className="tabular-nums">{t("xong", { doneCount: s.doneCount })}</span>
          <span className="tabular-nums">{t("nguoi", { length: people.length })}</span>
          {s.overdueCount > 0 && (
            <span className="inline-flex items-center gap-0.5 font-semibold tabular-nums text-rose-700">
              <AlertTriangle size={12} aria-hidden />
              {t("quaHan", { overdueCount: s.overdueCount })}
            </span>
          )}
        </span>
        <ChevronDown size={16} aria-hidden className={`hidden text-slate-400 transition-transform motion-reduce:transition-none md:block ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div id={panelId} className="border-t border-slate-100 bg-slate-50/60 pb-2 pt-2">
          {project && (
            <div className="space-y-0.5 px-3 pb-2 md:pl-12">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-[12px] font-semibold text-slate-700">{t("dinhHuongGoalTuan")}</p>
                <Link href={projectHref(project.spaceId, project.id)} className={`inline-flex items-center gap-0.5 rounded text-[12px] font-medium text-blue-700 hover:underline ${FOCUS}`}>
                  {t("moDuAn")} <ArrowUpRight size={13} aria-hidden />
                </Link>
              </div>
              {project.direction ? <Direction text={project.direction} /> : <p className="text-[12px] text-slate-500">{tlLibText("NO_DIRECTION")}</p>}
            </div>
          )}
          <ul aria-label={t("nguoiCoViecTrong", { name })} className="mx-3 rounded-md border border-slate-200 bg-white md:ml-12">
            {people.map((p) => {
              const id = p.member.person.id;
              return (
                <TeamWeekRow
                  key={id}
                  row={p}
                  today={today}
                  weekStart={weekStart}
                  open={!closed.has(id)}
                  groupKey={key}
                  scopeNote={tlTeamWeek("IN_PROJECT_NOTE")}
                  onToggle={() => toggle(id)}
                  onOpenItem={onOpenItem}
                  onOpenGoal={() => onOpenGoal({ id, name: p.member.person.name })}
                />
              );
            })}
          </ul>
        </div>
      )}
    </li>
  );
}
