"use client";

import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";
import { formatDate, formatDayMonth, formatTime } from "@/lib/locale-format";
import { cn } from "@/lib/utils";
import {
  activityState,
  isOnlineState,
  lastActiveLabel,
  type ActivityFilter,
  type ActivityRow,
  type ActivitySort,
} from "@/lib/users/user-activity-model";

// Cột "Hoạt động" + bộ lọc nhanh Tất cả · Online · Offline của User Management (OGS-147) — chỉ Admin thấy. Luật: user-activity-model.ts.

/** "5 phút trước" / "2 giờ trước" / "Hôm qua 17:30" / "09/12 08:15". */
function useLastActiveText() {
  const t = useTranslations("components.users.userActivity");
  const locale = useAppLocale();
  return (at: string, now: Date): string => {
    const label = lastActiveLabel(at, now);
    if (label.kind === "minutes") return t("minutesAgo", { n: label.value });
    if (label.kind === "hours") return t("hoursAgo", { n: label.value });
    if (label.kind === "yesterday") return t("yesterdayAt", { time: formatTime(at) });
    const date = label.sameYear ? formatDayMonth(at, locale) : formatDate(at, locale);
    return t("dateAt", { date, time: formatTime(at) });
  };
}

export function UserActivityCell({ row, now }: { row: ActivityRow; now: Date }) {
  const t = useTranslations("components.users.userActivity");
  const lastActiveText = useLastActiveText();
  const state = activityState(row, now);
  const online = isOnlineState(state);
  const when = row.lastActiveAt ? lastActiveText(row.lastActiveAt, now) : null;
  const text =
    state === "online" ? t("online")
    : state === "running" ? t("running")
    : state === "stopped" ? t("stopped")
    : state === "never" || !when ? t("never")
    : t("offlineAgo", { when });
  // Agent tắt: thời gian lần cuối để ở tooltip (chữ trên bảng chỉ "Tắt" — spec mục 5).
  const title = state === "stopped" && when ? t("lastSeen", { when }) : undefined;
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-[12px]", online ? "font-medium text-green-700" : "text-slate-500")} title={title}>
      <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", online ? "bg-green-500" : "bg-slate-300")} />
      {text}
    </span>
  );
}

const FILTERS: readonly ActivityFilter[] = ["all", "online", "offline"];

/** Nút lọc nhanh "Tất cả 25 · Online 3 · Offline 22". */
export function ActivityFilterBar({ value, counts, onChange }: {
  value: ActivityFilter;
  counts: Record<ActivityFilter, number>;
  onChange: (value: ActivityFilter) => void;
}) {
  const t = useTranslations("components.users.userActivity");
  const label: Record<ActivityFilter, string> = { all: t("filterAll"), online: t("filterOnline"), offline: t("filterOffline") };
  return (
    <div role="group" aria-label={t("filterGroup")} className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
      {FILTERS.map((f) => (
        <button
          key={f}
          type="button"
          aria-pressed={value === f}
          onClick={() => onChange(f)}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium transition-colors",
            value === f ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800",
          )}
        >
          {f !== "all" && <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", f === "online" ? "bg-green-500" : "bg-slate-400")} />}
          {label[f]}
          <span className="tabular-nums text-slate-400">{counts[f]}</span>
        </button>
      ))}
    </div>
  );
}

/** Tiêu đề cột Hoạt động — bấm để sắp xếp theo lần hoạt động cuối. */
export function ActivitySortHeader({ sort, onToggle }: { sort: ActivitySort; onToggle: () => void }) {
  const t = useTranslations("components.users.userActivity");
  const Icon = sort === "desc" ? ArrowDown : sort === "asc" ? ArrowUp : ArrowUpDown;
  const hint = sort === "desc" ? t("sortDesc") : sort === "asc" ? t("sortAsc") : t("sortNone");
  return (
    <button type="button" onClick={onToggle} title={hint} aria-label={`${t("column")} — ${hint}`}
      className="inline-flex items-center gap-1 uppercase tracking-wider hover:text-slate-600">
      {t("column")}
      <Icon aria-hidden className={cn("size-3.5", sort ? "text-slate-600" : "text-slate-300")} />
    </button>
  );
}
