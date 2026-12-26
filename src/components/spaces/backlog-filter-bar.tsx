"use client";

import { useMemo } from "react";
import { Input } from "@/components/ui/input";
import { CustomSelect } from "@/components/custom-select";
import { AssigneeAvatarFilter, FilterAvatar } from "@/components/filters/assignee-avatar-filter";
import { MultiSelectFilter } from "@/components/filters/multi-select-filter";
import type { MultiSelectOption } from "@/components/filters/multi-select-menu";
import { ALL, NO_ASSIGNEE, NO_PRODUCT, NO_STAGE, countActiveFilters, type Ref } from "@/lib/backlog-filter";
import type { BacklogFilterState } from "@/hooks/use-backlog-filters";
import { useTranslations } from "next-intl";
import { MOBILE_FILTER, MobileFilterCell } from "@/components/os/mobile-filter-grid";
import { cn } from "@/lib/utils";

/** Điện thoại: ô chọn "Người phụ trách" giãn hết hàng, chip "Của tôi" giữ bề rộng theo chữ. */
const MANAGER_STRETCH =
  "max-sm:[&>button:first-child]:min-w-0 max-sm:[&>button:first-child]:max-w-none max-sm:[&>button:first-child]:flex-1 max-sm:[&>button:first-child]:justify-between";

