"use client";

import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import type { CalendarPerson } from "@/lib/time-block-types";
import { PersonPicker } from "@/components/spaces/calendar/person-picker";
import { monthLabel } from "./time-insight-format";
import { FOCUS } from "./time-insight-ui";

// Đầu tab "Phân bổ thời gian": ◀ Tháng 10/2026 ▶ · Tháng này · [Lịch của: avatar ▾] (người xem được lịch — như tab Lịch).

const NAV_BTN = `inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 ${FOCUS}`;

interface TimeInsightHeaderProps {
  month: string;
  isCurrentMonth: boolean;
  loading: boolean;
  onShift: (months: number) => void;
  onThisMonth: () => void;
  me: CalendarPerson;
  people: readonly CalendarPerson[];
  person: string;
  onPerson: (id: string) => void;
}

export function TimeInsightHeader(props: TimeInsightHeaderProps) {
  const { month, isCurrentMonth, loading, onShift, onThisMonth, me, people, person, onPerson } = props;
  return (
    <header className="flex flex-wrap items-center gap-x-2 gap-y-2 rounded-lg border border-slate-200 bg-white p-2.5 sm:p-3">
      <div className="flex items-center">
        <button type="button" onClick={() => onShift(-1)} aria-label="Tháng trước" className={NAV_BTN}>
          <ChevronLeft size={18} aria-hidden />
        </button>
        <h2 aria-live="polite" className="min-w-[8.5rem] px-1 text-center text-[15px] font-semibold tabular-nums text-slate-900" data-time-month={month}>
          {monthLabel(month)}
        </h2>
        <button type="button" onClick={() => onShift(1)} aria-label="Tháng sau" className={NAV_BTN}>
          <ChevronRight size={18} aria-hidden />
        </button>
      </div>
      <button
        type="button"
        onClick={onThisMonth}
        disabled={isCurrentMonth}
        className={`h-8 rounded-md border border-slate-300 bg-white px-3 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-default disabled:border-slate-200 disabled:text-slate-500 disabled:hover:bg-white ${FOCUS}`}
      >
        Tháng này
      </button>
      {loading && <Loader2 size={16} aria-label="Đang tải" className="animate-spin text-slate-500 motion-reduce:animate-none" />}
      {/* PersonPicker co giãn theo container query (@container): rộng → "Lịch của: Tên", hẹp → avatar + tên gọi. */}
      <div className="@container min-w-0 flex-1 basis-full sm:basis-0" data-time-person-picker>
        <div className="flex min-w-0 sm:justify-end">
          <PersonPicker me={me} people={people} value={person} onChange={onPerson} />
        </div>
      </div>
    </header>
  );
}
