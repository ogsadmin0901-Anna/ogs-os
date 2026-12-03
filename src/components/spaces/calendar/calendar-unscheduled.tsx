"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { toast } from "sonner";
import { CalendarX, TriangleAlert } from "lucide-react";
import { getCalendarWeekPlan } from "@/actions/work-week";
import { actionErrorMessage } from "@/lib/action-error";
import type { Ymd } from "@/lib/calendar-time";
import { EMPTY_UNSCHEDULED, type PlanTaskRef, type UnscheduledState } from "@/lib/calendar-unscheduled";

// Cảnh báo "Chưa xếp lịch" trên Lịch cá nhân (quy tắc: src/lib/calendar-unscheduled.ts). Kế hoạch tuần tải từ server
// (cùng tập việc với tab Công việc tuần); "đã xếp" suy ra từ khối đang có trên lưới → kéo / xoá khối là đổi ngay.
// Chip hạn chót + dòng "Việc cần làm" đọc trạng thái qua context (không truyền prop qua lưới).

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 focus-visible:ring-offset-1";

export const UNSCHEDULED_LABEL = "Chưa xếp lịch";
export const UNSCHEDULED_HINT = "Chưa xếp lịch tuần này — kéo xuống lưới để xếp";

export const UnscheduledContext = createContext<UnscheduledState>(EMPTY_UNSCHEDULED);

export function useUnscheduled(): UnscheduledState {
  return useContext(UnscheduledContext);
}

/**
 * Kế hoạch tuần của `person` (null = chưa tải / đang tải tuần khác). `refreshKey` đổi → tải lại ngầm (giữ bản cũ tới khi
 * có bản mới). `enabled` false (tuần đã qua) → không tải.
 */
export function useWeekPlan(person: string, weekStart: Ymd, refreshKey: number, enabled: boolean): readonly PlanTaskRef[] | null {
  const key = `${person}|${weekStart}`;
  const [loaded, setLoaded] = useState<{ key: string; plan: PlanTaskRef[] } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    getCalendarWeekPlan({ person, weekStart })
      .then((plan) => {
        if (!cancelled) setLoaded({ key: `${person}|${weekStart}`, plan });
      })
      .catch((err: unknown) => {
        if (!cancelled) toast.error(actionErrorMessage(err, "Không tải được danh sách việc chưa xếp lịch"));
      });
    return () => {
      cancelled = true;
    };
  }, [person, weekStart, refreshKey, enabled]);
  return enabled && loaded?.key === key ? loaded.plan : null;
}

/** Nhãn hổ phách "Chưa xếp lịch" (icon + chữ — không chỉ dựa vào màu). */
export function UnscheduledBadge({ className = "" }: { className?: string }) {
  return (
    <span
      data-unscheduled-badge
      title={UNSCHEDULED_HINT}
      className={`inline-flex shrink-0 items-center gap-0.5 rounded border border-amber-300 bg-amber-50 px-1 text-[11px] font-semibold leading-4 text-amber-800 ${className}`}
    >
      <CalendarX size={11} aria-hidden className="shrink-0" />
      {UNSCHEDULED_LABEL}
    </span>
  );
}

/**
 * Bộ đếm trên thanh công cụ: "⚠ N chưa xếp lịch" — bấm → mở "Việc cần làm" lọc sẵn các việc đó (kéo xuống lưới để xếp).
 * Khung hẹp chỉ còn icon + số (nhãn đầy đủ vẫn ở aria-label / tooltip). 0 việc → ẩn.
 */
export function UnscheduledCounter({ count, active, onClick }: { count: number; active: boolean; onClick: () => void }) {
  if (count <= 0) return null;
  const label = `${count} việc chưa xếp lịch tuần này`;
  return (
    <button
      type="button"
      data-unscheduled-counter
      onClick={onClick}
      aria-pressed={active}
      aria-label={`${label} — lọc Việc cần làm`}
      title={`${label} (hạn chót trong tuần / sprint đang chạy, chưa có khối nào) — bấm để ${active ? "bỏ lọc" : "xem và kéo vào lịch"}`}
      className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-full border px-2.5 text-[13px] font-semibold tabular-nums transition-colors @max-md:h-8 @max-md:px-2 ${FOCUS_RING} ${
        active ? "border-amber-500 bg-amber-100 text-amber-900" : "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
      }`}
    >
      <TriangleAlert size={15} aria-hidden className="shrink-0 text-amber-600" />
      <span aria-hidden>{count}</span>
      <span aria-hidden className="@max-[48rem]:hidden">chưa xếp lịch</span>
    </button>
  );
}
