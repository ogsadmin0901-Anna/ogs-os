"use client";

import { useId, type ReactNode } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Nút "Bộ lọc" + ngăn lọc mở ngay dưới thanh công cụ (OGS-100): mọi ô lọc phụ của trang gom vào 1 nút, nút hiện số bộ lọc đang bật.
// Trang tự giữ trạng thái mở / đóng (useState) để đặt nút và ngăn ở 2 chỗ khác nhau trên thanh công cụ.

/** Nút "Bộ lọc · n" — `controls` = id của ngăn (FilterPanel nhận cùng id). */
export function FilterButton({ open, count, onToggle, controls }: { open: boolean; count: number; onToggle: () => void; controls: string }) {
  const t = useTranslations("components.os.filterPanel");
  return (
    <button
      type="button"
      data-filter-toggle
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
      className={cn("os-btn os-btn-sm os-btn-secondary", (open || count > 0) && "border-[var(--os-primary)] text-[var(--os-primary)]")}
    >
      <SlidersHorizontal size={14} aria-hidden />
      {t("boLoc")}
      {count > 0 && (
        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--os-primary)] px-1.5 text-[11px] font-bold leading-none text-white">
          {count}
          <span className="sr-only">{t("dangBat", { count })}</span>
        </span>
      )}
    </button>
  );
}

/**
 * Ngăn lọc (khung trắng viền mảnh): các ô lọc xếp lưới, chân ngăn có "Xóa lọc" (khi có lọc) và "Đóng". `clearAtStart` (khung lọc điện
 * thoại OGS-261): dưới sm "Xóa lọc" nằm mép trái chân ngăn, "Đóng" mép phải.
 */
export function FilterPanel({
  id,
  open,
  count,
  onClear,
  onClose,
  clearAtStart = false,
  children,
}: {
  id: string;
  open: boolean;
  count: number;
  onClear: () => void;
  onClose: () => void;
  clearAtStart?: boolean;
  children: ReactNode;
}) {
  const t = useTranslations("components.os.filterPanel");
  const titleId = useId();
  if (!open) return null;
  return (
    <section
      id={id}
      aria-labelledby={titleId}
      data-filter-panel
      className="rounded-[var(--os-radius-lg)] border border-[var(--os-line)] bg-white p-3 shadow-[var(--os-shadow-card)]"
    >
      <h3 id={titleId} className="sr-only">
        {t("boLoc")}
      </h3>
      <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center [&>*]:min-w-0">{children}</div>
      <div className="mt-3 flex items-center justify-end gap-2 border-t border-[var(--os-line)] pt-2">
        {count > 0 && (
          <button type="button" data-filter-clear onClick={onClear} className={cn("os-btn os-btn-sm os-btn-ghost", clearAtStart && "max-sm:mr-auto")}>
            {t("xoaLoc")}
          </button>
        )}
        <button type="button" onClick={onClose} className="os-btn os-btn-sm os-btn-secondary">
          <X size={14} aria-hidden />
          {t("dong")}
        </button>
      </div>
    </section>
  );
}
