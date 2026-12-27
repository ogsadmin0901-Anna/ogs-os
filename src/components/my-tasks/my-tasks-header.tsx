"use client";

import type { KeyboardEvent, ReactNode } from "react";
import { dayOfWeek, formatDayMonth, type Ymd, weekdayLong } from "@/lib/calendar-time";
import { type MyWorkScope } from "@/lib/my-work-types";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";
import { MyApprovalsButton } from "@/components/approvals/my-approvals-button";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";

// Đầu tab "My Tasks" (Calendar ?view=tasks, OGS-56): ngày hôm nay (giờ VN) + chọn phạm vi xem (chỉ hiện khi tài khoản có hơn 1 phạm
// vi — Trưởng phòng: Team, admin: Toàn công ty). OGS-173: 3 thẻ Hôm nay / Quá hạn / Chờ tôi duyệt thay bằng 4 ô lọc của kế hoạch
// (my-work-plan.tsx); giữa là thanh chế độ Ngày / Tuần / Tháng.

interface ScopeToggleProps {
  scopes: readonly MyWorkScope[];
  value: MyWorkScope;
  disabled: boolean;
  onChange: (value: MyWorkScope) => void;
}

/** Nhóm nút chọn 1 (radiogroup): ←/→ đổi lựa chọn, chỉ nút đang chọn nhận Tab. */
export function ScopeToggle({ scopes, value, disabled, onChange }: ScopeToggleProps) {
  const tlMyWorkScope = useTranslations("common.myWorkScope");
  const t = useTranslations("components.myTasks.myTasksHeader");
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    e.preventDefault();
    const group = e.currentTarget;
    const index = scopes.indexOf(value);
    const next = scopes[(index + (e.key === "ArrowRight" ? 1 : -1) + scopes.length) % scopes.length];
    onChange(next);
    requestAnimationFrame(() => group.querySelector<HTMLButtonElement>(`[data-value="${next}"]`)?.focus());
  };
  return (
    <div
      role="radiogroup"
      aria-label={t("phamViXem")}
      onKeyDown={onKeyDown}
      className="inline-flex shrink-0 rounded-lg border border-slate-200 bg-white p-0.5 shadow-none"
    >
      {scopes.map((option) => {
        const selected = option === value;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            data-value={option}
            disabled={disabled && !selected}
            onClick={() => !selected && onChange(option)}
            className={`inline-flex h-8 items-center rounded-md px-3 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-60 ${
              selected ? "bg-slate-900 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            {tlMyWorkScope(option)}
          </button>
        );
      })}
    </div>
  );
}

/** Trạng thái danh sách: đang tải → khung chờ; lỗi → "—". */
export type MyTasksLoad = "ready" | "loading" | "error";

interface HeaderProps {
  today: Ymd;
  scopes: readonly MyWorkScope[];
  scope: MyWorkScope;
  onScopeChange: (scope: MyWorkScope) => void;
  load: MyTasksLoad;
  /** Nội dung bên phải ngày (thanh chế độ Ngày / Tuần / Tháng — OGS-173). */
  children?: ReactNode;
  /** OGS-179: CEO / Quản trị / Manager — hiện nút "Chờ tôi duyệt" (server quyết). */
  canApprove?: boolean;
  /** OGS-189: nút "+ Việc mới" (form nhanh). */
  onCreate?: () => void;
  /** OGS-309: nút "Nhóm theo" — cạnh nút phạm vi (màn cha quyết khi nào hiện). */
  groupBy?: ReactNode;
}

/** Nút "+ Việc mới" (OGS-189) — đầu màn Việc của tôi, cạnh "Chờ tôi duyệt"; điện thoại cao 44px. */
export function NewTaskButton({ onClick, className }: { onClick: () => void; className?: string }) {
  const t = useTranslations("components.myTasks.myTaskQuick");
  return (
    <button
      type="button"
      onClick={onClick}
      aria-haspopup="dialog"
      data-new-task
      className={cn(
        "inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-[14px] font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 min-[901px]:h-9 min-[901px]:text-[13px]",
        className,
      )}
    >
      <Plus size={15} aria-hidden />
      {t("viecMoiNut")}
    </button>
  );
}

/**
 * Đầu tab: ngày hôm nay + (OGS-173) thanh chế độ kế hoạch + chọn phạm vi xem. 4 ô lọc nằm ở my-work-plan.tsx. OGS-179: nút "Chờ tôi
 * duyệt" (có số đếm, bấm xổ danh sách) ở góc phải, cạnh ngày — chỉ CEO / Quản trị / Manager.
 */
export function MyTasksHeader({ today, scopes, scope, onScopeChange, load, children, canApprove = false, onCreate, groupBy }: HeaderProps) {
  const locale = useAppLocale();
  return (
    <header className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
          {weekdayLong(dayOfWeek(today), locale)}, {formatDayMonth(today, locale)}
        </p>
        {(canApprove || onCreate) && (
          <div className="flex flex-wrap items-center gap-2">
            {canApprove && <MyApprovalsButton variant="desktop" />}
            {onCreate && <NewTaskButton onClick={onCreate} />}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">{children}</div>
        {(groupBy || scopes.length > 1) && (
          <div className="flex flex-wrap items-center gap-3">
            {groupBy}
            {scopes.length > 1 && <ScopeToggle scopes={scopes} value={scope} disabled={load === "loading"} onChange={onScopeChange} />}
          </div>
        )}
      </div>
    </header>
  );
}
