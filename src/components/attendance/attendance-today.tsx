"use client";

import { LogIn, LogOut } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { attendanceButtons, vnClock, type AttendanceState, type AttendanceTodayApi } from "@/lib/attendance/attendance-model";
import type { AttendanceActionError, AttendanceKind } from "@/components/attendance/use-attendance";
import { cn } from "@/lib/utils";

// Khối "Hôm nay" (OGS-194) — dùng chung cho trang Chấm công & OT và thẻ trên Trang chủ: ngày, giờ IN, giờ OUT, nút Check IN / Check OUT.
// Nút không bấm được theo trạng thái (spec mục 5) thì làm mờ; máy chủ vẫn tự chặn khi bấm lại.

const BTN =
  "inline-flex h-10 min-w-[128px] flex-1 items-center justify-center gap-2 rounded-lg px-4 text-[14px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50 disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none";

const ERROR_KEY = {
  already_checked_in: "errorAlreadyIn",
  already_checked_out: "errorAlreadyOut",
  not_checked_in: "errorNotIn",
  unauthorized: "errorUnauthorized",
  generic: "errorGeneric",
} as const satisfies Record<AttendanceActionError, string>;

const STATE_KEY = { none: "stateNone", in: "stateIn", done: "stateDone" } as const satisfies Record<AttendanceState, string>;

const STATE_DOT: Record<AttendanceState, string> = { none: "bg-slate-300", in: "bg-amber-500", done: "bg-emerald-500" };

/** "YYYY-MM-DD" → "Thứ Hai, 21/12/2026" theo ngôn ngữ đang chọn (ngày lịch, không lệch múi giờ). */
export function formatWorkDate(ymd: string, locale: string, weekday: "long" | "short" = "long"): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, { weekday, day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

export function AttendanceToday({
  today,
  busy,
  actionError,
  onAct,
  compact,
}: {
  today: AttendanceTodayApi;
  busy: AttendanceKind | null;
  actionError: AttendanceActionError | null;
  onAct: (kind: AttendanceKind) => void;
  /** Thẻ Trang chủ: gọn hơn, không có dòng ghi chú giờ máy chủ. */
  compact?: boolean;
}) {
  const t = useTranslations("components.attendance");
  const locale = useLocale();
  const can = attendanceButtons(today.state);
  const inTime = vnClock(today.check_in_at);
  const outTime = vnClock(today.check_out_at);

  return (
    <div data-attendance-state={today.state} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="text-[14px] font-semibold capitalize text-os-ink">{formatWorkDate(today.work_date, locale)}</p>
        <p className="inline-flex items-center gap-1.5 text-[13px] text-os-muted">
          <span aria-hidden className={cn("h-2 w-2 rounded-full", STATE_DOT[today.state])} />
          {t(STATE_KEY[today.state])}
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-3">
        <div className="rounded-lg border border-os-line px-3 py-2">
          <dt className="text-[12px] text-os-muted">{t("inLabel")}</dt>
          <dd className="mt-0.5 text-[20px] font-semibold tabular-nums text-os-ink">{inTime ?? t("empty")}</dd>
        </div>
        <div className="rounded-lg border border-os-line px-3 py-2">
          <dt className="text-[12px] text-os-muted">{t("outLabel")}</dt>
          <dd className="mt-0.5 text-[20px] font-semibold tabular-nums text-os-ink">{outTime ?? t("empty")}</dd>
        </div>
      </dl>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-attendance-action="check-in"
          disabled={!can.checkIn || busy !== null}
          aria-busy={busy === "in"}
          onClick={() => onAct("in")}
          className={cn(BTN, "bg-os-primary text-white hover:bg-os-primary-hover")}
        >
          <LogIn size={16} aria-hidden />
          {busy === "in" ? t("saving") : t("checkIn")}
        </button>
        <button
          type="button"
          data-attendance-action="check-out"
          disabled={!can.checkOut || busy !== null}
          aria-busy={busy === "out"}
          onClick={() => onAct("out")}
          className={cn(BTN, "border border-os-line bg-os-surface text-os-ink hover:bg-os-soft")}
        >
          <LogOut size={16} aria-hidden />
          {busy === "out" ? t("saving") : t("checkOut")}
        </button>
      </div>

      {actionError && (
        <p role="alert" data-attendance-error={actionError} className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-800">
          {t(ERROR_KEY[actionError])}
        </p>
      )}
      {!compact && <p className="text-[12px] text-os-muted">{t("serverTimeNote")}</p>}
    </div>
  );
}
