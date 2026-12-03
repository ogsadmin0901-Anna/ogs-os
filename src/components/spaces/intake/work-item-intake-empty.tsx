"use client";

import { CalendarClock, CircleCheck, CircleSlash, Compass, Hourglass, Plus, SearchX } from "lucide-react";
import { DISCOVERY_EMPTY_TEXT, DISCOVERY_FILTERED_EMPTY } from "./intake-copy";
import type { DiscoverySection } from "./types";

const ICON: Record<DiscoverySection, typeof Compass> = {
  proposed: Compass,
  next: CalendarClock,
  later: Hourglass,
  acceptedRecent: CircleCheck,
  declined: CircleSlash,
};

interface WorkItemIntakeEmptyProps {
  section: DiscoverySection;
  /** Mục có dữ liệu nhưng bộ lọc ẩn hết. */
  filteredOut: boolean;
  onClearFilters: () => void;
  /** Có → nút "Đề xuất User Story" (mở hộp đề xuất) ở trạng thái trống của mục "Cần quyết định". */
  onPropose?: () => void;
}

/** Trạng thái trống của danh sách Discovery: một dòng nói rõ chuyện gì + việc nên làm tiếp. */
export function WorkItemIntakeEmpty({ section, filteredOut, onClearFilters, onPropose }: WorkItemIntakeEmptyProps) {
  const Icon = filteredOut ? SearchX : ICON[section];
  const text = filteredOut ? DISCOVERY_FILTERED_EMPTY : DISCOVERY_EMPTY_TEXT[section];
  return (
    <div className="flex flex-col items-center gap-1 px-6 py-9 text-center" data-testid="intake-empty">
      <Icon size={20} strokeWidth={1.75} className="mb-1 text-slate-400" aria-hidden />
      <p className="text-[13px] font-medium text-slate-700">{text.title}</p>
      <p className="max-w-[380px] text-[12px] leading-5 text-slate-500">{text.hint}</p>
      {filteredOut && (
        <button type="button" onClick={onClearFilters}
          className="mt-1.5 rounded-md px-2 py-1 text-[12px] font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
          Xoá bộ lọc
        </button>
      )}
      {!filteredOut && section === "proposed" && onPropose && (
        <button type="button" onClick={onPropose} aria-haspopup="dialog"
          className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-[12px] font-semibold text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.05)] transition-colors hover:border-blue-300 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
          <Plus size={13} strokeWidth={2.5} aria-hidden />
          Đề xuất User Story
        </button>
      )}
    </div>
  );
}
