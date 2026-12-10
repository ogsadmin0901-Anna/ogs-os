"use client";

import { WORK_ITEM_STATUSES } from "@/lib/work-item-status";
import { useMemo } from "react";
import { X } from "lucide-react";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { DEADLINE_BUCKETS } from "./my-work-groups";
import { STATUS_LABEL } from "./my-work-format";
import { ALL, NONE, filterChoices, isFiltered, type DeadlineFilter, type MyWorkFilters } from "./my-work-cards-model";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Bộ lọc danh sách My Tasks (OGS-56): Hạn · Dự án · Khách hàng · Trạng thái (CustomSelect kiểu "filter"). Lựa chọn dự án / khách hàng
// lấy từ chính danh sách đang tải; lựa chọn đã lưu mà không còn trong danh sách vẫn giữ (hiện "Không còn trong danh sách").

const DEADLINE_OPTIONS = (t: Translate, tGroups: Translate): CustomSelectOption[] => ([
  { value: ALL, label: t("moiHan") },
  ...DEADLINE_BUCKETS(tGroups).map((b) => ({ value: b.id, label: b.label })),
]);

const STATUS_OPTIONS = (t: Translate, tFormat: Translate): CustomSelectOption[] => ([
  { value: ALL, label: t("moiTrangThai") },
  ...WORK_ITEM_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL(tFormat)[s] })),
]);

function namedOptions(t: Translate, 
  allLabel: string,
  noneLabel: string,
  items: readonly { id: string; name: string }[],
  hasNone: boolean,
  current: string,
): CustomSelectOption[] {
  const options: CustomSelectOption[] = [{ value: ALL, label: allLabel }, ...items.map((i) => ({ value: i.id, label: i.name }))];
  if (hasNone || current === NONE) options.push({ value: NONE, label: noneLabel });
  if (current !== ALL && !options.some((o) => o.value === current)) options.push({ value: current, label: t("khongConTrongDanhSach") });
  return options;
}

interface FiltersProps {
  entries: readonly MyWorkEntry[];
  filters: MyWorkFilters;
  onChange: (filters: MyWorkFilters) => void;
}

export function MyTasksFilters({ entries, filters, onChange }: FiltersProps) {
  const t = useTranslations("components.myTasks.myTasksFilters");
  const tGroups = useTranslations("components.myTasks.myWorkGroups");
  const tFormat = useTranslations("components.myTasks.myWorkFormat");
  const choices = useMemo(() => filterChoices(entries), [entries]);
  const set = (patch: Partial<MyWorkFilters>) => onChange({ ...filters, ...patch });
  return (
    <div role="group" aria-label={t("boLocDanhSachViec")} className="flex flex-wrap items-center gap-2">
      <CustomSelect
        variant="filter"
        label={t("han")}
        value={filters.deadline}
        onChange={(v) => set({ deadline: v as DeadlineFilter })}
        options={DEADLINE_OPTIONS(t, tGroups)}
      />
      <CustomSelect
        variant="filter"
        label={t("duAn")}
        value={filters.project}
        onChange={(v) => set({ project: v })}
        options={namedOptions(t, t("moiDuAn"), t("khongThuocDuAn"), choices.projects, choices.hasNoProject, filters.project)}
        emptyText={t("khongCoDuAnNao")}
      />
      <CustomSelect
        variant="filter"
        label={t("khachHang")}
        value={filters.customer}
        onChange={(v) => set({ customer: v })}
        options={namedOptions(t, t("moiKhachHang"), t("khongCoKhachHang"), choices.customers, choices.hasNoCustomer, filters.customer)}
        emptyText={t("khongCoKhachHangNao")}
      />
      <CustomSelect
        variant="filter"
        label={t("trangThai")}
        value={filters.status}
        onChange={(v) => set({ status: v as MyWorkFilters["status"] })}
        options={STATUS_OPTIONS(t, tFormat)}
      />
      {isFiltered(filters) && (
        <button
          type="button"
          onClick={() => onChange({ deadline: ALL, project: ALL, customer: ALL, status: ALL })}
          className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
        >
          <X size={13} aria-hidden />
          {t("xoaLoc")}
        </button>
      )}
    </div>
  );
}
