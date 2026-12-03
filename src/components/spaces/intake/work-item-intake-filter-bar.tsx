"use client";

import { useMemo } from "react";
import { Input } from "@/components/ui/input";
import { CustomSelect } from "@/components/custom-select";
import { AssigneeAvatarFilter } from "@/components/filters/assignee-avatar-filter";
import { MultiSelectFilter } from "@/components/filters/multi-select-filter";
import type { MultiSelectOption } from "@/components/filters/multi-select-menu";
import { ALL, NO_PRODUCT, type Ref } from "@/lib/backlog-filter";
import { DISCOVERY_FILTER_NONE } from "@/lib/validations/intake";
import type { BacklogFilterState } from "@/hooks/use-backlog-filters";
import { countIntakeFilters } from "./intake-filter";

// Thanh lọc tab Discovery — cùng dáng, cùng bề rộng + cùng state/URL với BacklogFilterBar (useBacklogFilters, ?q=
// &assignee=&product=&type=&epic=), bỏ Version (đề xuất chưa gắn version được); Epic có thêm "Chưa gắn Epic"
// (?epic=none); bên phải là tổng điểm của mục đang xem (thay cho "Estimate" của Backlog). Luật lọc: ./intake-filter.

const NO_PRODUCT_LABEL = "Không có sản phẩm";

function ProductGlyph({ muted = false }: { muted?: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={muted ? "#94a3b8" : "#0d9488"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 8l-9-5-9 5 9 5 9-5z" /><path d="M3 8v8l9 5 9-5V8" />{muted && <path d="M4 20L20 4" />}
    </svg>
  );
}

export interface WorkItemIntakeFilterBarProps extends BacklogFilterState {
  people: readonly Ref[];
  currentUserId: string | null;
  products: readonly Ref[];
  workTypes: readonly Ref[];
  epics: readonly { id: string; title: string }[];
  /** Tổng điểm của mục đang xem: các dòng đang hiện / cả mục. */
  points: { shown: number; total: number };
}

export function WorkItemIntakeFilterBar({
  filters, setFilter, clearFilters, people, currentUserId, products, workTypes, epics, points,
}: WorkItemIntakeFilterBarProps) {
  const activeCount = countIntakeFilters(filters);
  const productOptions = useMemo<MultiSelectOption[]>(() => [
    { value: NO_PRODUCT, label: NO_PRODUCT_LABEL, leading: <ProductGlyph muted /> },
    ...products.map((p) => ({ value: p.id, label: p.name, leading: <ProductGlyph /> })),
  ], [products]);

  return (
    <div role="search" aria-label="Lọc Discovery"
      className="flex flex-col flex-wrap items-stretch gap-2 rounded-lg border border-slate-200/60 bg-white px-3 py-2 shadow-[0_1px_3px_0_rgba(0,0,0,0.04)] sm:flex-row sm:items-center">
      <div className="relative min-w-0 sm:min-w-[140px] sm:max-w-[200px]">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" className="absolute left-2 top-1/2 -translate-y-1/2" aria-hidden><circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" /></svg>
        <Input placeholder="Tìm theo tên hoặc mã" aria-label="Tìm trong Discovery" value={filters.query}
          onChange={(e) => setFilter("query", e.target.value)} className="h-8 pl-7 text-[12px]" />
      </div>

      <AssigneeAvatarFilter people={people} selected={filters.assignees} onChange={(v) => setFilter("assignees", v)} currentUserId={currentUserId} />

      <div className="flex flex-wrap items-center gap-2">
        {products.length > 0 && (
          <MultiSelectFilter label="Sản phẩm" options={productOptions} selected={filters.products}
            onChange={(v) => setFilter("products", v)} searchPlaceholder="Tìm sản phẩm…" />
        )}
        {workTypes.length > 1 && (
          <CustomSelect variant="filter" label="Loại CV" value={filters.workTypeId} onChange={(v) => setFilter("workTypeId", v)}
            options={[{ value: ALL, label: "Tất cả loại" }, ...workTypes.map((w) => ({ value: w.id, label: w.name }))]} />
        )}
        <CustomSelect variant="filter" label="Epic" value={filters.epicId} onChange={(v) => setFilter("epicId", v)}
          options={[
            { value: ALL, label: "Tất cả epic" },
            { value: DISCOVERY_FILTER_NONE, label: "Chưa gắn Epic" },
            ...epics.map((e) => ({ value: e.id, label: e.title })),
          ]} />
        {activeCount > 0 && (
          <button type="button" onClick={clearFilters}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-500">
            Xoá bộ lọc
            <span className="rounded-full bg-blue-600 px-1.5 text-[10px] font-bold leading-4 text-white">{activeCount}</span>
          </button>
        )}
      </div>

      <span className="hidden text-[11px] text-slate-500 sm:ml-auto sm:inline" title="Tổng điểm ước lượng của mục đang xem">
        Điểm: <strong className="font-semibold text-slate-700">{points.shown}</strong>
        {activeCount > 0 && <> / <strong className="font-semibold text-slate-700">{points.total}</strong></>}
      </span>
    </div>
  );
}
