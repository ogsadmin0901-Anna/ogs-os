"use client";

import { WORK_ITEM_STATUSES } from "@/lib/work-item-status";
import { useMemo } from "react";
import { X } from "lucide-react";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { DEADLINE_BUCKETS } from "./my-work-groups";
import { STATUS_LABEL } from "./my-work-format";
import { ALL, NONE, filterChoices, isFiltered, type DeadlineFilter, type MyWorkFilters } from "./my-work-cards-model";

// Bộ lọc danh sách My Tasks (OGS-56): Hạn · Dự án · Khách hàng · Trạng thái (CustomSelect kiểu "filter"). Lựa chọn dự án / khách hàng
// lấy từ chính danh sách đang tải; lựa chọn đã lưu mà không còn trong danh sách vẫn giữ (hiện "Không còn trong danh sách").

const DEADLINE_OPTIONS: CustomSelectOption[] = [
  { value: ALL, label: "Mọi hạn" },
  ...DEADLINE_BUCKETS.map((b) => ({ value: b.id, label: b.label })),
];

const STATUS_OPTIONS: CustomSelectOption[] = [
  { value: ALL, label: "Mọi trạng thái" },
  ...WORK_ITEM_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] })),
];

function namedOptions(
  allLabel: string,
  noneLabel: string,
  items: readonly { id: string; name: string }[],
  hasNone: boolean,
  current: string,
): CustomSelectOption[] {
  const options: CustomSelectOption[] = [{ value: ALL, label: allLabel }, ...items.map((i) => ({ value: i.id, label: i.name }))];
  if (hasNone || current === NONE) options.push({ value: NONE, label: noneLabel });
  if (current !== ALL && !options.some((o) => o.value === current)) options.push({ value: current, label: "Không còn trong danh sách" });
  return options;
}

interface FiltersProps {
  entries: readonly MyWorkEntry[];
  filters: MyWorkFilters;
  onChange: (filters: MyWorkFilters) => void;
}

export function MyTasksFilters({ entries, filters, onChange }: FiltersProps) {
  const choices = useMemo(() => filterChoices(entries), [entries]);
  const set = (patch: Partial<MyWorkFilters>) => onChange({ ...filters, ...patch });
  return (
    <div role="group" aria-label="Bộ lọc danh sách việc" className="flex flex-wrap items-center gap-2">
      <CustomSelect
        variant="filter"
        label="Hạn"
        value={filters.deadline}
        onChange={(v) => set({ deadline: v as DeadlineFilter })}
        options={DEADLINE_OPTIONS}
      />
      <CustomSelect
        variant="filter"
        label="Dự án"
        value={filters.project}
        onChange={(v) => set({ project: v })}
        options={namedOptions("Mọi dự án", "Không thuộc dự án", choices.projects, choices.hasNoProject, filters.project)}
        emptyText="Không có dự án nào"
      />
      <CustomSelect
        variant="filter"
        label="Khách hàng"
        value={filters.customer}
        onChange={(v) => set({ customer: v })}
        options={namedOptions("Mọi khách hàng", "Không có khách hàng", choices.customers, choices.hasNoCustomer, filters.customer)}
        emptyText="Không có khách hàng nào"
      />
      <CustomSelect
        variant="filter"
        label="Trạng thái"
        value={filters.status}
        onChange={(v) => set({ status: v as MyWorkFilters["status"] })}
        options={STATUS_OPTIONS}
      />
      {isFiltered(filters) && (
        <button
          type="button"
          onClick={() => onChange({ deadline: ALL, project: ALL, customer: ALL, status: ALL })}
          className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
        >
          <X size={13} aria-hidden />
          Xoá lọc
        </button>
      )}
    </div>
  );
}
