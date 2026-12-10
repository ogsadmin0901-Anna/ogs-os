"use client";

import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { formatHm } from "@/lib/calendar-task-metrics";
import type { CalendarPerson } from "@/lib/time-block-types";
import type { WorkWeekView } from "@/lib/work-week/types";
import { WeekPersonPicker } from "./week-person-picker";
import { weekLabel } from "./work-week-format";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";

// Đầu tab "Tuần làm việc": ◀ Tuần 45 · 2/11 – 8/11 ▶ · Tuần này · Tuần của ▾ + chip tóm tắt (số việc, xong, % TB, giờ).

const NAV_BTN =
  "inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50";

interface WorkWeekHeaderProps {
  weekStart: string;
  isCurrentWeek: boolean;
  loading: boolean;
  onShift: (weeks: number) => void;
  onToday: () => void;
  me: CalendarPerson;
  people: readonly CalendarPerson[];
  person: string;
  onPerson: (id: string) => void;
  summary: WorkWeekView["summary"] | null;
}

function SummaryChip({ label, value, tone = "slate" }: { label: string; value: string; tone?: "slate" | "emerald" | "blue" }) {
  const toneClass = tone === "emerald" ? "text-emerald-700" : tone === "blue" ? "text-blue-700" : "text-slate-900";
  return (
    <li className="flex items-baseline gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1">
      <span className={`text-[15px] font-semibold tabular-nums ${toneClass}`}>{value}</span>
      <span className="text-[12px] text-slate-500">{label}</span>
    </li>
  );
}

export function WorkWeekHeader(props: WorkWeekHeaderProps) {
  const locale = useAppLocale();
  const tWorkWeekFormat = useTranslations("components.calendar.workWeek.workWeekFormat");
  const t = useTranslations("components.calendar.workWeek.workWeekHeader");
  const { weekStart, isCurrentWeek, loading, onShift, onToday, me, people, person, onPerson, summary } = props;
  return (
    <header className="flex flex-col gap-2.5 rounded-lg border border-slate-200 bg-white p-2.5 sm:p-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
        <div className="flex items-center">
          <button type="button" onClick={() => onShift(-1)} aria-label={t("tuanTruoc")} className={NAV_BTN}>
            <ChevronLeft size={18} aria-hidden />
          </button>
          <h2 aria-live="polite" className="min-w-[10.5rem] px-1 text-center text-[15px] font-semibold tabular-nums text-slate-900">
            {weekLabel(tWorkWeekFormat, weekStart, locale)}
          </h2>
          <button type="button" onClick={() => onShift(1)} aria-label={t("tuanSau")} className={NAV_BTN}>
            <ChevronRight size={18} aria-hidden />
          </button>
        </div>
        <button
          type="button"
          onClick={onToday}
          disabled={isCurrentWeek}
          className="h-8 rounded-md border border-slate-300 bg-white px-3 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 disabled:cursor-default disabled:border-slate-200 disabled:text-slate-500 disabled:hover:bg-white"
        >
          {t("tuanNay")}
        </button>
        {loading && <Loader2 size={16} aria-label={t("dangTai")} className="animate-spin text-slate-500 motion-reduce:animate-none" />}
        <div className="ml-auto min-w-0">
          <WeekPersonPicker me={me} people={people} value={person} onChange={onPerson} />
        </div>
      </div>
      {summary && (
        <ul aria-label={t("tomTatTuan")} className="flex flex-wrap gap-1.5">
          <SummaryChip value={String(summary.tasks)} label={t("viec")} />
          <SummaryChip value={String(summary.done)} label={t("xong")} tone="emerald" />
          <SummaryChip value={summary.avgProgress === null ? "—" : `${summary.avgProgress}%`} label={t("caTuan")} tone="blue" />
          <SummaryChip
            value={`${formatHm(summary.spentMinutes)} / ${summary.estimateMinutes > 0 ? formatHm(summary.estimateMinutes) : "—"}`}
            label={t("daLamUocLuong")}
          />
        </ul>
      )}
    </header>
  );
}
