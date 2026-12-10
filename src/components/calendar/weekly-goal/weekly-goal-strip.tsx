"use client";

import { useState } from "react";
import { ChevronRight, Loader2, Target } from "lucide-react";
import type { Ymd } from "@/lib/calendar-time";
import { goalStripLabel } from "@/lib/team-week/weekly-goal-model";
import { useWeeklyGoal, WeeklyGoalDialog } from "./weekly-goal-dialog";
import { useTranslations } from "next-intl";

// Dải "Goal tuần:" trên lưới lịch của tab Calendar (EXC-1797 mục 6): tên các dự án của người đang được xem lịch trong tuần đang hiện;
// không có → "Chưa có Goal tuần" (vẫn bấm được). Bấm → hộp thoại Goal tuần của người đó.

export function WeeklyGoalStrip({ person, weekStart }: { person: { id: string; name: string }; weekStart: Ymd }) {
  const t = useTranslations("components.calendar.weeklyGoal.weeklyGoalStrip");
  const goal = useWeeklyGoal(person.id, weekStart);
  const [open, setOpen] = useState(false);
  const text = goal.data ? goalStripLabel(goal.data.projects) : goal.error ? t("khongTaiDuoc") : null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        title={text ?? undefined}
        className="flex w-full min-w-0 items-center gap-1.5 border-t border-slate-100 bg-slate-50/60 px-3 py-1.5 text-left text-[12px] transition-colors hover:bg-blue-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500/50"
        data-weekly-goal-strip
      >
        <Target size={14} aria-hidden className="shrink-0 text-blue-600" />
        <span className="shrink-0 font-semibold text-slate-700">{t("goalTuan")}</span>
        {text === null ? (
          <Loader2 size={13} aria-label={t("dangTai")} className="animate-spin text-slate-400 motion-reduce:animate-none" />
        ) : (
          <span className={`min-w-0 flex-1 truncate ${goal.data?.projects.length ? "text-slate-800" : goal.error ? "text-rose-700" : "text-slate-500"}`}>{text}</span>
        )}
        <ChevronRight size={14} aria-hidden className="ml-auto shrink-0 text-slate-400" />
      </button>
      {open && <WeeklyGoalDialog person={person} weekStart={weekStart} state={goal} onClose={() => setOpen(false)} />}
    </>
  );
}
