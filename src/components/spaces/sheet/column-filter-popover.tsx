"use client";

import { useMemo, type ReactNode, type RefObject } from "react";
import { MultiSelectMenu } from "@/components/filters/multi-select-menu";
import { useTranslations } from "next-intl";

/** Popup lọc rộng ít nhất bằng cột, tối thiểu 240px (vẫn không vượt viewport). */
const MIN_WIDTH = 240;

export interface ColumnFilterPopoverProps {
  /** Ô tiêu đề cột: định vị (canh trái cột, thiếu chỗ thì canh phải) + rộng ≥ cột; bấm trong ô không đóng popup. */
  anchorRef: RefObject<HTMLElement | null>;
  columnLabel: string;
  /** Giá trị duy nhất của cột (đã sắp xếp tự nhiên). */
  values: readonly string[];
  selected: ReadonlySet<string> | undefined;
  /** Phần đứng trước giá trị (vd avatar ở cột Assignee / Reporter) — trang trí, aria-hidden trong menu. */
  getOptionLeading?: (value: string) => ReactNode;
  /** Nhãn hiển thị của giá trị (vd mã HIGH → "Cao"); không truyền = hiện đúng giá trị. Giá trị lọc vẫn là mã. */
  getOptionLabel?: (value: string) => string;
  onToggle: (value: string) => void;
  onSelectAll: () => void;
  onClear: () => void;
  /** returnFocus = trả focus về nút lọc (Esc / Tab), false khi bấm ra ngoài. */
  onClose: (returnFocus: boolean) => void;
}

/**
 * Popup lọc theo giá trị của một cột sheet — dùng MultiSelectMenu (portal ra body, `position: fixed`, lật lên / canh
 * phải khi thiếu chỗ, danh sách ≤ 280px tự cuộn) nên không bị khung bảng cắt ở cột đầu / cột cuối / bảng rỗng.
 */
export function ColumnFilterPopover({ anchorRef, columnLabel, values, selected, getOptionLeading, getOptionLabel, onToggle, onSelectAll, onClear, onClose }: ColumnFilterPopoverProps) {
  const t = useTranslations("components.spaces.sheet.columnFilterPopover");
  const options = useMemo(() => values.map((value) => ({ value, label: getOptionLabel?.(value) ?? value, leading: getOptionLeading?.(value) })), [values, getOptionLeading, getOptionLabel]);
  const selectedValues = useMemo(() => (selected ? [...selected] : []), [selected]);
  return (
    <MultiSelectMenu open anchorRef={anchorRef} options={options} selected={selectedValues}
      onToggle={onToggle} onSelectAll={onSelectAll} onClear={onClear} onClose={onClose}
      label={columnLabel} searchPlaceholder={t("loc", { columnLabel })} emptyText={t("khongCoGiaTri")}
      minWidth={MIN_WIDTH} flipX />
  );
}
