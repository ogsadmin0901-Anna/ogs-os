"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, Radio } from "lucide-react";
import type { Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { ScreenEmpty, ScreenError, ScreenLoading } from "@/components/screen-state";
import { DEFAULT_FILTERS, MY_WORK_CARDS, entryKey, visibleEntries, type MyWorkCard, type MyWorkCardCounts } from "./my-work-cards-model";
import { STATUS_CHIP, STATUS_LABEL, deadlineHint, deadlineText } from "./my-work-format";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import { useAppLocale } from "@/components/i18n/use-format";

// "Việc của tôi" trên điện thoại (OGS-64, khung < md): 3 tab Hôm nay / Quá hạn / Chờ tôi duyệt — thanh ngang cố định, mỗi lần
// hiện 1 tab. Thẻ việc: tên · khách · dự án · hạn (giờ VN) · trạng thái · nút "Mở việc" (≥ 44 px). Dữ liệu dùng chung với bản
// máy tính (MyTasksView — src/lib/my-work.ts); trạng thái tải / lỗi / thử lại theo phạm vi đang xem.

export const LIVE_SHIFTS_HREF = "/calendar?view=live";

interface MyTasksMobileProps {
  entries: readonly MyWorkEntry[];
  today: Ymd;
  counts: MyWorkCardCounts;
  load: "ready" | "loading" | "error";
  errorMessage: string | null;
  onRetry: () => void;
  onOpen: (entry: MyWorkEntry) => void;
}

function TaskCard({ entry, today, onOpen }: { entry: MyWorkEntry; today: Ymd; onOpen: (entry: MyWorkEntry) => void }) {
  const t = useTranslations("components.myTasks.myTasksMobile");
  const tFormat = useTranslations("components.myTasks.myWorkFormat");
  const locale = useAppLocale();
  const overdue = entry.deadline !== null && entry.deadline < today && entry.status !== "DONE";
  return (
    <li className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm" data-mobile-task-card>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 break-words text-[15px] font-semibold leading-snug text-slate-900">
          {entry.key && <span className="mr-1.5 font-mono text-[12px] font-semibold text-slate-500">{entry.key}</span>}
          {entry.title}
        </p>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold ${STATUS_CHIP[entry.status]}`}>{STATUS_LABEL(tFormat)[entry.status]}</span>
      </div>
      <p className="mt-1.5 break-words text-[13px] text-slate-600">
        {entry.customer?.name ?? t("chuaCoKhach")} · {entry.project?.name ?? t("khongThuocDuAn")}
      </p>
      <p className="mt-1 text-[13px]" title={deadlineHint(tFormat, entry, today, locale)}>
        <span className="text-slate-500">{t("han")} </span>
        {entry.deadline ? (
          <span className={overdue ? "font-semibold text-red-600" : "font-medium text-slate-800"}>
            {deadlineText(tFormat, entry.deadline, today, locale)}
            {entry.deadlineFromParent && <span className="font-normal text-slate-500"> · {t("theoViecCha")}</span>}
          </span>
        ) : (
          <span className="text-slate-500">{t("chuaCoHan")}</span>
        )}
      </p>
      <button
        type="button"
        onClick={() => onOpen(entry)}
        aria-haspopup="dialog"
        className="mt-3 inline-flex h-11 w-full items-center justify-center gap-1 rounded-lg border border-blue-200 bg-blue-50 text-[14px] font-semibold text-blue-700 transition-colors hover:bg-blue-100 active:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
      >
        {t("moViec")}
        <ChevronRight size={16} aria-hidden />
      </button>
    </li>
  );
}

const EMPTY_HINT = (t: Translate): Record<MyWorkCard, string> => ({
  today: t("emptyToday"),
  overdue: t("emptyOverdue"),
  waiting: t("emptyWaiting"),
});

export function MyTasksMobile({ entries, today, counts, load, errorMessage, onRetry, onOpen }: MyTasksMobileProps) {
  const t = useTranslations("components.myTasks.myTasksMobile");
  const tCards = useTranslations("components.myTasks.myWorkCardsModel");
  const cards = MY_WORK_CARDS(tCards);
  const [tab, setTab] = useState<MyWorkCard>("today");
  const rows = useMemo(() => visibleEntries(entries, { card: tab, filters: DEFAULT_FILTERS }, today), [entries, tab, today]);

  let body;
  if (load === "loading") body = <ScreenLoading variant="list" rows={4} label={t("dangTai")} />;
  else if (load === "error") body = <ScreenError title={t("khongTaiDuoc")} message={errorMessage ?? undefined} onRetry={onRetry} />;
  else if (rows.length === 0) body = <ScreenEmpty title={t("khongCoViec")} hint={EMPTY_HINT(t)[tab]} />;
  else {
    body = (
      <ul className="space-y-2.5" aria-label={cards.find((c) => c.id === tab)?.label}>
        {rows.map((entry) => (
          <TaskCard key={entryKey(entry)} entry={entry} today={today} onOpen={onOpen} />
        ))}
      </ul>
    );
  }

  return (
    <div className="space-y-3" data-my-tasks-mobile>
      <Link
        href={LIVE_SHIFTS_HREF}
        className="flex h-11 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-[14px] font-medium text-slate-800 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
      >
        <Radio size={16} aria-hidden className="text-rose-600" />
        <span className="flex-1">{t("caLiveCheckIn")}</span>
        <ChevronRight size={16} aria-hidden className="text-slate-400" />
      </Link>
      <div role="tablist" aria-label={t("nhomViec")} className="sticky top-0 z-10 grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
        {cards.map(({ id, label }) => {
          const active = id === tab;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              data-mobile-tab={id}
              onClick={() => setTab(id)}
              className={`flex h-11 min-w-0 items-center justify-center gap-1 rounded-lg px-1 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                active ? "bg-white text-blue-700 shadow-sm" : "text-slate-600"
              }`}
            >
              <span className="min-w-0 text-center leading-tight">{label}</span>
              {load === "ready" && (
                <span className={`shrink-0 tabular-nums ${id === "overdue" && counts.overdue > 0 ? "text-red-600" : ""}`}>{counts[id]}</span>
              )}
            </button>
          );
        })}
      </div>
      <div role="tabpanel">{body}</div>
    </div>
  );
}
