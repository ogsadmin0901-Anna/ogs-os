"use client";

import { ChevronRight } from "lucide-react";
import type { Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { PrivateWorkBadge } from "@/components/spaces/private-work-toggle";
import { isOverdueEntry, type PlanView } from "@/lib/my-work-plan-model";
import { entryKey } from "./my-work-cards-model";
import { STATUS_CHIP, STATUS_LABEL, deadlineHint, deadlineText } from "./my-work-format";
import { NoDeadlineGroup, PlanDayList } from "./my-work-plan";
import { useTranslations } from "next-intl";
import { AiChip } from "@/components/work-kind/assignee-kind-switch";
import { useIsAgentAssignee } from "@/components/work-kind/agent-ids-context";
import { useAppLocale } from "@/components/i18n/use-format";
import { CompleteTaskButton } from "@/components/complete-task/complete-task-button";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import { MyWorkKindIcon } from "./my-work-sections";
import { MyApprovalsButton } from "@/components/approvals/my-approvals-button";

// "Việc của tôi" trên điện thoại (OGS-64, khung < md). OGS-173: kế hoạch Ngày / Tuần / Tháng như bản máy tính — Ngày: thẻ việc +
// nhóm "Chưa có hạn" thu gọn; Tuần / Tháng: danh sách nhóm theo ngày (spec cho phép thay lưới trên điện thoại). Thẻ việc: tên · khách · dự án · hạn (giờ VN) · trạng thái · nút "Hoàn thành" (OGS-136, chỉ người được bấm) + "Mở việc" (≥ 44 px). Dữ liệu dùng chung với bản
// máy tính (MyTasksView — src/lib/my-work.ts); trạng thái tải / lỗi / thử lại theo phạm vi đang xem. OGS-151: nằm trong tab "Việc của
// tôi" (thanh tab Việc / Deal / AI ở trên — my-work-sections.tsx); thẻ có biểu tượng loại Việc.

interface MyTasksMobileProps {
  view: PlanView;
  /** Việc trong khoảng đang xem, đã lọc (thứ tự hiện). */
  entries: readonly MyWorkEntry[];
  /** Việc theo ngày xếp (Tuần / Tháng). */
  byDay: ReadonlyMap<Ymd, MyWorkEntry[]>;
  /** Nhóm "Chưa có hạn" (chỉ Ngày). */
  noDeadline: readonly MyWorkEntry[];
  today: Ymd;
  now: Date;
  onOpen: (entry: MyWorkEntry) => void;
  /** Tháng: bấm ngày → Ngày của ngày đó. */
  onPickDay: (day: Ymd) => void;
  /** Nút "Hoàn thành" trên thẻ (OGS-136): bỏ thẻ khỏi danh sách / hoàn tác / mở chi tiết khi thiếu minh chứng. */
  complete?: (entry: MyWorkEntry) => CompleteTaskHandlers;
}

export function TaskCard({ entry, today, now, onOpen, complete }: {
  entry: MyWorkEntry;
  today: Ymd;
  now: Date;
  onOpen: (entry: MyWorkEntry) => void;
  complete?: (entry: MyWorkEntry) => CompleteTaskHandlers;
}) {
  const t = useTranslations("components.myTasks.myTasksMobile");
  const tFormat = useTranslations("components.myTasks.myWorkFormat");
  const locale = useAppLocale();
  // OGS-173: Quá hạn là cờ theo giờ VN (hạn có giờ so đúng giờ) — trạng thái gốc vẫn hiện ở chip.
  const overdue = isOverdueEntry(entry, now);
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

/** OGS-179: nút "Chờ tôi duyệt" trên điện thoại (đầu tab Việc của tôi) — bấm xổ danh sách ngay dưới nút, rộng hết khung. */
export function MyTasksMobileApprovals({ canApprove }: { canApprove: boolean }) {
  if (!canApprove) return null;
  return <MyApprovalsButton variant="mobile" />;
}

/** Phần thân kế hoạch trên điện thoại (đã có dữ liệu — tải / lỗi / trống do MyTasksView lo). */
export function MyTasksMobile({ view, entries, byDay, noDeadline, today, now, onOpen, onPickDay, complete }: MyTasksMobileProps) {
  const card = (entry: MyWorkEntry) => <TaskCard key={entryKey(entry)} entry={entry} today={today} now={now} onOpen={onOpen} complete={complete} />;
  if (view !== "day") return <PlanDayList byDay={byDay} today={today} renderEntry={card} onPickDay={view === "month" ? onPickDay : undefined} />;
  return (
    <div className="space-y-3" data-my-tasks-mobile>
      {entries.length > 0 && <ul className="space-y-2.5">{entries.map(card)}</ul>}
      <NoDeadlineGroup count={noDeadline.length}>
        <ul className="space-y-2.5">{noDeadline.map(card)}</ul>
      </NoDeadlineGroup>
    </div>
  );
}
