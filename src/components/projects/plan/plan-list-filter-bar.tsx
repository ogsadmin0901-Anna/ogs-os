"use client";

import { useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import { FilterAvatar } from "@/components/filters/assignee-avatar-filter";
import { MultiSelectFilter } from "@/components/filters/multi-select-filter";
import type { MultiSelectOption } from "@/components/filters/multi-select-menu";
import {
  NO_PERSON,
  PLAN_ORIGIN_FILTERS,
  PLAN_ORIGIN_LABEL,
  planListQuery,
  planReviewCounts,
  type PlanListFilter,
  type PlanOriginFilter,
} from "@/lib/projects/plan-list-filter";
import type { ProjectDetail } from "@/lib/projects/types";
import { MANAGER_LABEL } from "@/lib/work-item-manager-model";
import { cn } from "@/lib/utils";
import { FOCUS } from "../project-ui";
import { LIST_VIEW, PLAN_VIEW_PARAM } from "./plan-view";

// Thanh lọc danh sách Kế hoạch (nhớ trên URL — src/lib/projects/plan-list-filter.ts): nguồn việc (Tất cả · Người tạo · PO đề xuất · Chờ
// duyệt), PIC (người làm, gồm "Chưa gán") và Người phụ trách (gồm "Chưa chọn") — cùng ô lọc nhiều người như Backlog.

const PIC_LABEL = "PIC";
const UNASSIGNED_LABEL = "Chưa gán";
const NO_MANAGER_LABEL = "Chưa chọn";

/** Đổi bộ lọc = thay URL (giữ ?view=list), không cuộn trang. */
function useSetFilter(filter: PlanListFilter): (next: Partial<PlanListFilter>) => void {
  const router = useRouter();
  const pathname = usePathname();
  return (next) => {
    const params = new URLSearchParams({ [PLAN_VIEW_PARAM]: LIST_VIEW, ...planListQuery({ ...filter, ...next }) });
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };
}

function OriginSwitch({ value, pending, onChange }: { value: PlanOriginFilter; pending: number; onChange: (v: PlanOriginFilter) => void }) {
  return (
    <div role="group" aria-label="Lọc theo nguồn việc" className="inline-flex flex-wrap rounded-lg bg-slate-100 p-0.5">
      {PLAN_ORIGIN_FILTERS.map((o) => {
        const on = o === value;
        return (
          <button
            key={o}
            type="button"
            data-plan-origin={o}
            aria-pressed={on}
            onClick={() => onChange(o)}
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[12px] font-medium transition-colors",
              FOCUS,
              on ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
            )}
          >
            {PLAN_ORIGIN_LABEL[o]}
            {o === "cho-duyet" && pending > 0 && (
              <span className="rounded-full bg-amber-500 px-1.5 text-[10px] font-bold leading-4 text-white tabular-nums">{pending}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function PlanListFilterBar({ detail, filter }: { detail: ProjectDetail; filter: PlanListFilter }) {
  const setFilter = useSetFilter(filter);
  const { pending } = planReviewCounts(detail.groups);
  const picOptions = useMemo<MultiSelectOption[]>(
    () => [
      { value: NO_PERSON, label: UNASSIGNED_LABEL, leading: <FilterAvatar person={null} size={20} /> },
      ...detail.members.map((p) => ({ value: p.id, label: p.name, leading: <FilterAvatar person={p} size={20} /> })),
    ],
    [detail.members],
  );
  const managerOptions = useMemo<MultiSelectOption[]>(
    () => [
      { value: NO_PERSON, label: NO_MANAGER_LABEL },
      ...detail.members.filter((p) => !p.isAgent).map((p) => ({ value: p.id, label: p.name, leading: <FilterAvatar person={p} size={20} /> })),
    ],
    [detail.members],
  );
  return (
    <div role="search" aria-label="Lọc kế hoạch" data-plan-filter className="flex flex-wrap items-center gap-2">
      <OriginSwitch value={filter.origin} pending={pending} onChange={(origin) => setFilter({ origin })} />
      <MultiSelectFilter label={PIC_LABEL} options={picOptions} selected={filter.pic} onChange={(pic) => setFilter({ pic })} searchPlaceholder="Tìm người…" />
      <MultiSelectFilter
        label={MANAGER_LABEL}
        options={managerOptions}
        selected={filter.manager}
        onChange={(manager) => setFilter({ manager })}
        searchPlaceholder="Tìm người…"
      />
    </div>
  );
}
