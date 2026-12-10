"use client";

import { useId } from "react";
import { MessagesSquare } from "lucide-react";
import type { DiscussionSessionSummary } from "@/lib/discussion/types";
import { formatDiscussionDate } from "@/lib/discussion/ui-helpers";
import { useTranslations } from "next-intl";

interface DiscussionSessionListProps {
  sessions: readonly DiscussionSessionSummary[];
  /** Ẩn chip dự án (đang ở trang của chính dự án đó). */
  hideProject: boolean;
  onOpen: (id: string) => void;
  className?: string;
}

function Chip({ children }: { children: string }) {
  return (
    <span className="inline-flex max-w-[180px] items-center truncate rounded-full border border-slate-200 bg-slate-50 px-2 py-px text-[11px] font-medium text-slate-600">
      {children}
    </span>
  );
}

/** Khung "Đề xuất từ trao đổi với Claude": mỗi phiên còn US chờ duyệt là 1 dòng bấm được (mở hộp duyệt). */
export function DiscussionSessionList({ sessions, hideProject, onOpen, className = "" }: DiscussionSessionListProps) {
  const t = useTranslations("components.discussion.discussionSessionList");
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}
      className={`rounded-xl border border-slate-200 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.06)] ${className}`}>
      <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2.5">
        <MessagesSquare size={15} strokeWidth={2} aria-hidden className="text-slate-500" />
        <h2 id={headingId} className="text-[13px] font-semibold text-slate-800">{t("deXuatTuTraoDoi")}</h2>
        <span className="text-[12px] text-slate-500">{t("phienChoDuyet", { length: sessions.length })}</span>
      </div>
      <ul className="divide-y divide-slate-100">
        {sessions.map((s) => {
          const date = formatDiscussionDate(s.createdAt);
          return (
            <li key={s.id}>
              <button type="button" onClick={() => onOpen(s.id)} aria-haspopup="dialog"
                className="flex w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-slate-900">{s.title}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] text-slate-500">
                    {date && <span>{date}</span>}
                    {date && <span aria-hidden>·</span>}
                    <span>{s.createdBy}</span>
                    {!hideProject && s.project && <Chip>{s.project.name}</Chip>}
                    {s.product && <Chip>{s.product.name}</Chip>}
                  </span>
                </span>
                <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[12px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200">
                  {t("uSChoDuyet", { pendingCount: s.pendingCount })}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
