"use client";

import { useId, useMemo, useState, type ReactNode } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { CustomSelect } from "@/components/custom-select";
import { MobileSheet } from "@/components/mobile/mobile-ui";
import { PlanSearch } from "@/components/my-tasks/my-work-spaces";
import type { BacklogFilterState } from "@/hooks/use-backlog-filters";
import {
  ALL,
  NO_ASSIGNEE,
  NO_PRODUCT,
  NO_PROJECT,
  NO_SPRINT,
  NO_STAGE,
  type BacklogFilters,
  type Ref,
} from "@/lib/backlog-filter";
import { activeWorkPreset, applyWorkPreset, countPanelFilters, WORK_PRESETS, type WorkPreset } from "@/lib/space-work-filter";

// OGS-284 — bộ lọc chung của tab Danh sách và Bảng (space loại Dự án), cả máy tính lẫn điện thoại (390px): 1 ô tìm + nút "Lọc" (số bộ lọc
// đang bật) + menu riêng của tab (vd ⋯ Sprint) · hàng chip Tất cả · Hôm nay · Của tôi · Trễ hạn (chọn 1) + chip các lọc đang bật (× gỡ đúng
// lọc đó). Nút Lọc mở tấm "Bộ lọc": PIC, Người phụ trách, Dự án, Giai đoạn, Loại việc, Phiên bản, Nhóm việc, Sprint, Sản phẩm, Người / Agent AI.
// Không còn hàng avatar và nút "Chỉ việc của tôi" (trùng chip Của tôi). Lọc ghi lên URL (useBacklogFilters) → chuyển tab vẫn giữ.

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40";
const BAR_BTN = cn("inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium hover:bg-os-page min-[901px]:h-8", FOCUS);
const SHEET_BTN = cn("inline-flex h-11 items-center justify-center rounded-lg border px-3 text-[14px] font-medium transition-colors", FOCUS);
/** Danh sách chọn nhiều có ô tìm khi dài hơn. */
const SEARCHABLE_FROM = 9;

export interface WorkFilterChip {
  key: string;
  label: string;
  onRemove: () => void;
}

interface Option {
  value: string;
  label: string;
}

export interface SpaceWorkFilterBarProps extends BacklogFilterState {
  currentUserId: string | null;
  /** PIC (người làm) có việc trong danh sách. */
  people: readonly Ref[];
  /** Người phụ trách có việc trong danh sách. */
  managers: readonly Ref[];
  products: readonly Ref[];
  workTypes: readonly Ref[];
  releases: readonly { id: string; name: string }[];
  epics: readonly { id: string; title: string }[];
  sprints: readonly { id: string; name: string; status: string }[];
  projects: readonly { id: string; name: string }[];
  /** Giai đoạn có trong danh sách (việc agent làm). */
  workStages: readonly { key: string }[];
  /** Bộ chuyển Người / Agent AI / Tất cả (null = không có). */
  kindSwitch?: ReactNode;
  /** Chip của bộ chuyển khi khác mặc định. */
  kindChip?: WorkFilterChip | null;
  /** Khối thêm cuối tấm Lọc (vd Nhóm theo, Chia theo người). */
  panelExtra?: ReactNode;
  /** Chip thêm (vd Chia theo người) — tính vào số trên nút Lọc. */
  extraChips?: readonly WorkFilterChip[];
  /** Nút riêng của tab cạnh nút Lọc (vd menu ⋯ Sprint của Danh sách). */
  actions?: ReactNode;
  /** Xoá hết (mặc định = clearFilters) — tab có lọc riêng ngoài URL (Người / Agent AI, Chia theo người) truyền hàm gộp. */
  onClearAll?: () => void;
}

function Section({ label, labelId, children }: { label: string; labelId?: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5 py-3 first:pt-1">
      <h3 id={labelId} className="text-[12px] font-medium text-os-muted">{label}</h3>
      {children}
    </section>
  );
}

