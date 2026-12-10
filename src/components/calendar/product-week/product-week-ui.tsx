"use client";

import type { ReactNode } from "react";
import { AlertTriangle, RotateCw, UserX } from "lucide-react";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { WORK_ITEM_STATUS_BADGE } from "@/lib/constants";
import type { ProductWeekPerson, ProductWeekTask } from "@/lib/product-week/types";
import type { Ymd } from "@/lib/calendar-time";
import { isWeekend, statusText, type TaskTone } from "./product-week-model";
import { isClosedStatus } from "@/lib/work-item-status";
import { useTranslations } from "next-intl";

// Mảnh UI dùng chung của tab "Theo sản phẩm": thanh %, nhãn trạng thái, người làm, thẻ lỗi, trạng thái trống.

export const TONE_BAR: Record<TaskTone, string> = {
  done: "bg-emerald-500",
  overdue: "bg-rose-500",
  active: "bg-blue-600",
};

const AVATAR_CLASS = "h-6 w-6 rounded-full bg-gradient-to-br from-blue-500 to-blue-700 text-[10px] font-bold text-white";

interface ProgressBarProps {
  value: number | null;
  label: string;
  tone?: TaskTone;
  className?: string;
}

/** Thanh % mảnh (role=progressbar) — null = chưa có số. */
export function ProgressBar({ value, label, tone = "active", className = "h-1.5" }: ProgressBarProps) {
  const t = useTranslations("components.calendar.productWeek.productWeekUi");
  const percent = value ?? 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value ?? undefined}
      aria-valuetext={value === null ? t("chuaCoSo") : `${value}%`}
      className={`overflow-hidden rounded-full bg-slate-100 ${className}`}
    >
      <div
        className={`h-full w-full origin-left rounded-full transition-transform duration-300 ease-out motion-reduce:transition-none ${TONE_BAR[tone]}`}
        style={{ transform: `scaleX(${percent / 100})` }}
      />
    </div>
  );
}

/** Nhãn trạng thái (Cần làm / Đang làm / Hoàn thành) + "Quá hạn" khi trễ. */
export function StatusLozenge({ task }: { task: Pick<ProductWeekTask, "status" | "overdue" | "progress"> }) {
  const tProductWeekModel = useTranslations("components.calendar.productWeek.productWeekModel");
  const t = useTranslations("components.calendar.productWeek.productWeekUi");
  const late = task.overdue && !isClosedStatus(task.status) && task.progress < 100;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span
        className={`inline-flex w-fit items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
          WORK_ITEM_STATUS_BADGE[task.status] ?? "border-slate-200 bg-slate-100 text-slate-600"
        }`}
      >
        {statusText(tProductWeekModel, task)}
      </span>
      {late && (
        <span className="inline-flex items-center gap-0.5 whitespace-nowrap rounded-full border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700">
          <AlertTriangle size={11} aria-hidden /> {t("quaHan")}
        </span>
      )}
    </span>
  );
}

/** Avatar + tên (mở thẻ hồ sơ); null → "Chưa giao". */
export function PersonLabel({ person, compact = false }: { person: ProductWeekPerson | null; compact?: boolean }) {
  const t = useTranslations("components.calendar.productWeek.productWeekUi");
  if (!person) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[12px] italic text-slate-500">
        <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-dashed border-slate-300 text-slate-400">
          <UserX size={12} />
        </span>
        {t("chuaGiao")}
      </span>
    );
  }
  return (
    <UserCardTrigger userId={person.id} name={person.name} className="max-w-full gap-1.5 pr-1">
      <UserAvatar name={person.name} avatarUrl={person.avatarUrl} className={AVATAR_CLASS} />
      {!compact && <span className="min-w-0 truncate text-[12px] text-slate-700">{person.name}</span>}
    </UserCardTrigger>
  );
}

export function ErrorCard({ message, onRetry }: { message: string; onRetry: () => void }) {
  const t = useTranslations("components.calendar.productWeek.productWeekUi");
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-700">
      <AlertTriangle size={16} aria-hidden className="shrink-0" />
      <span className="min-w-0 flex-1">{message}</span>
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 text-[12px] font-medium text-red-700 hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40"
      >
        <RotateCw size={13} aria-hidden /> {t("thuLai")}
      </button>
    </div>
  );
}

export function EmptyState({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center">
      <span aria-hidden className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500">
        {icon}
      </span>
      <h3 className="mt-3 text-[15px] font-semibold text-slate-800">{title}</h3>
      {children && <p className="mt-1 max-w-md text-[13px] leading-relaxed text-slate-500">{children}</p>}
    </div>
  );
}

export function LoadingSkeleton() {
  return (
    <div aria-hidden className="space-y-3">
      <div className="h-20 animate-pulse rounded-lg border border-slate-200 bg-slate-100/70 motion-reduce:animate-none" />
      <div className="h-64 animate-pulse rounded-lg border border-slate-200 bg-slate-100/70 motion-reduce:animate-none" />
    </div>
  );
}

export const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 focus-visible:ring-offset-1";

/** Chip giờ = nút: hover nổi nhẹ, nhấn lún, focus vòng xanh — bấm mở popup sự kiện của Lịch. */
export const CHIP_BUTTON = `block w-full cursor-pointer rounded-md border border-l-[3px] px-1.5 py-0.5 text-left text-[11px] font-semibold leading-tight tabular-nums transition-[box-shadow,transform] hover:-translate-y-px hover:shadow-sm active:translate-y-0 active:shadow-none motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${FOCUS}`;

/** Nền ô ngày: hôm nay xanh nhạt, cuối tuần xám nhạt. */
export function dayTint(day: Ymd, today: Ymd): string {
  if (day === today) return "bg-blue-50/50";
  return isWeekend(day) ? "bg-slate-50/80" : "bg-white";
}
