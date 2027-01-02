"use client";

import type { ReactNode } from "react";
import { WorkSearch } from "./work-v3";
import { WorkFilterBlock, WorkFilterToggle } from "./my-tasks-mobile-filters";

// OGS-437 — hàng công cụ điện thoại (≤ 900px) của tab Công việc ở Khách hàng, FIN, People, theo mẫu My Work: ô tìm + nút "☷ Bộ lọc" (số bộ
// lọc đang bật) chung 1 hàng · hàng nút riêng bên dưới (Tạo việc / Áp mẫu) · bấm Bộ lọc → dải lọc 2 cột của My Work (Đặt lại · Xong). Các ô
// lọc do tab dựng (WorkFilterCell). Máy tính (≥ 901px) ẩn cả khối — tab giữ hàng lọc cũ.

export function WorkTabMobileBar({
  search,
  onSearch,
  placeholder,
  ariaLabel,
  filtersId,
  filtersOpen,
  onFiltersOpen,
  filterCount,
  onReset,
  actions,
  children,
}: {
  search: string;
  onSearch: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
  filtersId: string;
  filtersOpen: boolean;
  onFiltersOpen: (open: boolean) => void;
  /** Số ô lọc đang khác mặc định (0 → nút không hiện số). */
  filterCount: number;
  /** Đặt lại các ô lọc trong dải (không xoá ô tìm). */
  onReset: () => void;
  /** Nút Tạo việc / Áp mẫu — 1 hàng riêng dưới ô tìm; không có → không có hàng. */
  actions?: ReactNode;
  /** Các ô lọc (WorkFilterCell). */
  children: ReactNode;
}) {
  return (
    <div className="min-[901px]:hidden" data-work-tab-mobile-bar>
      <div className="flex flex-col gap-[9px] border-b border-[#e3e9e1] p-3">
        <div role="search" className="flex min-w-0 items-center gap-[9px]">
          <WorkSearch value={search} onChange={onSearch} placeholder={placeholder} ariaLabel={ariaLabel} />
          <WorkFilterToggle open={filtersOpen} count={filterCount} controls={filtersId} onToggle={() => onFiltersOpen(!filtersOpen)} />
        </div>
        {actions && (
          <div className="flex min-w-0 items-center gap-[9px] [&>*]:min-w-0 [&>*]:flex-1" data-work-tab-mobile-actions>
            {actions}
          </div>
        )}
      </div>
      {filtersOpen && (
        <WorkFilterBlock id={filtersId} onClose={() => onFiltersOpen(false)} onReset={onReset} canReset={filterCount > 0}>
          {children}
        </WorkFilterBlock>
      )}
    </div>
  );
}
