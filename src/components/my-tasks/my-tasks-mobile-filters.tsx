"use client";

import type { ReactNode } from "react";
import { Plus, SlidersHorizontal, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { PlanSearch } from "./my-work-spaces";

// Bộ lọc của trang Công việc trên điện thoại.
// OGS-351 (mockup My Task Studio): bỏ hàng chip nhanh + tấm Lọc kéo lên của OGS-278. Điện thoại (≤ 900px) dùng chung trang V3 với máy tính;
// bộ lọc là khối `.filters` nằm ngay dưới hàng công cụ, chỉ hiện khi bấm "☷ Bộ lọc" (bấm lại / Xong → ẩn), 2 cột. Chọn là lọc ngay.
// MobileSearchBar (ô tìm + nút Lọc + chip đang lọc) còn dùng ở Board của space trên điện thoại (space-board-mobile.tsx).

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40";
const BAR_BTN = cn(
  "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium hover:bg-os-page",
  FOCUS,
);

export interface MobileFilterChip {
  key: string;
  label: string;
  onRemove: () => void;
}

/** Ô tìm + nút Lọc + chip bộ lọc đang bật. */
export function MobileSearchBar({
  search,
  onSearch,
  chips,
  count,
  onOpenFilters,
  onCreate,
  hideSearch = false,
}: {
  search: string;
  onSearch: (value: string) => void;
  chips: readonly MobileFilterChip[];
  /** OGS-315: số trên nút Lọc (countMobileFilters). Thiếu = số chip đang lọc. */
  count?: number;
  onOpenFilters: () => void;
  /** OGS-313: nút + → form gọn Quick Add. */
  onCreate?: () => void;
  /** OGS-316: chế độ Workload không có ô tìm (chỉ còn nút Lọc + chip đang lọc). */
  hideSearch?: boolean;
}) {
  const t = useTranslations("components.myTasks.myTasksMobile");
  const active = count ?? chips.length;
  return (
    <div className="space-y-2">
      <div role="search" className="flex items-center gap-2">
        {hideSearch ? <div className="min-w-0 flex-1" /> : <PlanSearch value={search} onChange={onSearch} className="min-w-0 flex-1" />}
        <button
          type="button"
          onClick={onOpenFilters}
          aria-haspopup="dialog"
          className={cn(BAR_BTN, active > 0 ? "border-os-primary bg-os-soft text-os-primary" : "border-os-line bg-os-surface text-os-ink")}
          data-my-tasks-filter-open
        >
          <SlidersHorizontal size={15} aria-hidden />
          {t("loc")}
          {active > 0 && (
            <span
              className="inline-flex min-w-5 items-center justify-center rounded-full bg-os-primary px-1.5 text-[11px] font-semibold tabular-nums text-white"
              data-my-tasks-filter-count
            >
              {active}
            </span>
          )}
        </button>
        {onCreate && (
          <button
            type="button"
            onClick={onCreate}
            aria-haspopup="dialog"
            aria-label={t("taoViecNhanh")}
            title={t("taoViecNhanh")}
            className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-os-primary text-white shadow-sm hover:opacity-90", FOCUS)}
            data-my-tasks-quick-add
          >
            <Plus size={18} aria-hidden />
          </button>
        )}
      </div>
      {chips.length > 0 && (
        <ul aria-label={t("dangLoc")} className="flex flex-wrap gap-1.5" data-my-tasks-active-filters>
          {chips.map((c) => (
            <li key={c.key} className="min-w-0 max-w-full">
              <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-os-line bg-os-surface py-0.5 pl-2.5 pr-0.5 text-[12px] text-os-ink">
                <span className="min-w-0 truncate">{c.label}</span>
                <button
                  type="button"
                  onClick={c.onRemove}
                  aria-label={t("boLocChip", { name: c.label })}
                  className={cn("inline-flex size-7 shrink-0 items-center justify-center rounded-full text-os-muted hover:bg-os-page hover:text-os-ink", FOCUS)}
                  data-my-tasks-filter-remove={c.key}
                >
                  <X size={13} aria-hidden />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Nút "☷ Bộ lọc" (điện thoại): mở / đóng khối lọc. `count` = số mục đang khác mặc định (0 → không hiện số). */
export function WorkFilterToggle({ open, count, controls, onToggle }: { open: boolean; count: number; controls: string; onToggle: () => void }) {
  const t = useTranslations("components.myTasks.workV3");
  const active = count > 0;
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      aria-label={active ? `${t("boLoc")} (${count})` : t("boLoc")}
      onClick={onToggle}
      className={cn(
        "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-semibold transition-colors",
        FOCUS,
        open || active ? "border-os-primary bg-os-soft text-os-primary" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
      )}
      data-work-filter-toggle={open ? "open" : "closed"}
    >
      <span aria-hidden>☷</span>
      {t("boLoc")}
      {active && (
        <span aria-hidden className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-os-primary px-1.5 text-[11px] font-semibold tabular-nums text-white" data-work-filter-count>
          {count}
        </span>
      )}
    </button>
  );
}

/** 1 ô của khối lọc (nhãn nhỏ + điều khiển). `wide` = chiếm cả 2 cột (nút chọn nhiều lựa chọn). */
export function WorkFilterCell({ label, wide = false, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <section className={cn("min-w-0 space-y-1.5", wide && "col-span-2")}>
      <h3 className="text-[12px] font-medium text-slate-500">{label}</h3>
      {children}
    </section>
  );
}

/** Khối lọc ẩn / hiện (2 cột) + Đặt lại / Xong. Các ô do màn cha dựng (dùng lại điều khiển sẵn có). */
export function WorkFilterBlock({
  id,
  onClose,
  onReset,
  canReset,
  children,
}: {
  id: string;
  onClose: () => void;
  onReset: () => void;
  canReset: boolean;
  children: ReactNode;
}) {
  const t = useTranslations("components.myTasks.workV3");
  const tFilter = useTranslations("components.myTasks.myWorkFilter");
  return (
    <div id={id} role="group" aria-label={t("boLoc")} className="rounded-xl border border-slate-200 bg-white p-3" data-work-filters>
      <div className="grid grid-cols-2 gap-x-3 gap-y-3">{children}</div>
      <div className="mt-3 flex gap-2 border-t border-slate-100 pt-3">
        <button
          type="button"
          onClick={onReset}
          disabled={!canReset}
          className={cn(BAR_BTN, "h-11 flex-1 justify-center border-slate-200 bg-white text-slate-700 disabled:opacity-50")}
          data-work-filters-reset
        >
          {tFilter("datLaiBoLoc")}
        </button>
        <button
          type="button"
          onClick={onClose}
          className={cn("inline-flex h-11 flex-1 items-center justify-center rounded-lg bg-os-primary px-3 text-[14px] font-semibold text-white hover:bg-os-primary-hover", FOCUS)}
          data-work-filters-close
        >
          {tFilter("xong")}
        </button>
      </div>
    </div>
  );
}
