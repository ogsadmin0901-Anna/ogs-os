"use client";

import { useMemo, type ReactNode } from "react";
import { ChartGantt, CircleCheck, Columns3, LoaderCircle, Search } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { Input } from "@/components/ui/input";
import { AssigneeAvatarFilter } from "@/components/filters/assignee-avatar-filter";
import { FOCUS_RING, SegmentedSwitch, type SegmentOption } from "@/components/roadmap/roadmap-ui";
import type { RoadmapFilterState } from "@/hooks/use-roadmap-filters";
import { countRoadmapFilters } from "@/lib/product-roadmap-filters";
import {
  ALL_PRODUCTS_KEY,
  NO_PRODUCT_KEY,
  ROADMAP_GROUP_LABEL,
  ROADMAP_GROUPS,
  type RoadmapData,
  type RoadmapGroup,
  type RoadmapPerson,
} from "@/lib/product-roadmap-types";
import { ROADMAP_VIEWS, type RoadmapView } from "@/lib/roadmap-view-params";
import { cn } from "@/lib/utils";

// Thanh lọc của Roadmap — 1 khối phẳng như Backlog: kiểu xem (Dòng thời gian | Theo giai đoạn) · tìm · sản phẩm ·
// phụ trách · công tắc riêng của kiểu xem (children) · hiện việc đã xong · xoá bộ lọc; tóm tắt dạt phải. Mọi nút đều có
// chữ. Khung hẹp → xuống hàng.

const ALL_PRODUCTS_LABEL = "Tất cả sản phẩm";
const NO_PRODUCT_LABEL = "Chưa có sản phẩm";
const CHIP = cn("inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-[13px] font-medium transition-colors", FOCUS_RING);
const chipTone = (on: boolean) =>
  on ? "border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-800";

export interface RoadmapToolbarProps {
  data: RoadmapData;
  state: RoadmapFilterState;
  view: RoadmapView;
  onViewChange: (view: RoadmapView) => void;
  /** Các mẩu tóm tắt ("12 epic", "3 chưa lên lịch"…). */
  summary: readonly string[];
  people: readonly RoadmapPerson[];
  currentUserId: string;
  switching: boolean;
  onProductChange: (key: string) => void;
  /** Công tắc riêng của kiểu xem (bảng: Hàng). */
  children?: ReactNode;
}

const VIEW_ICON: Record<RoadmapView, ReactNode> = {
  timeline: <ChartGantt size={14} aria-hidden />,
  board: <Columns3 size={14} aria-hidden />,
};
const VIEW_OPTIONS: SegmentOption<RoadmapView>[] = ROADMAP_VIEWS.map((v) => ({ ...v, icon: VIEW_ICON[v.value] }));
const GROUP_OPTIONS: SegmentOption<RoadmapGroup>[] = ROADMAP_GROUPS.map((g) => ({ value: g, label: ROADMAP_GROUP_LABEL[g] }));

/** Hàng của bảng giai đoạn: theo goal / không nhóm. */
export function GroupSwitch({ group, onChange }: { group: RoadmapGroup; onChange: (g: RoadmapGroup) => void }) {
  return <SegmentedSwitch label="Hàng" value={group} options={GROUP_OPTIONS} onChange={onChange} />;
}

export function RoadmapToolbar(props: RoadmapToolbarProps) {
  const { data, state, summary, people, currentUserId, switching, onProductChange } = props;
  const { filters } = state;
  const productOptions = useMemo(
    () => [
      { value: ALL_PRODUCTS_KEY, label: ALL_PRODUCTS_LABEL },
      ...data.products.map((p) => ({ value: p.id, label: p.name })),
      { value: NO_PRODUCT_KEY, label: NO_PRODUCT_LABEL },
    ],
    [data.products],
  );
  const active = countRoadmapFilters({ ...filters, q: state.query });

  return (
    <div role="search" aria-label="Lọc roadmap"
      className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/60 bg-white p-3 shadow-[0_1px_3px_0_rgba(0,0,0,0.04)] sm:gap-3">
      <SegmentedSwitch strong label="Kiểu xem" value={props.view} options={VIEW_OPTIONS} onChange={props.onViewChange} />
      <div className="relative w-full min-w-0 sm:w-[220px]">
        <Search size={14} aria-hidden className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-500" />
        <Input placeholder="Tìm epic / việc" aria-label="Tìm trên roadmap" value={state.query}
          onChange={(e) => state.setQuery(e.target.value)} className="h-8 pl-7 text-[13px]" />
      </div>
      <div className="flex items-center gap-1.5">
        <CustomSelect variant="filter" label="Sản phẩm" allValue={ALL_PRODUCTS_KEY} value={data.productKey}
          onChange={onProductChange} options={productOptions} />
        {switching && <LoaderCircle size={16} aria-label="Đang tải sản phẩm" className="shrink-0 animate-spin text-slate-500" />}
      </div>
      {people.length > 0 && (
        <div className="flex items-center gap-1.5">
          <span className="text-[12px] font-medium text-slate-500">Phụ trách</span>
          <AssigneeAvatarFilter people={people} selected={filters.assignees} onChange={(v) => state.setFilter("assignees", v)}
            currentUserId={currentUserId} />
        </div>
      )}
      {props.children}
      <button type="button" onClick={() => state.setFilter("showDone", !filters.showDone)} aria-pressed={filters.showDone}
        className={cn(CHIP, chipTone(filters.showDone))} title="Hiện epic đã xong và việc đã xong trong từng epic">
        <CircleCheck size={14} aria-hidden /> Hiện việc đã xong
      </button>
      {active > 0 && (
        <button type="button" onClick={state.clearFilters}
          className={cn("h-8 rounded-md px-2 text-[12px] font-medium text-blue-700 hover:bg-blue-50", FOCUS_RING)}>
          Xoá bộ lọc ({active})
        </button>
      )}
      <p className="text-[12px] tabular-nums text-slate-500 lg:ml-auto" aria-live="polite">{summary.join(" · ")}</p>
    </div>
  );
}
