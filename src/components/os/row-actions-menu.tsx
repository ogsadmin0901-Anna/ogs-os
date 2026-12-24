"use client";

import { useTranslations } from "next-intl";
import { OverflowMenu, type OverflowMenuItem } from "@/components/os/overflow-menu";
import { cn } from "@/lib/utils";

// Cột Thao tác của 1 dòng bảng (OGS-251): nút viền nhỏ "Sửa" + nút "⋯" (thao tác còn lại, Xoá đặt cuối với danger) — luôn 1 dòng,
// không xuống dòng. Vùng bấm 36px trên điện thoại, 32px trên máy tính. Mục `hidden` bị bỏ; menu hết mục → ẩn luôn nút "⋯".

export type RowActionItem = OverflowMenuItem;

export function RowActionsMenu({
  name,
  onEdit,
  editLabel,
  editDisabled,
  items,
  className,
}: {
  /** Tên dòng (vd tên người dùng) — ghép vào tên đọc của nút cho trình đọc màn hình. */
  name?: string;
  /** Không có → không hiện nút "Sửa" (vd thiếu quyền sửa). */
  onEdit?: () => void;
  /** Chữ nút sửa — mặc định "Sửa". */
  editLabel?: string;
  editDisabled?: boolean;
  items: readonly RowActionItem[];
  className?: string;
}) {
  const t = useTranslations("components.os.overflowMenu");
  const hasMenu = items.some((i) => !i.hidden);
  if (!onEdit && !hasMenu) return null;
  const edit = editLabel ?? t("sua");
  return (
    <div data-row-actions="" className={cn("inline-flex flex-nowrap items-center justify-end gap-1.5 whitespace-nowrap", className)}>
      {onEdit && (
        <button
          type="button"
          onClick={onEdit}
          disabled={editDisabled}
          aria-label={name ? t("suaCho", { action: edit, name }) : undefined}
          className="os-btn os-btn-sm os-btn-secondary min-h-9 px-3 text-[13px] md:min-h-8 md:px-2.5 md:text-[12px]"
        >
          {edit}
        </button>
      )}
      {hasMenu && (
        <OverflowMenu
          items={items}
          label={name ? t("thaoTacKhacCho", { name }) : undefined}
          triggerClassName="h-9 w-9 md:h-8 md:w-8"
        />
      )}
    </div>
  );
}
