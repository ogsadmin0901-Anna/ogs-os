"use client";

import { Clock3, Hourglass } from "lucide-react";
import { useTranslations } from "next-intl";
import type { WorkItemStatus } from "@prisma/client";
import type { Ymd } from "@/lib/calendar-time";
import { cn } from "@/lib/utils";
import { followUpShort, followUpTone, hasWaiting, waitingGroupOf, type FollowUpTone, type WorkWaiting } from "@/lib/work-waiting-model";

// OGS-311 — nhãn nhỏ trên dòng việc: "Follow-up" (việc đang chờ đã tới ngày follow-up — nằm ở Hôm nay) + "Chờ: [tên] · dd/mm" (quá ngày
// follow-up → màu cảnh báo). Dùng ở dòng việc máy tính của Việc của tôi và dòng việc dùng chung (src/components/task-row).

const TONE_CLASS: Record<FollowUpTone, string> = {
  overdue: "border-red-200 bg-red-50 text-red-700",
  today: "border-amber-200 bg-amber-50 text-amber-800",
  upcoming: "border-slate-200 bg-white text-slate-600",
  none: "border-slate-200 bg-white text-slate-600",
};

export function WaitingTags({
  waiting,
  status,
  today,
  className,
}: {
  waiting: WorkWaiting | null | undefined;
  status: WorkItemStatus;
  today: Ymd;
  className?: string;
}) {
  const t = useTranslations("components.workWaiting");
  if (!hasWaiting(waiting)) return null;
  const group = waitingGroupOf({ status, waiting }, today);
  const tone = followUpTone(waiting, today);
  const label = waiting.name ? t("choTen", { name: waiting.name }) : t("dangCho");
  const date = waiting.followUpDate ? followUpShort(waiting.followUpDate, today) : null;
  const hint = [
    label,
    waiting.what ? t("choGiHint", { what: waiting.what }) : null,
    date ? (tone === "overdue" ? t("quaNgayFollowUp", { date }) : t("ngayFollowUpHint", { date })) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <span className={cn("inline-flex min-w-0 max-w-full flex-wrap items-center gap-1", className)} data-waiting-tags>
      {group === "followUp" && (
        <span
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-orange-300 bg-orange-50 px-1.5 py-px text-[11px] font-semibold leading-4 text-orange-700"
          data-tag="follow-up"
        >
          <Clock3 size={11} aria-hidden />
          {t("followUp")}
        </span>
      )}
      <span
        title={hint}
        className={cn("inline-flex min-w-0 max-w-full items-center gap-1 rounded-full border px-1.5 py-px text-[11px] leading-4", TONE_CLASS[tone], tone === "overdue" && "font-semibold")}
        data-tag="waiting"
        data-waiting-tone={tone}
      >
        <Hourglass size={11} aria-hidden className="shrink-0" />
        <span className="min-w-0 truncate">{label}</span>
        {date && <span className="shrink-0 tabular-nums">· {date}</span>}
        {tone === "overdue" && <span className="sr-only">{t("quaNgayFollowUp", { date: date ?? "" })}</span>}
      </span>
    </span>
  );
}
