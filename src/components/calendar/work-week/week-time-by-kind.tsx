"use client";

import { useEffect, useState } from "react";
import { getTimeInsight } from "@/actions/time-insight";
import { actionErrorMessage } from "@/lib/action-error";
import type { Ymd } from "@/lib/calendar-time";
import { monthOf } from "@/lib/calendar-periods";
import type { Allocation, MonthWeek } from "@/lib/time-insight/types";
import { ByWeekPanel } from "@/components/calendar/time-insight/allocation-section";

// "Theo tuần và loại việc" trong tab Công việc tuần (owner 2026-10-30: bỏ tab Phân bổ thời gian, "phần hình đó mang qua công
// việc tuần"): giờ trên lịch của người đang xem theo từng tuần của THÁNG chứa tuần đang xem, xếp chồng theo loại việc
// (src/lib/time-insight — cùng số với tab cũ). Tải sau phần chính; lỗi → báo gọn, không chặn tab.

type Loaded = { key: string; data: { allocation: Allocation; weeks: MonthWeek[] } } | { key: string; error: string };

export function WeekTimeByKind({ personId, weekStart }: { personId: string; weekStart: Ymd }) {
  const month = monthOf(weekStart);
  const key = `${personId}|${month}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let alive = true;
    getTimeInsight({ person: personId, month })
      .then((view) => alive && setLoaded({ key, data: { allocation: view.allocation, weeks: view.weeks } }))
      .catch((err: unknown) => alive && setLoaded({ key, error: actionErrorMessage(err, "Không tải được giờ theo loại việc") }));
    return () => {
      alive = false;
    };
  }, [key, personId, month]);

  const shown = loaded?.key === key ? loaded : null;
  if (!shown) return <div className="h-[290px] animate-pulse rounded-xl border border-slate-200 bg-white motion-reduce:animate-none" aria-hidden />;
  if ("error" in shown) {
    return (
      <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700">
        {shown.error}
      </p>
    );
  }
  return (
    <section aria-label={`Giờ trên lịch tháng ${month.slice(5)}/${month.slice(0, 4)} theo tuần và loại việc`} data-week-time-by-kind>
      <ByWeekPanel allocation={shown.data.allocation} weeks={shown.data.weeks} />
    </section>
  );
}
