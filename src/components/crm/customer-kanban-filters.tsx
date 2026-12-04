"use client";

// Thanh lọc dùng chung của kiểu xem Kanban và Bản đồ trang Khách hàng (EXC-2048, EXC-2193, EXC-2219 G3): ô tìm tên khách +
// Sale phụ trách / Nguồn / Tỉnh / Nhóm khách (mỗi lựa chọn kèm số khách của cả tab), nằm trên đường dẫn nên đổi Kanban ↔
// Bản đồ vẫn giữ lọc.
import type { ReactNode } from "react";
import { CustomSelect } from "@/components/custom-select";
import { BTN_LINK, FilterBar, SearchBox } from "@/components/crm/crm-filter-ui";
import { NO_GROUP_LABEL, type GroupRef } from "@/lib/crm/customer-group-model";
import { FILTER_ALL, FILTER_NONE, labelWithCount, provinceKey, type KanbanFilterCounts } from "@/lib/crm/customer-stage-model";
import type { CrmPerson } from "@/components/crm/crm-page-utils";

export interface CustomerKanbanFilterValues {
  /** id sale / FILTER_NONE / FILTER_ALL (trang đã tính lọc mặc định theo người đăng nhập). */
  owner: string;
  source: string;
  province: string;
  group: string;
  q: string;
}

export function CustomerKanbanFilters({ members, data, filters, setParams, toolbar }: {
  members: CrmPerson[];
  data: { counts: KanbanFilterCounts; sources: { id: string; name: string }[]; provinces: string[]; groups: GroupRef[] };
  filters: CustomerKanbanFilterValues;
  setParams: (patch: Record<string, string | null>) => void;
  /** Nhóm nút kiểu xem, đặt cuối thanh lọc. */
  toolbar?: ReactNode;
}) {
  const filtering = Boolean((filters.owner && filters.owner !== FILTER_ALL) || filters.source || filters.province || filters.group || filters.q);

  // keepAll: ô Sale phụ trách ghi "all" lên đường dẫn để F5 / gửi link vẫn là "Tất cả" (không quay về lọc theo mình).
  // EXC-2193: mỗi lựa chọn kèm số khách của cả tab (không theo ô tìm / ô lọc khác); `bucket` khoá theo `countKey` của lựa chọn.
  const select = (
    label: string,
    key: string,
    value: string,
    none: string,
    bucket: Record<string, number>,
    opts: { value: string; label: string; countKey?: string }[],
    keepAll = false,
  ) => (
    <CustomSelect
      variant="filter"
      label={label}
      allValue={FILTER_ALL}
      value={value || FILTER_ALL}
      onChange={(v) => setParams({ [key]: v === FILTER_ALL && !keepAll ? null : v })}
      options={[
        { value: FILTER_ALL, label: labelWithCount("Tất cả", data.counts.total) },
        { value: FILTER_NONE, label: labelWithCount(none, bucket[FILTER_NONE]) },
        ...opts.map((o) => ({ value: o.value, label: labelWithCount(o.label, bucket[o.countKey ?? o.value]) })),
      ]}
    />
  );

  return (
    <FilterBar>
      <SearchBox
        value={filters.q}
        onSearch={(v) => setParams({ q: v || null })}
        placeholder="Tìm theo tên khách hàng"
        label="Tìm theo tên khách hàng"
      />
      {select("Sale phụ trách", "owner", filters.owner, "Chưa có người phụ trách", data.counts.owner, members.map((m) => ({ value: m.id, label: m.name })), true)}
      {select("Nguồn khách", "src", filters.source, "Chưa có nguồn", data.counts.source, data.sources.map((s) => ({ value: s.id, label: s.name })))}
      {select("Tỉnh", "prov", filters.province, "Chưa có tỉnh", data.counts.province, data.provinces.map((p) => ({ value: p, label: p, countKey: provinceKey(p) })))}
      {select("Nhóm khách", "grp", filters.group, NO_GROUP_LABEL, data.counts.group, data.groups.map((g) => ({ value: g.id, label: g.name })))}
      {filtering && (
        <button type="button" className={BTN_LINK} onClick={() => setParams({ owner: FILTER_ALL, src: null, prov: null, grp: null, q: null })}>
          Xoá lọc
        </button>
      )}
      {toolbar && <div className="ml-auto">{toolbar}</div>}
    </FilterBar>
  );
}
