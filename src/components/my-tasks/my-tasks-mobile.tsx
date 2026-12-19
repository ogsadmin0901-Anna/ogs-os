"use client";

import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { PrivateWorkBadge } from "@/components/spaces/private-work-toggle";
import { ScreenEmpty, ScreenError, ScreenLoading } from "@/components/screen-state";
import { DEFAULT_FILTERS, MY_WORK_CARDS, entryKey, visibleEntries, type MyWorkCard, type MyWorkCardCounts } from "./my-work-cards-model";
import { STATUS_CHIP, STATUS_LABEL, deadlineHint, deadlineText } from "./my-work-format";
import { useTranslations } from "next-intl";
import { AiChip } from "@/components/work-kind/assignee-kind-switch";
import { useIsAgentAssignee } from "@/components/work-kind/agent-ids-context";
import type { Translate } from "@/i18n/translate";
import { useAppLocale } from "@/components/i18n/use-format";
import { CompleteTaskButton } from "@/components/complete-task/complete-task-button";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import { MyWorkKindIcon } from "./my-work-sections";

// "Việc của tôi" trên điện thoại (OGS-64, khung < md): 3 tab Hôm nay / Quá hạn / Chờ tôi duyệt — thanh ngang cố định, mỗi lần
// hiện 1 tab. Thẻ việc: tên · khách · dự án · hạn (giờ VN) · trạng thái · nút "Hoàn thành" (OGS-136, chỉ người được bấm) + "Mở việc" (≥ 44 px). Dữ liệu dùng chung với bản
// máy tính (MyTasksView — src/lib/my-work.ts); trạng thái tải / lỗi / thử lại theo phạm vi đang xem. OGS-151: nằm trong tab "Việc của
// tôi" (thanh tab Việc / Deal / AI ở trên — my-work-sections.tsx); thẻ có biểu tượng loại Việc.

interface MyTasksMobileProps {
  entries: readonly MyWorkEntry[];
  today: Ymd;
  counts: MyWorkCardCounts;
  load: "ready" | "loading" | "error";
  errorMessage: string | null;
  onRetry: () => void;
  onOpen: (entry: MyWorkEntry) => void;
  /** Nút "Hoàn thành" trên thẻ (OGS-136): bỏ thẻ khỏi danh sách / hoàn tác / mở chi tiết khi thiếu minh chứng. */
  complete?: (entry: MyWorkEntry) => CompleteTaskHandlers;
}

function TaskCard({ entry, today, onOpen, complete }: {
  entry: MyWorkEntry;
  today: Ymd;
  onOpen: (entry: MyWorkEntry) => void;
  complete?: (entry: MyWorkEntry) => CompleteTaskHandlers;
}) {
  const t = useTranslations("components.myTasks.myTasksMobile");
  const tFormat = useTranslations("components.myTasks.myWorkFormat");
  const locale = useAppLocale();
  const overdue = entry.deadline !== null && entry.deadline < today && entry.status !== "DONE";
  const isAgent = useIsAgentAssignee(entry.assignee?.id);
  return (
    <li className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm" data-mobile-task-card>
      <div className="flex items-start justify-between gap-2">
        <MyWorkKindIcon kind="task" />
        <p className="min-w-0 flex-1 break-words text-[15px] font-semibold leading-snug text-slate-900">
          {entry.key && <span className="mr-1.5 font-mono text-[12px] font-semibold text-slate-500">{entry.key}</span>}
          {entry.kind === "item" && entry.isPrivate && <PrivateWorkBadge className="mr-1 align-[-1px]" />}
          {entry.title}
          {isAgent && <AiChip className="ml-1.5 align-middle" />}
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
            {deadlineText(tFormat, entry.deadline, today, locale, entry.deadlineTime)}
            {entry.deadlineFromParent && <span className="font-normal text-slate-500"> · {t("theoViecCha")}</span>}
          </span>
        ) : (
          <span className="text-slate-500">{t("chuaCoHan")}</span>
        )}
      </p>
      {/* Nút Hoàn thành chỉ hiện khi được bấm → "Mở việc" chiếm cả hàng khi không có. */}
      <div className="mt-3 flex gap-2">
        <div className="min-w-0 flex-1 empty:hidden">
          <CompleteTaskButton task={entry} variant="card" {...complete?.(entry)} />
        </div>
        <button
          type="button"
          onClick={() => onOpen(entry)}
          aria-haspopup="dialog"
          className="inline-flex h-11 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg border border-blue-200 bg-blue-50 text-[14px] font-semibold text-blue-700 transition-colors hover:bg-blue-100 active:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
        >
          {t("moViec")}
          <ChevronRight size={16} aria-hidden />
        </button>
      </div>
    </li>
  );
}

const EMPTY_HINT = (t: Translate): Record<MyWorkCard, string> => ({
  today: t("emptyToday"),
  overdue: t("emptyOverdue"),
  waiting: t("emptyWaiting"),
});

export function MyTasksMobile({ entries, today, counts, load, errorMessage, onRetry, onOpen, complete }: MyTasksMobileProps) {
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
          <TaskCard key={entryKey(entry)} entry={entry} today={today} onOpen={onOpen} complete={complete} />
        ))}
      </ul>
    );
  }

  return (
    <div className="space-y-3" data-my-tasks-mobile>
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
