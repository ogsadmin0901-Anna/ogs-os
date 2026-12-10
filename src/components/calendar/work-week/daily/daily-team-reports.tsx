"use client";

import { useId, useMemo, useState } from "react";
import { ChevronDown, LoaderCircle, Paperclip, RotateCw, Users } from "lucide-react";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import type { Ymd } from "@/lib/calendar-time";
import type { DailyReportListItem, WeekPerson } from "@/lib/work-week/types";
import { formatHours, formatSubmittedAt, sortReportList, submittedCounter } from "./daily-report-format";
import { DailyPersonModal } from "./daily-person-modal";
import { useDailyReportList } from "./use-daily-report";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// "Báo cáo của mọi người" trong ngày đang chọn (thu gọn được): ai đã nộp / chưa nộp, giờ làm, số tệp đính kèm, 1 dòng tóm tắt.
// Bấm 1 dòng → popup báo cáo đầy đủ. Avatar là nút riêng mở hồ sơ (không lồng trong nút của dòng).

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";
type Filter = "all" | "pending";
const FILTERS = (t: Translate): { value: Filter; label: string }[] => ([
  { value: "all", label: t("tatCa") },
  { value: "pending", label: t("chuaNop") },
]);

function Row({ item, date, onOpen }: { item: DailyReportListItem; date: Ymd; onOpen: () => void }) {
  const t = useTranslations("components.calendar.workWeek.daily.dailyTeamReports");
  return (
    <li className="flex items-start gap-2 px-2 py-1.5">
      <UserCardTrigger userId={item.user.id} name={item.user.name} className="mt-0.5">
        <UserAvatar
          name={item.user.name}
          avatarUrl={item.user.avatarUrl}
          className="h-7 w-7 rounded-full bg-gradient-to-br from-blue-500 to-blue-700 text-[10px] font-bold text-white"
        />
      </UserCardTrigger>
      <button
        type="button"
        onClick={onOpen}
        aria-label={t("xemBaoCaoCua", { name: item.user.name })}
        className={`min-w-0 flex-1 rounded-md px-1.5 py-0.5 text-left transition-colors hover:bg-slate-50 ${FOCUS_RING}`}
      >
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-800">{item.user.name}</span>
          {item.attachmentCount > 0 && (
            <span
              className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium tabular-nums text-slate-600"
              title={t("tepDinhKem", { attachmentCount: item.attachmentCount })}
              data-testid="daily-row-attachments"
            >
              <Paperclip className="h-3 w-3" aria-hidden />
              {item.attachmentCount}
              <span className="sr-only"> {t("tepDinhKem2")}</span>
            </span>
          )}
          <span className="shrink-0 text-[12px] tabular-nums text-slate-500">{formatHours(item.totalMinutes)}</span>
          {item.submitted ? (
            <span className="shrink-0 text-[12px] font-medium tabular-nums text-emerald-700">
              {formatSubmittedAt(item.submittedAt, date) || t("daNop")}
            </span>
          ) : (
            <span className="shrink-0 text-[12px] font-medium text-slate-500">{t("chuaNop")}</span>
          )}
        </span>
        {item.preview && <span className="mt-0.5 block truncate text-[12px] text-slate-600">{item.preview}</span>}
      </button>
    </li>
  );
}

export function DailyTeamReports({ date, refreshKey }: { date: Ymd; refreshKey: number }) {
  const tDailyReportFormat = useTranslations("components.calendar.workWeek.daily.dailyReportFormat");
  const t = useTranslations("components.calendar.workWeek.daily.dailyTeamReports");
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [viewing, setViewing] = useState<WeekPerson | null>(null);
  const { items, error, loading, reload } = useDailyReportList(date, refreshKey);

  const sorted = useMemo(() => (items ? sortReportList(items) : []), [items]);
  const shown = useMemo(
    () => sorted.filter((i) => (filter === "pending" ? !i.submitted : true)),
    [sorted, filter],
  );

  return (
    <section aria-label={t("baoCaoCuaMoiNguoi")} className="border-t border-slate-100 pt-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={listId}
          className={`flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 py-1 text-left text-[13px] font-semibold text-slate-800 hover:bg-slate-50 ${FOCUS_RING}`}
        >
          <ChevronDown className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${open ? "" : "-rotate-90"}`} aria-hidden />
          <Users className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
          <span className="truncate">{t("baoCaoCuaMoiNguoi")}</span>
        </button>
        {loading && <LoaderCircle className="h-3.5 w-3.5 animate-spin text-slate-500" aria-label={t("dangTai")} />}
        {items && (
          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[12px] font-medium tabular-nums text-slate-700">
            {submittedCounter(tDailyReportFormat, items)}
          </span>
        )}
      </div>

      {open && (
        <div id={listId} className="mt-1.5">
          {error ? (
            <p className="px-1 text-[13px] text-red-700" role="alert">
              {error}{" "}
              <button type="button" onClick={reload} className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline">
                <RotateCw className="h-3 w-3" aria-hidden /> {t("thuLai")}
              </button>
            </p>
          ) : (
            <>
              <div role="group" aria-label={t("locBaoCao")} className="mb-1 flex gap-1 px-1">
                {FILTERS(t).map((f) => (
                  <button
                    key={f.value}
                    type="button"
                    aria-pressed={filter === f.value}
                    onClick={() => setFilter(f.value)}
                    className={`rounded-full px-2 py-0.5 text-[12px] font-medium transition-colors ${FOCUS_RING} ${
                      filter === f.value ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              {items && shown.length === 0 ? (
                <p className="px-2 py-2 text-[13px] text-slate-500">{t("khongCoAi")}</p>
              ) : (
                <ul className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto" aria-busy={loading}>
                  {shown.map((item) => (
                    <Row key={item.user.id} item={item} date={date} onOpen={() => setViewing(item.user)} />
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}

      {viewing && <DailyPersonModal key={`${viewing.id}|${date}`} person={viewing} date={date} onClose={() => setViewing(null)} />}
    </section>
  );
}