/** Chọn nhiều trong tấm Lọc: các nút bật / tắt (chạm được trên điện thoại), có ô tìm khi danh sách dài. */
function ToggleList({ labelId, options, selected, onChange, searchPlaceholder }: {
  labelId: string;
  options: readonly Option[];
  selected: readonly string[];
  onChange: (next: string[]) => void;
  searchPlaceholder: string;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = q ? options.filter((o) => selected.includes(o.value) || o.label.toLowerCase().includes(q)) : options;
  return (
    <div className="space-y-2">
      {options.length >= SEARCHABLE_FROM && (
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={searchPlaceholder} aria-label={searchPlaceholder}
          className={cn("h-10 w-full rounded-lg border border-os-line bg-white px-3 text-[14px] text-os-ink placeholder:text-slate-400", FOCUS)} />
      )}
      <div role="group" aria-labelledby={labelId} className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto">
        {shown.map((o) => {
          const on = selected.includes(o.value);
          return (
            <button key={o.value} type="button" aria-pressed={on}
              onClick={() => onChange(on ? selected.filter((v) => v !== o.value) : [...selected, o.value])}
              className={cn("inline-flex min-h-9 max-w-full items-center rounded-full border px-3 text-[13px] font-medium",
                on ? "border-os-primary bg-os-soft text-os-primary" : "border-os-line bg-os-surface text-os-ink hover:bg-os-page", FOCUS)}>
              <span className="truncate">{o.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function SpaceWorkFilterBar({
  filters, setFilter, clearFilters, currentUserId, people, managers, products, workTypes, releases, epics, sprints, projects, workStages,
  kindSwitch = null, kindChip = null, panelExtra = null, extraChips = [], actions = null, onClearAll,
}: SpaceWorkFilterBarProps) {
  const t = useTranslations("components.spaces.spaceWorkFilterBar");
  const tStage = useTranslations("common.workStage");
  const [open, setOpen] = useState(false);
  const ids = { pic: useId(), manager: useId(), project: useId(), stage: useId(), type: useId(), version: useId(), epic: useId(), sprint: useId(), product: useId() };

  const picOptions = useMemo<Option[]>(() => [
    ...people.map((p) => ({ value: p.id, label: p.id === currentUserId ? t("me", { name: p.name }) : p.name })),
    { value: NO_ASSIGNEE, label: t("unassigned") },
  ], [people, currentUserId, t]);
  const managerOptions = useMemo<Option[]>(() => [
    ...managers.map((p) => ({ value: p.id, label: p.id === currentUserId ? t("me", { name: p.name }) : p.name })),
    { value: NO_ASSIGNEE, label: t("notSet") },
  ], [managers, currentUserId, t]);
  const stageOptions = useMemo<Option[]>(() => [...workStages.map((s) => ({ value: s.key, label: tStage(`${s.key}.label`) })), { value: NO_STAGE, label: t("noAgentStage") }], [workStages, tStage, t]);
  const productOptions = useMemo<Option[]>(() => [...products.map((p) => ({ value: p.id, label: p.name })), { value: NO_PRODUCT, label: t("noProduct") }], [products, t]);
  const projectOptions: Option[] = [{ value: ALL, label: t("all") }, ...projects.map((p) => ({ value: p.id, label: p.name })), { value: NO_PROJECT, label: t("noProject") }];
  const sprintOptions: Option[] = [
    { value: ALL, label: t("all") },
    ...sprints.map((s) => ({ value: s.id, label: s.status === "ACTIVE" ? t("sprintActive", { name: s.name }) : s.status === "COMPLETED" ? t("sprintDone", { name: s.name }) : s.name })),
    { value: NO_SPRINT, label: t("noSprint") },
  ];
  const typeOptions: Option[] = [{ value: ALL, label: t("all") }, ...workTypes.map((w) => ({ value: w.id, label: w.name }))];
  const versionOptions: Option[] = [{ value: ALL, label: t("all") }, ...releases.map((r) => ({ value: r.id, label: r.name }))];
  const epicOptions: Option[] = [{ value: ALL, label: t("all") }, ...epics.map((e) => ({ value: e.id, label: e.title }))];

  const preset = activeWorkPreset(filters, currentUserId);
  const pickPreset = (p: WorkPreset) => {
    const next = applyWorkPreset(filters, p, currentUserId);
    (["due", "managers"] as const).forEach((key) => {
      if (next[key] !== filters[key]) setFilter(key, next[key] as never);
    });
  };

  // Chip các lọc trong tấm Lọc đang bật (Của tôi đã là chip nhanh → không lặp).
  const onlyMe = currentUserId !== null && filters.managers.length === 1 && filters.managers[0] === currentUserId;
  const chips: WorkFilterChip[] = [];
  const listChip = (key: keyof BacklogFilters, label: string, values: readonly string[], options: readonly Option[]) => {
    if (values.length === 0) return;
    const firstLabel = options.find((o) => o.value === values[0])?.label ?? values[0];
    const value = values.length > 1 ? t("more", { value: firstLabel, count: values.length - 1 }) : firstLabel;
    chips.push({ key, label: t("chip", { label, value }), onRemove: () => setFilter(key, [] as never) });
  };
  const oneChip = (key: keyof BacklogFilters, label: string, value: string, options: readonly Option[]) => {
    if (value === ALL) return;
    chips.push({ key, label: t("chip", { label, value: options.find((o) => o.value === value)?.label ?? value }), onRemove: () => setFilter(key, ALL as never) });
  };
  listChip("assignees", t("pic"), filters.assignees, picOptions);
  if (!onlyMe) listChip("managers", t("manager"), filters.managers, managerOptions);
  oneChip("projectId", t("project"), filters.projectId, projectOptions);
  listChip("stages", t("stage"), filters.stages, stageOptions);
  oneChip("workTypeId", t("workType"), filters.workTypeId, typeOptions);
  oneChip("releaseId", t("version"), filters.releaseId, versionOptions);
  oneChip("epicId", t("epic"), filters.epicId, epicOptions);
  oneChip("sprintId", t("sprint"), filters.sprintId, sprintOptions);
  listChip("products", t("product"), filters.products, productOptions);
  if (kindChip) chips.push(kindChip);
  chips.push(...extraChips);
  const panelCount = countPanelFilters(filters, currentUserId) + (kindChip ? 1 : 0) + extraChips.length;
  const canClear = chips.length > 0 || preset !== "all" || filters.query.trim() !== "";
  const clearAll = onClearAll ?? clearFilters;

  return (
    <div role="search" aria-label={t("filterAria")} className="space-y-2" data-space-work-filter>
      <div className="flex min-w-0 items-center gap-2">
        <PlanSearch value={filters.query} onChange={(v) => setFilter("query", v)} className="min-w-0 flex-1 sm:max-w-[320px]" />
        <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog"
          className={cn(BAR_BTN, panelCount > 0 ? "border-os-primary bg-os-soft text-os-primary" : "border-os-line bg-os-surface text-os-ink")}
          data-space-work-filter-open>
          <SlidersHorizontal size={15} aria-hidden />
          {t("filter")}
          {panelCount > 0 && (
            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-os-primary px-1.5 text-[11px] font-semibold tabular-nums text-white">
              {panelCount}<span className="sr-only"> {t("countAria", { count: panelCount })}</span>
            </span>
          )}
        </button>
        {actions}
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <div role="radiogroup" aria-label={t("presetsAria")} className="flex flex-wrap items-center gap-1.5">
          {WORK_PRESETS.map((p) => {
            const on = preset === p;
            return (
              <button key={p} type="button" role="radio" aria-checked={on} onClick={() => pickPreset(p)} title={p === "all" ? undefined : t(`presetHint.${p}`)}
                className={cn("inline-flex h-8 items-center whitespace-nowrap rounded-full border px-3 text-[13px] font-medium transition-colors",
                  on ? "border-os-primary bg-os-primary text-white" : "border-os-line bg-os-surface text-os-ink hover:bg-os-page", FOCUS)}
                data-work-preset={p}>
                {t(`preset.${p}`)}
              </button>
            );
          })}
        </div>
        {chips.length > 0 && <span aria-hidden className="mx-0.5 hidden h-5 w-px bg-os-line sm:inline-block" />}
        {chips.length > 0 && (
          <ul aria-label={t("activeAria")} className="contents">
            {chips.map((c) => (
              <li key={c.key} className="min-w-0 max-w-full">
                <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-os-line bg-os-surface py-0.5 pl-2.5 pr-0.5 text-[12px] text-os-ink">
                  <span className="min-w-0 truncate">{c.label}</span>
                  <button type="button" onClick={c.onRemove} aria-label={t("removeChip", { name: c.label })}
                    className={cn("inline-flex size-7 shrink-0 items-center justify-center rounded-full text-os-muted hover:bg-os-page hover:text-os-ink", FOCUS)}
                    data-work-filter-remove={c.key}>
                    <X size={13} aria-hidden />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
        {canClear && (
          <button type="button" onClick={clearAll} className={cn("inline-flex h-8 items-center rounded-md px-2 text-[12px] font-medium text-os-primary hover:bg-os-soft", FOCUS)}>
            {t("clear")}
          </button>
        )}
      </div>

      {open && (
        <MobileSheet title={t("filterTitle")} onClose={() => setOpen(false)}>
          <div className="divide-y divide-os-line-soft" data-space-work-filter-sheet>
            {picOptions.length > 1 && (
              <Section label={t("pic")} labelId={ids.pic}>
                <ToggleList labelId={ids.pic} options={picOptions} selected={filters.assignees} onChange={(v) => setFilter("assignees", v)} searchPlaceholder={t("searchInList")} />
              </Section>
            )}
            {managerOptions.length > 1 && (
              <Section label={t("manager")} labelId={ids.manager}>
                <ToggleList labelId={ids.manager} options={managerOptions} selected={filters.managers} onChange={(v) => setFilter("managers", v)} searchPlaceholder={t("searchInList")} />
              </Section>
            )}
            {projects.length > 0 && (
              <Section label={t("project")} labelId={ids.project}>
                <CustomSelect size="md" fullWidth value={filters.projectId} onChange={(v) => setFilter("projectId", v)} options={projectOptions} aria-labelledby={ids.project} />
              </Section>
            )}
            {(workStages.length > 0 || filters.stages.length > 0) && (
              <Section label={t("stage")} labelId={ids.stage}>
                <ToggleList labelId={ids.stage} options={stageOptions} selected={filters.stages} onChange={(v) => setFilter("stages", v)} searchPlaceholder={t("searchInList")} />
              </Section>
            )}
            {workTypes.length > 0 && (
              <Section label={t("workType")} labelId={ids.type}>
                <CustomSelect size="md" fullWidth value={filters.workTypeId} onChange={(v) => setFilter("workTypeId", v)} options={typeOptions} aria-labelledby={ids.type} />
              </Section>
            )}
            {releases.length > 0 && (
              <Section label={t("version")} labelId={ids.version}>
                <CustomSelect size="md" fullWidth value={filters.releaseId} onChange={(v) => setFilter("releaseId", v)} options={versionOptions} aria-labelledby={ids.version} />
              </Section>
            )}
            {epics.length > 0 && (
              <Section label={t("epic")} labelId={ids.epic}>
                <CustomSelect size="md" fullWidth value={filters.epicId} onChange={(v) => setFilter("epicId", v)} options={epicOptions} aria-labelledby={ids.epic} />
              </Section>
            )}
            {sprints.length > 0 && (
              <Section label={t("sprint")} labelId={ids.sprint}>
                <CustomSelect size="md" fullWidth value={filters.sprintId} onChange={(v) => setFilter("sprintId", v)} options={sprintOptions} aria-labelledby={ids.sprint} />
              </Section>
            )}
            {products.length > 0 && (
              <Section label={t("product")} labelId={ids.product}>
                <ToggleList labelId={ids.product} options={productOptions} selected={filters.products} onChange={(v) => setFilter("products", v)} searchPlaceholder={t("searchInList")} />
              </Section>
            )}
            {kindSwitch && <Section label={t("kind")}>{kindSwitch}</Section>}
            {panelExtra}
          </div>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={clearAll} disabled={!canClear}
              className={cn(SHEET_BTN, "flex-1 border-os-line bg-os-surface text-os-ink disabled:opacity-50")}>
              {t("clear")}
            </button>
            <button type="button" onClick={() => setOpen(false)}
              className={cn("inline-flex h-11 flex-1 items-center justify-center rounded-lg bg-os-primary px-3 text-[14px] font-semibold text-white hover:bg-os-primary-hover", FOCUS)}>
              {t("done")}
            </button>
          </div>
        </MobileSheet>
      )}
    </div>
  );
}

/** Khối thêm của tấm Lọc (cùng kiểu với các khối có sẵn). */
export function WorkFilterSection({ label, labelId, children }: { label: string; labelId?: string; children: ReactNode }) {
  return <Section label={label} labelId={labelId}>{children}</Section>;
}
