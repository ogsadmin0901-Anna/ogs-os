"use client";

import type { KeyboardEvent } from "react";
import { CalendarRange, Rows3 } from "lucide-react";
import { formatHm } from "@/lib/calendar-task-metrics";
import { addDays, dayOfWeek, formatDayMonth, VN_WEEKDAY_LONG, type Ymd } from "@/lib/calendar-time";
import { MY_WORK_GROUPINGS, type MyWorkGrouping } from "@/lib/my-work-types";
import type { MyWorkStats } from "./my-work-groups";

// Đầu tab "My Tasks" (Calendar ?view=tasks): ngày + tuần, chọn cách nhóm (Theo hạn | Theo space) và dải số liệu nhỏ
// (đang mở · quá hạn · đến hạn tuần này · giờ đã làm tuần này trên Calendar). Tiêu đề h1 + mô tả do trang Calendar vẽ.

const GROUPING_META: Record<MyWorkGrouping, { label: string; icon: typeof Rows3 }> = {
  deadline: { label: "Theo hạn", icon: CalendarRange },
  space: { label: "Theo space", icon: Rows3 },
};

interface GroupingToggleProps {
  value: MyWorkGrouping;
  onChange: (value: MyWorkGrouping) => void;
}

/** Nhóm nút chọn 1 (radiogroup): ←/→ đổi lựa chọn, chỉ nút đang chọn nhận Tab. */
export function GroupingToggle({ value, onChange }: GroupingToggleProps) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    // currentTarget của synthetic event = null sau khi handler chạy xong → giữ lại trước khi hẹn rAF.
    const group = e.currentTarget;
    const index = MY_WORK_GROUPINGS.indexOf(value);
    const next = MY_WORK_GROUPINGS[(index + (e.key === "ArrowRight" ? 1 : -1) + MY_WORK_GROUPINGS.length) % MY_WORK_GROUPINGS.length];
    onChange(next);
    requestAnimationFrame(() => group.querySelector<HTMLButtonElement>(`[data-value="${next}"]`)?.focus());
  };
  return (
    <div
      role="radiogroup"
      aria-label="Nhóm danh sách"
      onKeyDown={onKeyDown}
      className="inline-flex shrink-0 rounded-lg border border-slate-200 bg-white p-0.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
    >
      {MY_WORK_GROUPINGS.map((option) => {
        const meta = GROUPING_META[option];
        const Icon = meta.icon;
        const selected = option === value;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            data-value={option}
            onClick={() => !selected && onChange(option)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
              selected ? "bg-slate-900 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <Icon size={13} aria-hidden />
            {meta.label}
          </button>
        );
      })}
    </div>
  );
}

type WellTone = "default" | "danger" | "warning";

const WELL_VALUE: Record<WellTone, string> = {
  default: "text-slate-900",
  danger: "text-red-600",
  warning: "text-amber-700",
};

function Well({ label, value, note, tone = "default", id }: { label: string; value: string; note: string; tone?: WellTone; id: string }) {
  return (
    <div className="min-w-0 px-4 py-3 sm:px-5">
      <dt className="truncate text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</dt>
      <dd className="mt-1">
        <span data-my-stat={id} className={`block text-[22px] font-semibold leading-tight tabular-nums ${WELL_VALUE[tone]}`}>
          {value}
        </span>
        <span className="mt-0.5 block truncate text-[12px] text-slate-500">{note}</span>
      </dd>
    </div>
  );
}

interface HeaderProps {
  today: Ymd;
  weekStart: Ymd;
  stats: MyWorkStats;
  weekSpentMinutes: number;
  grouping: MyWorkGrouping;
  onGroupingChange: (value: MyWorkGrouping) => void;
}

export function MyTasksHeader({ today, weekStart, stats, weekSpentMinutes, grouping, onGroupingChange }: HeaderProps) {
  const weekEnd = addDays(weekStart, 6);
  return (
    <header className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
          {VN_WEEKDAY_LONG[dayOfWeek(today)]}, {formatDayMonth(today)} · Tuần {formatDayMonth(weekStart)} – {formatDayMonth(weekEnd)}
        </p>
        <GroupingToggle value={grouping} onChange={onGroupingChange} />
      </div>
      <dl
        aria-label="Tổng quan việc của tôi"
        className="grid grid-cols-2 overflow-hidden rounded-xl border border-slate-200/70 bg-white shadow-[0_1px_3px_0_rgba(15,23,42,0.04)] sm:grid-cols-4 sm:divide-x sm:divide-slate-100 [&>div:nth-child(n+3)]:border-t [&>div:nth-child(n+3)]:border-slate-100 sm:[&>div:nth-child(n+3)]:border-t-0 [&>div:nth-child(even)]:border-l [&>div:nth-child(even)]:border-slate-100 sm:[&>div:nth-child(even)]:border-l-0"
      >
        <Well id="open" label="Đang mở" value={String(stats.open)} note={`${stats.items} việc · ${stats.subtasks} subtask`} />
        <Well
          id="overdue"
          label="Quá hạn"
          value={String(stats.overdue)}
          note={stats.overdue > 0 ? "Cần xử lý trước" : "Không có việc trễ"}
          tone={stats.overdue > 0 ? "danger" : "default"}
        />
        <Well
          id="due-week"
          label="Đến hạn tuần này"
          value={String(stats.dueThisWeek)}
          note={`Đến hết CN ${formatDayMonth(weekEnd)}`}
          tone={stats.dueThisWeek > 0 ? "warning" : "default"}
        />
        <Well id="week-spent" label="Đã làm tuần này" value={formatHm(weekSpentMinutes)} note="Trên lịch của bạn" />
      </dl>
    </header>
  );
}
