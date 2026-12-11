"use client";

import { useRef, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { TooltipIcon } from "@/components/ui/tooltip-icon";
import { ColumnFilterPopover } from "./column-filter-popover";
import { ColumnHeaderMenu } from "./column-header-menu";
import { useTranslations } from "next-intl";

export type HeaderPopoverKind = "filter" | "menu";

export interface ColumnHeaderActions {
  sort: () => void;
  toggleFilterValue: (value: string) => void;
  selectAllFilter: () => void;
  clearFilter: () => void;
  freeze: () => void;
  hide: () => void;
  addColumn: () => void;
  remove: () => void;
  resizeStart: (e: ReactMouseEvent) => void;
}

export interface SheetHeaderCellProps {
  column: { key: string; label: string };
  /** Class chung của ô tiêu đề (viền, padding, chữ). */
  baseClassName: string;
  style: CSSProperties;
  isFrozenBorder: boolean;
  isFrozenHere: boolean;
  /** Cột cố định (Type / Key / Summary): không ẩn / xoá được. */
  isLocked: boolean;
  sortDir: "asc" | "desc" | null;
  filterSelected: ReadonlySet<string> | undefined;
  /** Giá trị lọc của cột — chỉ gọi khi popup lọc đang mở. */
  getFilterValues: () => string[];
  /** Avatar trước từng giá trị lọc (cột người); không truyền = chỉ chữ. */
  getFilterLeading?: (value: string) => ReactNode;
  /** Nhãn hiển thị của từng giá trị lọc (mã → chữ đã dịch); không truyền = hiện đúng giá trị. */
  getFilterLabel?: (value: string) => string;
  openPopover: HeaderPopoverKind | null;
  onOpenPopover: (kind: HeaderPopoverKind | null) => void;
  actions: ColumnHeaderActions;
}

const FUNNEL = "M22 3H2l8 9.46V19l4 2v-8.54L22 3z";
const HOVER_ICON = "flex h-5 w-5 items-center justify-center rounded hover:bg-slate-200";
/** Padding phải của tên cột = bề rộng các huy hiệu luôn hiện (sắp xếp 20px, lọc ~28px). */
const labelReserve = (sorted: boolean, filtered: boolean) =>
  sorted && filtered ? "pr-[52px]" : filtered ? "pr-8" : sorted ? "pr-6" : "";
/** Nút đang mở popup: nền đậm như đang nhấn. */
const iconTone = (active: boolean, idle: string) => (active ? "bg-slate-200 text-slate-700" : `${idle} hover:text-slate-700`);

/**
 * Ô tiêu đề một cột sheet: tên cột + nút sắp xếp / lọc / "⋮" (hiện khi hover, giữ hiện khi popup của cột đang mở để
 * popup portal vẫn có điểm neo) + tay kéo đổi độ rộng. Popup lọc neo theo ô cột, menu "⋮" neo theo nút.
 */
export function SheetHeaderCell({
  column, baseClassName, style, isFrozenBorder, isFrozenHere, isLocked, sortDir, filterSelected, getFilterValues,
  getFilterLeading, getFilterLabel, openPopover, onOpenPopover, actions,
}: SheetHeaderCellProps) {
  const t = useTranslations("components.spaces.sheet.sheetHeaderCell");
  const cellRef = useRef<HTMLTableCellElement>(null);
  const filterTriggerRef = useRef<HTMLButtonElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const filterCount = filterSelected?.size ?? 0;
  const isFiltered = filterCount > 0;
  const isSorted = sortDir !== null;
  const filterOpen = openPopover === "filter";
  const menuOpen = openPopover === "menu";

  const toggleFilter = () => onOpenPopover(filterOpen ? null : "filter");
  // Trả focus về nút TRƯỚC khi đóng: nút còn hiện (popup đang mở) → focus-within giữ cụm nút hiện sau khi đóng.
  const closeFilter = (returnFocus: boolean) => {
    if (returnFocus) filterTriggerRef.current?.focus({ preventScroll: true });
    onOpenPopover(null);
  };
  const closeMenu = (returnFocus: boolean) => {
    if (returnFocus) menuTriggerRef.current?.focus({ preventScroll: true });
    onOpenPopover(null);
  };

  return (
    <th ref={cellRef}
      className={`${baseClassName} text-left group/th relative ${isSorted || isFiltered ? "text-blue-700" : "text-slate-600"} ${isFrozenBorder ? "border-r-2 border-r-blue-300" : ""}`}
      style={style}>
      <div className="relative">
        {/* Chừa chỗ cho huy hiệu sắp xếp / lọc (luôn hiện) để tên cột cắt "…" thay vì bị đè lên. */}
        <span className={`block truncate ${labelReserve(isSorted, isFiltered)}`}>{column.label}</span>
        {/* Icons — absolute right, bg matches header so it covers title when needed */}
        <div className="absolute right-0 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
          {isSorted && (
            <TooltipIcon label={t("sorted", { value: sortDir === "asc" ? "ascending" : "descending" })} onClick={actions.sort}
              className="flex h-5 w-5 items-center justify-center rounded bg-blue-600 text-white hover:bg-blue-700">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                {sortDir === "asc" ? <path d="M12 20V4M12 4l-5 5M12 4l5 5" /> : <path d="M12 4v16M12 20l-5-5M12 20l5-5" />}
              </svg>
            </TooltipIcon>
          )}
          {isFiltered && (
            <TooltipIcon label={t("dangLocGiaTri", { filterCount })} onClick={toggleFilter} buttonRef={filterTriggerRef}
              tooltipHidden={filterOpen} expanded={filterOpen} hasPopup="listbox"
              className="flex h-5 min-w-5 items-center justify-center gap-0.5 rounded bg-blue-600 px-1 text-white hover:bg-blue-700">
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden><path d={FUNNEL} /></svg>
              <span className="text-[10px] font-semibold leading-none tabular-nums">{filterCount}</span>
            </TooltipIcon>
          )}
          {/* Hover actions — giữ hiện khi popup của cột đang mở (popup ở portal, chuột rời ô cột) */}
          <div className={`${openPopover ? "flex" : "hidden group-hover/th:flex group-focus-within/th:flex"} items-center gap-0 bg-slate-100 rounded-sm pl-0.5`}>
            {!isSorted && (
              <TooltipIcon label={t("sortColumn")} onClick={actions.sort} className={`${HOVER_ICON} ${iconTone(false, "text-slate-400")}`}>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M8 4v16M8 4l-4 4M8 4l4 4M16 20V4M16 20l-4-4M16 20l4-4" /></svg>
              </TooltipIcon>
            )}
            {!isFiltered && (
              <TooltipIcon label={t("locCot")} onClick={toggleFilter} buttonRef={filterTriggerRef}
                tooltipHidden={filterOpen} expanded={filterOpen} hasPopup="listbox"
                className={`${HOVER_ICON} ${iconTone(filterOpen, "text-slate-400")}`}>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d={FUNNEL} /></svg>
              </TooltipIcon>
            )}
            <TooltipIcon label={t("more")} onClick={() => onOpenPopover(menuOpen ? null : "menu")} buttonRef={menuTriggerRef}
              tooltipHidden={menuOpen} expanded={menuOpen} hasPopup="menu"
              className={`flex h-5 w-4 items-center justify-center rounded hover:bg-slate-200 ${iconTone(menuOpen, "text-slate-500")}`}>
              <svg width="3" height="12" viewBox="0 0 3 12" fill="currentColor"><circle cx="1.5" cy="1.5" r="1.5" /><circle cx="1.5" cy="6" r="1.5" /><circle cx="1.5" cy="10.5" r="1.5" /></svg>
            </TooltipIcon>
          </div>
        </div>
      </div>
      {filterOpen && (
        <ColumnFilterPopover anchorRef={cellRef} columnLabel={column.label} values={getFilterValues()} selected={filterSelected}
          getOptionLeading={getFilterLeading} getOptionLabel={getFilterLabel}
          onToggle={actions.toggleFilterValue} onSelectAll={actions.selectAllFilter} onClear={actions.clearFilter} onClose={closeFilter} />
      )}
      {menuOpen && (
        <ColumnHeaderMenu anchorRef={menuTriggerRef} columnLabel={column.label} isFrozenHere={isFrozenHere} isLocked={isLocked}
          onFreeze={actions.freeze} onHide={actions.hide} onAddColumn={actions.addColumn} onRemove={actions.remove} onClose={closeMenu} />
      )}
      {/* Resize handle */}
      <div onMouseDown={actions.resizeStart}
        className="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-blue-400 active:bg-blue-500 z-10" />
    </th>
  );
}
