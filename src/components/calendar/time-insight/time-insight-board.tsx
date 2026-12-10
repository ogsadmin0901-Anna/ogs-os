"use client";

import { useEffect, useState } from "react";
import { monthOf, shiftMonth } from "@/lib/calendar-periods";
import { vnToday } from "@/lib/calendar-time";
import type { CalendarContext } from "@/lib/time-block-types";
import type { TimeInsightView } from "@/lib/time-insight/types";
import { taskLinkedMinutes } from "@/lib/time-insight/allocation";
import { ErrorCard, LoadingSkeleton } from "@/components/calendar/product-week/product-week-ui";
import { AllocationSection } from "./allocation-section";
import { EfficiencySection } from "./efficiency-section";
import { FreeTimeSection } from "./free-time-section";
import { TimeInsightHeader } from "./time-insight-header";
import { VERDICT_TONE, fmtHours, fmtPercent, share } from "./time-insight-format";
import { useSlotCreate } from "./use-slot-create";
import { useTimeInsight } from "./use-time-insight";
import { useTranslations } from "next-intl";

// Calendar → tab "Phân bổ thời gian" (owner 2026-10-28): 1 người × 1 tháng, từ dữ liệu Lịch — thời gian cho việc gì, có
// hiệu quả không, còn trống lúc nào. URL: ?view=time&person=<id>&month=YYYY-MM (bỏ person khi là tôi, bỏ month khi là
// tháng này) — replaceState, chia sẻ link được. Dữ liệu: src/actions/time-insight.ts · model: src/lib/time-insight.

export interface TimeInsightBoardProps {
  context: CalendarContext;
  initialPerson: string;
  initialMonth: string;
  initialView: TimeInsightView | null;
  initialError?: string | null;
}

function HeadlineStrip({ view }: { view: TimeInsightView }) {
  const { allocation, free, efficiency } = view;
  const taskMinutes = taskLinkedMinutes(allocation.byKind);
  const items = [
    { key: "total", label: "Trên lịch", value: fmtHours(allocation.totalMinutes), sub: `${allocation.blockCount} sự kiện` },
    { key: "task", label: "Cho việc", value: fmtPercent(efficiency.share.rate), sub: `${fmtHours(taskMinutes)} gắn việc` },
    { key: "free", label: "Còn trống", value: fmtHours(free.remainingFreeMinutes), sub: `${fmtPercent(share(free.remainingFreeMinutes, free.remainingCapacityMinutes))} giờ làm còn lại` },
    { key: "verdict", label: "Hiệu quả", value: efficiency.verdict.label, sub: efficiency.verdict.reasons[0]?.text ?? "" },
  ];
  return (
    <ul aria-label="Tóm tắt tháng" className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 lg:grid-cols-4">
      {items.map((item) => (
        <li key={item.key} className="min-w-0 bg-white px-3 py-2.5 sm:px-4" data-time-headline={item.key}>
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{item.label}</span>
          {item.key === "verdict" ? (
            <p className="mt-1 truncate">
              <span className={`inline-block rounded-full px-2.5 py-0.5 text-[13px] font-semibold leading-tight ${VERDICT_TONE[efficiency.verdict.level].pill}`}>{item.value}</span>
            </p>
          ) : (
            <p className="mt-0.5 truncate text-[22px] font-semibold leading-tight tabular-nums text-slate-900">{item.value}</p>
          )}
          <p className="truncate text-[11px] text-slate-500" title={item.sub}>{item.sub}</p>
        </li>
      ))}
    </ul>
  );
}

export function TimeInsightBoard({ context, initialPerson, initialMonth, initialView, initialError = null }: TimeInsightBoardProps) {
  const [person, setPerson] = useState(initialPerson);
  const [month, setMonth] = useState(initialMonth);
  const { view, error, loading, reload } = useTimeInsight({ person, month }, initialView, initialError);
  const [thisMonth] = useState(() => monthOf(initialView?.today ?? vnToday()));
  const viewable = context.viewable.find((p) => p.id === person);
  const canSchedule = (view?.person.id === person ? view.canSchedule : false) && (viewable?.canManage ?? false);
  const slot = useSlotCreate({ context, personId: person, onCreated: reload });

  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("view", "time");
    if (person === context.me.id) url.searchParams.delete("person");
    else url.searchParams.set("person", person);
    if (month === thisMonth) url.searchParams.delete("month");
    else url.searchParams.set("month", month);
    url.searchParams.delete("date");
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, [person, month, thisMonth, context.me.id]);

  // Đang tải tháng / người khác: vẫn hiện bản cũ (mờ) tới khi có số mới.
  const stale = !!view && (view.month !== month || view.person.id !== person);

  return (
    <div className="min-w-0 space-y-4" data-time-insight>
      <TimeInsightHeader
        month={month}
        isCurrentMonth={month === thisMonth}
        loading={loading}
        onShift={(n) => setMonth((m) => shiftMonth(m, n))}
        onThisMonth={() => setMonth(thisMonth)}
        me={context.me}
        people={context.viewable}
        person={person}
        onPerson={setPerson}
      />
      {error && !loading && <ErrorCard message={error} onRetry={reload} />}
      {view ? (
        <div className={`min-w-0 space-y-6 transition-opacity motion-reduce:transition-none ${stale ? "pointer-events-none opacity-60" : ""}`} aria-busy={loading}>
          <HeadlineStrip view={view} />
          <AllocationSection allocation={view.allocation} weeks={view.weeks} />
          <EfficiencySection report={view.efficiency} />
          <FreeTimeSection free={view.free} hours={view.workHours} weeks={view.weeks} canSchedule={canSchedule && !stale} onCreate={slot.open} />
        </div>
      ) : loading ? (
        <LoadingSkeleton />
      ) : null}
      {slot.element}
    </div>
  );
}