function ProductGlyph({ muted = false }: { muted?: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={muted ? "#94a3b8" : "#0d9488"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 8l-9-5-9 5 9 5 9-5z" /><path d="M3 8v8l9 5 9-5V8" />{muted && <path d="M4 20L20 4" />}
    </svg>
  );
}

export interface BacklogFilterBarProps extends BacklogFilterState {
  people: readonly Ref[];
  /** Người phụ trách xuất hiện trong backlog (bộ lọc "Người phụ trách"). Không truyền = không hiện bộ lọc (vd space CRM). */
  managers?: readonly Ref[];
  currentUserId: string | null;
  /** Sản phẩm (thực — theo epic) xuất hiện trong backlog. */
  products: readonly Ref[];
  workTypes: readonly Ref[];
  releases: readonly { id: string; name: string }[];
  epics: readonly { id: string; title: string }[];
  /** Space Scrum: hiện Version / Epic / nhóm theo epic (CRM thì không). */
  scrum: boolean;
  groupByEpic: boolean;
  onToggleGroupByEpic: () => void;
  /** Space có dự án → hiện nút "Dự án" (nhóm theo dự án). */
  hasProjects?: boolean;
  groupByProject?: boolean;
  onToggleGroupByProject?: () => void;
  /** Giai đoạn có trong backlog (việc agent làm — lib/work-stage-model.ts); rỗng = không hiện bộ lọc Giai đoạn. */
  workStages?: readonly { key: string; label: string }[];
  /** Estimate đã định dạng: của các việc đang hiện / của toàn backlog. */
  estimate: { shown: string; total: string };
}

/** Thanh lọc Backlog: tìm kiếm + người phụ trách (avatar) + sản phẩm (nhiều) + loại CV + version + epic. */
export function BacklogFilterBar({
  filters, setFilter, clearFilters, people, managers, currentUserId, products, workTypes, releases, epics,
  scrum, groupByEpic, onToggleGroupByEpic, hasProjects = false, groupByProject = false, onToggleGroupByProject, estimate, workStages = [],
}: BacklogFilterBarProps) {
  const tlWorkItem = useTranslations("common.workItem");
  const tlWorkStage = useTranslations("common.workStage");
  const tr = useTranslations("components.spaces.backlogFilterBar");
  const activeCount = countActiveFilters(filters);
  const productOptions = useMemo<MultiSelectOption[]>(() => [
    { value: NO_PRODUCT, label: tr("noProduct"), leading: <ProductGlyph muted /> },
    ...products.map((p) => ({ value: p.id, label: p.name, leading: <ProductGlyph /> })),
  ], [products, tr]);
  const managerOptions = useMemo<MultiSelectOption[]>(() => [
    { value: NO_ASSIGNEE, label: tr("notSet") },
    ...(managers ?? []).map((p) => ({ value: p.id, label: p.id === currentUserId ? tr("me", { name: p.name }) : p.name, leading: <FilterAvatar person={p} size={20} /> })),
  ], [managers, currentUserId, tr]);
  const stageOptions = useMemo<MultiSelectOption[]>(
    // Tên giai đoạn theo ngôn ngữ người xem (common.workStage), không dùng nhãn tiếng Việt của lib.
    () => [...workStages.map((st) => ({ value: st.key, label: tlWorkStage(`${st.key}.label`) })), { value: NO_STAGE, label: tr("noAgentStage") }],
    [workStages, tlWorkStage, tr],
  );
  const onlyMineManaged = currentUserId !== null && filters.managers.length === 1 && filters.managers[0] === currentUserId;

  return (
    <div role="search" aria-label={tr("filterBacklog")}
      className={cn("flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 rounded-lg border border-slate-200/60 bg-white px-3 py-2 shadow-none", MOBILE_FILTER.grid)}>
      <div className={cn("relative min-w-0 sm:min-w-[140px] sm:max-w-[200px]", MOBILE_FILTER.full)}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" className="absolute left-2 top-1/2 -translate-y-1/2" aria-hidden><circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" /></svg>
        <Input placeholder={tr("searchBacklog")} aria-label={tr("searchBacklog")} value={filters.query}
          onChange={(e) => setFilter("query", e.target.value)} className="h-8 pl-7 text-[12px]" />
      </div>

      {/* Điện thoại (OGS-261): hàng avatar người làm và hàng "Người phụ trách" + "Tôi phụ trách" mỗi thứ chiếm cả hàng. */}
      <div className={cn(MOBILE_FILTER.full, "sm:contents")}>
        <AssigneeAvatarFilter people={people} selected={filters.assignees} onChange={(v) => setFilter("assignees", v)} currentUserId={currentUserId} />
      </div>

      {managers && (
        <div className={cn("flex items-center gap-1", MOBILE_FILTER.full, MANAGER_STRETCH)}>
          <MultiSelectFilter label={tlWorkItem("MANAGER_LABEL")} options={managerOptions} selected={filters.managers}
            onChange={(v) => setFilter("managers", v)} searchPlaceholder={tr("searchPeople")} />
          {currentUserId && (
            // OGS-283: chip "Của tôi" (thay tab Hằng ngày đã ẩn) — bật / tắt lọc Người phụ trách = tôi (?manager=me).
            <button type="button" aria-pressed={onlyMineManaged} title={tr("myManagedHint")} onClick={() => setFilter("managers", onlyMineManaged ? [] : [currentUserId])}
              className={`h-7 whitespace-nowrap rounded-full border px-3 text-[12px] font-medium transition-colors ${onlyMineManaged ? "border-blue-600 bg-blue-600 text-white hover:bg-blue-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"} focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500`}>
              {tr("myManaged")}
            </button>
          )}
        </div>
      )}

      {/* Điện thoại: khung này biến mất → các ô chọn thành ô 1/2 hàng của lưới; nút nhóm Epic / Dự án + Xóa lọc thành hàng cuối. */}
      <div className="flex flex-wrap items-center gap-2 max-sm:contents">
        {products.length > 0 && (
          <MobileFilterCell>
            <MultiSelectFilter label={tr("product")} options={productOptions} selected={filters.products}
              onChange={(v) => setFilter("products", v)} searchPlaceholder={tr("searchProduct")} />
          </MobileFilterCell>
        )}
        {(workStages.length > 0 || filters.stages.length > 0) && (
          <MobileFilterCell>
            <MultiSelectFilter label={tr("stage")} options={stageOptions} selected={filters.stages}
              onChange={(v) => setFilter("stages", v)} searchPlaceholder={tr("searchStage")} />
          </MobileFilterCell>
        )}
        {workTypes.length > 0 && (
          <MobileFilterCell>
            <CustomSelect variant="filter" label={tr("workType")} value={filters.workTypeId} onChange={(v) => setFilter("workTypeId", v)}
              options={[{ value: ALL, label: tr("allTypes") }, ...workTypes.map((w) => ({ value: w.id, label: w.name }))]} />
          </MobileFilterCell>
        )}
        {scrum && (
          <>
            <MobileFilterCell>
              <CustomSelect variant="filter" label={tr("version")} value={filters.releaseId} onChange={(v) => setFilter("releaseId", v)}
                options={[{ value: ALL, label: tr("allVersions") }, ...releases.map((r) => ({ value: r.id, label: r.name }))]} />
            </MobileFilterCell>
            <MobileFilterCell>
              <CustomSelect variant="filter" label={tr("epic")} value={filters.epicId} onChange={(v) => setFilter("epicId", v)}
                options={[{ value: ALL, label: tr("allEpics") }, ...epics.map((e) => ({ value: e.id, label: e.title }))]} />
            </MobileFilterCell>
          </>
        )}
        {(scrum || activeCount > 0) && (
          <div className={MOBILE_FILTER.actions}>
            {scrum && (
              <div className={cn(MOBILE_FILTER.end, "sm:contents")}>
                <button type="button" onClick={onToggleGroupByEpic} aria-pressed={groupByEpic} title={tr("groupByEpic")}
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${groupByEpic ? "bg-violet-100 text-violet-700" : "text-slate-500 hover:bg-slate-100"}`}>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden><path d="M3 6h18M3 12h12M3 18h6" /></svg>
                  {tr("epic")}
                </button>
                {hasProjects && (
                  <button type="button" onClick={onToggleGroupByProject} aria-pressed={groupByProject} title={tr("groupByProject")}
                    className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${groupByProject ? "bg-sky-100 text-sky-700" : "text-slate-500 hover:bg-slate-100"}`}>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden><path d="M3 6h18M3 12h12M3 18h6" /></svg>
                    {tr("project")}
                  </button>
                )}
              </div>
            )}
            {activeCount > 0 && (
              <button type="button" onClick={clearFilters}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-500 max-sm:order-first">
                {tr("clearFilters")}
                <span className="rounded-full bg-blue-600 px-1.5 text-[10px] font-bold leading-4 text-white">{activeCount}</span>
              </button>
            )}
          </div>
        )}
      </div>

      <span className="hidden sm:inline ml-auto text-[11px] text-slate-400">
        {tr.rich("estimateOf", {
          shown: estimate.shown,
          total: estimate.total,
          b: (chunks) => <strong className="text-slate-600">{chunks}</strong>,
        })}
      </span>
    </div>
  );
}
