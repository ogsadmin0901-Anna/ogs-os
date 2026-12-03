"use client";

import { CustomSelect } from "@/components/custom-select";
import {
  SCOPE_SHARED,
  STATUS_LABEL,
  type MemoryKind,
  type MemoryStatus,
  type TrainingCounts,
  type TrainingFilters,
  type TrainingSpace,
} from "@/lib/agent-training/types";
import { cn } from "@/lib/utils";
import { FOCUS, KIND_OPTIONS } from "./training-ui";

// Bộ lọc 1 hàng của trang Kiến thức: Trạng thái (Chờ duyệt / Đang dùng / Đã lưu trữ, kèm số) · Loại · Space. Agent đang xem chọn ở cột
// "Xem theo", ô tìm ở đầu danh sách. Bộ lọc nằm trên URL (agent-hub/hub-board.tsx).

const ALL = "all";
/** Chờ duyệt đứng đầu: việc cần làm trước. */
const STATUS_ORDER: readonly MemoryStatus[] = ["DRAFT", "ACTIVE", "ARCHIVED"];

interface TrainingFilterBarProps {
  filters: TrainingFilters;
  counts: TrainingCounts;
  spaces: TrainingSpace[];
  onChange: (next: TrainingFilters) => void;
}

export function TrainingFilterBar({ filters, counts, spaces, onChange }: TrainingFilterBarProps) {
  const set = (patch: Partial<TrainingFilters>) => onChange({ ...filters, ...patch });
  const spaceOptions = [
    { value: ALL, label: "Tất cả" },
    { value: SCOPE_SHARED, label: "Toàn hệ thống" },
    ...spaces.map((s) => ({ value: s.id, label: `${s.key} — ${s.name}` })),
  ];

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label="Trạng thái" className="inline-flex max-w-full overflow-x-auto rounded-lg border border-slate-200 bg-slate-100/70 p-0.5">
        {STATUS_ORDER.map((status) => {
          const active = filters.status === status;
          const waiting = status === "DRAFT" && counts.DRAFT > 0;
          return (
            <button
              key={status}
              type="button"
              aria-pressed={active}
              onClick={() => set({ status })}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1 text-[13px] font-semibold transition-colors",
                FOCUS,
                active ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
              )}
            >
              {STATUS_LABEL[status]}
              <span
                className={cn(
                  "rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
                  waiting ? "bg-amber-100 text-amber-800" : active ? "bg-slate-100 text-slate-700" : "bg-white/70 text-slate-500",
                )}
              >
                {counts[status]}
              </span>
            </button>
          );
        })}
      </div>
      <CustomSelect
        variant="filter"
        label="Loại"
        value={filters.kind ?? ALL}
        options={[{ value: ALL, label: "Tất cả" }, ...KIND_OPTIONS]}
        onChange={(v) => set({ kind: v === ALL ? null : (v as MemoryKind) })}
      />
      <CustomSelect variant="filter" label="Space" value={filters.scope ?? ALL} options={spaceOptions} onChange={(v) => set({ scope: v === ALL ? null : v })} />
    </div>
  );
}
