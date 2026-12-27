"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Archive, ArchiveRestore, Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Ymd } from "@/lib/calendar-time";
import { isOverdueEntry } from "@/lib/my-work-plan-model";
import { isClosedStatus } from "@/lib/work-item-status";
import { taskRowKey, type TaskRowItem } from "@/lib/task-row/task-row-model";
import { cn } from "@/lib/utils";
import { useAppLocale } from "@/components/i18n/use-format";
import { OverflowMenu, type OverflowMenuItem } from "@/components/os/overflow-menu";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import { TaskTick } from "@/components/my-tasks/my-task-tick";
import { SwipeRow } from "@/components/my-tasks/my-task-swipe";
import { PRIORITY_LABEL, deadlineHint, deadlineText } from "@/components/my-tasks/my-work-format";
import { RolloverBadge } from "@/components/task-row/rollover-badge";
import { rolloverBadgeCount } from "@/lib/work-rollover-model";
import { WaitingTags } from "@/components/work-waiting/waiting-tags";
import { hasWaiting } from "@/lib/work-waiting-model";

// OGS-306 — dòng việc dùng chung (thiết kế dòng Việc của tôi trên điện thoại — OGS-278 / kiểu Danh mục việc OGS-277) cho Việc của tôi và
// các danh sách việc nhỏ của trang Khách hàng / Nhãn / Dự án. Cùng 1 dòng cho máy tính lẫn điện thoại:
//   ô tick (OGS-189, theo luồng duyệt) · tên 1 dòng (cắt …) · dòng phụ nhỏ mờ (Nhãn / PIC… + mã việc chữ nhỏ) · hạn + chấm ưu tiên bên phải.
// Bấm cả dòng mở việc (lớp phủ after:inset-0 của nút / link tên; ô tick, nút ⋯ và `meta` nằm trên lớp phủ bằng relative z-[1]).
// Thao tác (khi có `controls`): điện thoại trượt trái → Sửa / Lưu trữ (Bỏ lưu trữ) / Xoá (chỉ khi có quyền) — my-task-swipe.tsx; máy tính
// (rộng > 900px hoặc có chuột) nút ⋯ → menu cùng 3 thao tác. Sửa = hộp sửa nhanh (my-task-quick-sheet.tsx).
// OGS-312: dòng phụ có nhãn "dời N lần" khi việc chưa xong đã bị tự dời Ngày làm ≥ 1 lần (rolloverCount).

export const TASK_PRIORITY_DOT: Record<TaskRowItem["priority"], string> = {
  CRITICAL: "bg-red-500",
  HIGH: "bg-orange-500",
  MEDIUM: "bg-amber-400",
  LOW: "bg-slate-300",
};

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-os-accent/40";

/** Thao tác của các dòng trong 1 danh sách — màn cha giữ thẻ đang trượt mở + xử lý Sửa / Lưu trữ / Xoá. */
export interface TaskRowControls<R extends TaskRowItem = TaskRowItem> {
  /** Khoá (taskRowKey) của thẻ đang trượt mở — mỗi lần 1 thẻ. */
  openKey: string | null;
  setOpenKey: (key: string | null) => void;
  /** Sửa → hộp sửa nhanh. */
  onEdit: (row: R) => void;
  /** Lưu trữ (true) / Bỏ lưu trữ (false) — riêng người xem. */
  onArchive: (row: R, archived: boolean) => void;
  /** Xoá (chỉ gọi khi row.canDelete) → màn cha mở hộp xác nhận. */
  onDelete: (row: R) => void;
}

/** Menu ⋯ (máy tính) của 1 dòng: Sửa · Lưu trữ / Bỏ lưu trữ · Xoá (theo quyền). Dùng cả ở dòng việc máy tính của Việc của tôi. */
export function TaskRowMenu<R extends TaskRowItem>({
  row,
  controls,
  className,
}: {
  row: R;
  controls: Omit<TaskRowControls<R>, "openKey" | "setOpenKey">;
  className?: string;
}) {
  const t = useTranslations("components.taskRow");
  const tSwipe = useTranslations("components.myTasks.myTaskSwipe");
  const items: OverflowMenuItem[] = [
    { key: "edit", label: t("sua"), icon: <Pencil size={15} />, onSelect: () => controls.onEdit(row) },
    {
      key: "archive",
      label: row.archived ? tSwipe("boLuuTru") : tSwipe("luuTru"),
      icon: row.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />,
      onSelect: () => controls.onArchive(row, !row.archived),
    },
    { key: "delete", label: tSwipe("xoa"), icon: <Trash2 size={15} />, danger: true, hidden: !row.canDelete, onSelect: () => controls.onDelete(row) },
  ];
  return (
    <span className={cn("relative z-[1] shrink-0", className)} data-task-row-menu>
      <OverflowMenu
        items={items}
        label={t("thaoTac", { title: row.title })}
        triggerClassName="h-8 w-8 border-transparent bg-transparent text-slate-500 hover:bg-slate-100 hover:text-slate-800 md:h-7 md:w-7"
      />
    </span>
  );
}

