"use client";

import type { Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { isOverdueEntry } from "@/lib/my-work-plan-model";
import { isClosedStatus } from "@/lib/work-item-status";
import { cn } from "@/lib/utils";
import { entryKey } from "./my-work-cards-model";
import { PRIORITY_LABEL, deadlineHint, deadlineText } from "./my-work-format";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import { TaskTick } from "./my-task-tick";
import { SwipeRow, type SwipeControls } from "./my-task-swipe";

// "Việc của tôi" trên điện thoại (≤ 900px — OGS-64 → OGS-187 → thiết kế lại ở OGS-278): danh sách PHẲNG (không nhóm theo Không gian,
// không chế độ Tuần / Tháng), đã xếp trễ hạn → hôm nay → sắp tới → không hạn (src/lib/my-work-mobile-model.ts). Mỗi việc 1 dòng kiểu Danh
// mục việc OGS-277: ô tick (OGS-189) · tên (1 dòng, cắt …) · chấm màu ưu tiên · hạn bên phải (trễ: chữ đỏ, không hạn: để trống) · dòng
// phụ nhỏ mờ là tên khách (không có khách: không hiện). Bấm cả dòng mở việc (lớp phủ after:inset-0 của nút tên; ô tick nằm trên lớp phủ).
// OGS-270: trượt trái → Lưu trữ / Bỏ lưu trữ + Xoá (theo quyền) — my-task-swipe.tsx.

const PRIORITY_DOT: Record<MyWorkEntry["priority"], string> = {
  CRITICAL: "bg-red-500",
  HIGH: "bg-orange-500",
  MEDIUM: "bg-amber-400",
  LOW: "bg-slate-300",
};

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-os-accent/40";

function MobileTaskRow({
  entry,
  today,
  now,
  onOpen,
  complete,
  swipe,
}: {
  entry: MyWorkEntry;
  today: Ymd;
  now: Date;
  onOpen: (entry: MyWorkEntry) => void;
  complete?: (entry: MyWorkEntry) => CompleteTaskHandlers;
  swipe?: SwipeControls;
}) {
  const t = useTranslations("components.myTasks.myTasksMobile");
  const tFormat = useTranslations("components.myTasks.myWorkFormat");
  const locale = useAppLocale();
  const overdue = isOverdueEntry(entry, now);
  const closed = isClosedStatus(entry.status);
  const priority = PRIORITY_LABEL(tFormat)[entry.priority];
  const due = entry.deadline ? deadlineText(tFormat, entry.deadline, today, locale, entry.deadlineTime) : null;
  const body = (
    <div className="relative flex min-h-[52px] items-center gap-3 px-3 py-2">
      {/* Ô tick nằm trên lớp phủ mở việc (relative z-[1]). */}
      <span className="relative z-[1] flex shrink-0 items-center">
        <TaskTick entry={entry} handlers={complete?.(entry)} size="lg" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpen(entry)}
            aria-haspopup="dialog"
            title={entry.title}
            className={cn(
              "min-w-0 truncate text-left text-[14px] font-medium leading-5 after:absolute after:inset-0 after:content-['']",
              closed ? "text-os-muted line-through decoration-slate-300" : "text-os-ink",
              FOCUS,
            )}
            data-mobile-task-open
          >
            {entry.title}
          </button>
          <span title={t("uuTienAria", { name: priority })} className="inline-flex shrink-0">
            <span aria-hidden className={cn("size-2 rounded-full", PRIORITY_DOT[entry.priority])} />
            <span className="sr-only">{t("uuTienAria", { name: priority })}</span>
          </span>
        </div>
        {entry.customer && <p className="truncate text-[12px] leading-4 text-os-muted">{entry.customer.name}</p>}
      </div>
      <span
        title={entry.deadline ? deadlineHint(tFormat, entry, today, locale) : undefined}
        className={cn("shrink-0 text-right text-[12px] tabular-nums", overdue ? "font-semibold text-os-danger" : "text-os-muted")}
        data-mobile-task-due={overdue ? "overdue" : undefined}
      >
        {due && (
          <>
            <span className="sr-only">{overdue ? t("hanTre") : t("han")} </span>
            {due}
          </>
        )}
      </span>
    </div>
  );
  if (swipe) {
    return (
      <SwipeRow entry={entry} rowKey={entryKey(entry)} controls={swipe} className="bg-os-surface" rowClassName="">
        {body}
      </SwipeRow>
    );
  }
  return (
    <li className="bg-os-surface" data-mobile-task-card>
      {body}
    </li>
  );
}

/** Danh sách việc trên điện thoại (đã lọc + xếp; tải / lỗi / trống do MyTasksView lo). */
export function MyTasksMobileList({
  entries,
  today,
  now,
  onOpen,
  complete,
  swipe,
}: {
  entries: readonly MyWorkEntry[];
  today: Ymd;
  now: Date;
  onOpen: (entry: MyWorkEntry) => void;
  complete?: (entry: MyWorkEntry) => CompleteTaskHandlers;
  swipe?: SwipeControls;
}) {
  const t = useTranslations("components.myTasks.myTasksMobile");
  return (
    <ul aria-label={t("danhSachViec")} className="divide-y divide-os-line-soft overflow-hidden rounded-xl border border-os-line bg-os-surface" data-my-tasks-mobile>
      {entries.map((entry) => (
        <MobileTaskRow key={entryKey(entry)} entry={entry} today={today} now={now} onOpen={onOpen} complete={complete} swipe={swipe} />
      ))}
    </ul>
  );
}
