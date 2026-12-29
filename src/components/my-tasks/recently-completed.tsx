"use client";

import { useId, useState } from "react";
import type { AppLocale } from "@/i18n/locale";
import Link from "next/link";
import { Check, ChevronRight } from "lucide-react";
import { formatDayMonth, formatMinutes, vnMinuteOfDay, vnYmd } from "@/lib/calendar-time";
import type { MyWorkDoneEntry } from "@/lib/my-work-types";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";
import { workItemOpenHref } from "@/lib/my-work-item/my-work-item-model";

// "Vừa hoàn thành" của trang Việc của tôi: 10 việc / subtask xong gần nhất — gập mặc định, bấm để mở.
// Mỗi dòng mở trang công việc (subtask → việc cha). Giờ theo giờ VN (server / trình duyệt cùng chữ).

/** "22/10 · 14:05" (giờ VN). */
function doneAtText(iso: string, locale: AppLocale): string {
  const instant = new Date(iso);
  return `${formatDayMonth(vnYmd(instant), locale)} · ${formatMinutes(vnMinuteOfDay(instant))}`;
}

export function RecentlyCompleted({ tasks }: { tasks: readonly MyWorkDoneEntry[] }) {
  const locale = useAppLocale();
  const t = useTranslations("components.myTasks.recentlyCompleted");
  const [open, setOpen] = useState(false);
  const listId = useId();

  return (
    <section aria-label={t("vuaHoanThanh")}>
      <h2 className="mb-2">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls={listId}
          className="group flex items-center gap-2 rounded px-1 text-[13px] font-semibold text-slate-800 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
        >
          <ChevronRight size={14} aria-hidden className={`text-slate-400 transition-transform duration-150 ${open ? "rotate-90" : ""}`} />
          {t("vuaHoanThanh")}
          <span className="rounded-full bg-emerald-50 px-1.5 text-[11px] font-semibold tabular-nums text-emerald-700 ring-1 ring-inset ring-emerald-100">
            {tasks.length}
          </span>
        </button>
      </h2>

      {open && (
        <ul id={listId} className="divide-y divide-slate-100 rounded-xl border border-slate-200/70 bg-white">
          {tasks.map((task) => (
            <li key={`${task.kind}-${task.id}`}>
              <Link
                href={workItemOpenHref({ spaceId: task.space.id, workItemId: task.workItemId, typeName: task.typeName, spaceKey: task.space.key })}
                className="flex items-center gap-2.5 px-4 py-2 text-[12px] transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500/40"
              >
                <Check size={14} aria-hidden className="shrink-0 text-emerald-600" />
                <span className="min-w-0 flex-1 truncate text-slate-600 line-through decoration-slate-300">{task.title}</span>
                {task.kind === "subtask" && task.parent && (
                  <span className="hidden max-w-[180px] shrink-0 truncate text-slate-500 md:inline">
                    {t("thuoc", { title: task.parent.title })}
                  </span>
                )}
                <span className="hidden shrink-0 text-slate-500 sm:inline">{task.space.name}</span>
                <span className="shrink-0 tabular-nums text-slate-500">{doneAtText(task.doneAt, locale)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