export function TaskListRow<R extends TaskRowItem>({
  row,
  today,
  now,
  href,
  onOpen,
  complete,
  controls,
  meta,
  nested = false,
  dimmed = false,
}: {
  row: R;
  today: Ymd;
  now: Date;
  /** Mở việc bằng link (trang chi tiết). */
  href?: string;
  /** Mở việc bằng hành động của màn (panel / chi tiết toàn khung) — dùng khi không có `href`. */
  onOpen?: (row: R) => void;
  complete?: CompleteTaskHandlers;
  /** Không có → dòng chỉ xem + tick (không trượt, không ⋯). */
  controls?: TaskRowControls<R>;
  /** Phần thêm cuối dòng phụ (vd nút "2 việc con"), nằm trên lớp phủ mở việc. */
  meta?: ReactNode;
  /** Việc con thụt lề dưới việc cha. */
  nested?: boolean;
  /** Việc chỉ hiện vì có việc con khớp lọc — làm mờ. */
  dimmed?: boolean;
}) {
  const t = useTranslations("components.taskRow");
  const tMobile = useTranslations("components.myTasks.myTasksMobile");
  const tFormat = useTranslations("components.myTasks.myWorkFormat");
  const locale = useAppLocale();
  const overdue = isOverdueEntry(row, now);
  const closed = isClosedStatus(row.status);
  const priority = PRIORITY_LABEL(tFormat)[row.priority];
  const due = row.deadline ? deadlineText(tFormat, row.deadline, today, locale, row.deadlineTime) : null;
  const titleClass = cn(
    "block min-w-0 truncate text-left font-medium leading-5 after:absolute after:inset-0 after:content-['']",
    nested ? "text-[13px]" : "text-[14px]",
    closed ? "text-os-muted line-through decoration-slate-300" : "text-os-ink",
    FOCUS,
  );
  const title = href ? (
    <Link href={href} title={row.title} className={titleClass} data-task-row-open>
      {row.title}
    </Link>
  ) : (
    <button type="button" onClick={() => onOpen?.(row)} aria-haspopup="dialog" title={row.title} className={cn(titleClass, "max-w-full")} data-task-row-open>
      {row.title}
    </button>
  );
  // OGS-312: nhãn "dời N lần" (N ≥ 1).
  const rollover = rolloverBadgeCount(row.rolloverCount);
  const waiting = hasWaiting(row.waiting) ? row.waiting : null;
  const hasSub = !!row.subtitle || !!row.key || row.archived || rollover !== null || !!meta;
  const body = (
    <div
      className={cn("relative flex min-h-[52px] items-center gap-3 py-2 pr-3", nested ? "pl-9" : "pl-3", dimmed && "opacity-55")}
      data-task-row={row.kind}
      data-task-id={row.id}
    >
      {/* Ô tick nằm trên lớp phủ mở việc (relative z-[1]). */}
      <span className="relative z-[1] flex shrink-0 items-center">
        <TaskTick entry={row} handlers={complete} size={nested ? "md" : "lg"} />
      </span>
      <div className="min-w-0 flex-1">
        {title}
        {hasSub && (
          <p className="flex min-w-0 items-center gap-x-1.5 text-[12px] leading-4 text-os-muted">
            {row.subtitle && <span className="min-w-0 truncate">{row.subtitle}</span>}
            {row.key && <span className="shrink-0 text-[11px] text-slate-400" data-task-row-code>{row.key}</span>}
            {rollover !== null && <RolloverBadge count={rollover} />}
            {row.archived && (
              <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] text-slate-500" data-task-row-archived>
                <Archive size={11} aria-hidden />
                {t("daLuuTru")}
              </span>
            )}
            {meta}
          </p>
        )}
        {waiting && (
          // OGS-311: nhãn "Follow-up" + "Chờ: tên · dd/mm" (quá ngày follow-up → màu cảnh báo) — dòng riêng dưới dòng phụ.
          <WaitingTags waiting={waiting} status={row.status} today={today} className="mt-0.5" />
        )}
      </div>
      <span
        title={row.deadline ? deadlineHint(tFormat, row, today, locale) : undefined}
        className={cn("flex shrink-0 items-center gap-1.5 text-right text-[12px] tabular-nums", overdue ? "font-semibold text-os-danger" : "text-os-muted")}
        data-task-row-due={overdue ? "overdue" : undefined}
      >
        {due && (
          <span>
            <span className="sr-only">{overdue ? tMobile("hanTre") : tMobile("han")} </span>
            {due}
          </span>
        )}
        <span title={tMobile("uuTienAria", { name: priority })} className="inline-flex shrink-0">
          <span aria-hidden className={cn("size-2 rounded-full", TASK_PRIORITY_DOT[row.priority])} />
          <span className="sr-only">{tMobile("uuTienAria", { name: priority })}</span>
        </span>
      </span>
      {controls && <TaskRowMenu row={row} controls={controls} className="hidden min-[901px]:block pointer-fine:block" />}
    </div>
  );
  if (controls) {
    return (
      <SwipeRow
        rowKey={taskRowKey(row)}
        open={controls}
        actions={{
          onEdit: () => controls.onEdit(row),
          onArchive: (archived) => controls.onArchive(row, archived),
          onDelete: row.canDelete ? () => controls.onDelete(row) : undefined,
          archived: row.archived,
        }}
        className={nested ? "bg-os-page/50" : "bg-os-surface"}
        rowClassName=""
      >
        {body}
      </SwipeRow>
    );
  }
  return (
    <li className={nested ? "bg-os-page/50" : "bg-os-surface"} data-mobile-task-card>
      {body}
    </li>
  );
}

/** Khung danh sách: viền bo góc, vạch ngăn giữa các dòng (như Việc của tôi trên điện thoại / Danh mục việc). */
export function TaskRowList({ label, children, className }: { label?: string; children: ReactNode; className?: string }) {
  const t = useTranslations("components.taskRow");
  return (
    <ul aria-label={label ?? t("danhSachViec")} className={cn("divide-y divide-os-line-soft overflow-hidden rounded-xl border border-os-line bg-os-surface", className)} data-task-row-list>
      {children}
    </ul>
  );
}
