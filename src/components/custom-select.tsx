"use client";

import { Fragment, useState, useRef, useEffect, useCallback, useId, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useDropdownPosition } from "@/hooks/use-dropdown-position";
import { groupRuns, OPTION_GROUP_DIVIDER_CLASS, OPTION_GROUP_HEADER_CLASS } from "@/lib/people-options";
import { useTranslations } from "next-intl";

export interface CustomSelectOption {
  value: string;
  label: string;
  /** Nội dung đứng trước nhãn (avatar người, chấm màu trạng thái…) — hiện trong menu và trên trigger mặc định (aria-hidden). */
  leading?: ReactNode;
  /**
   * Nhóm (vd "Agent" — src/lib/people-options.ts): các lựa chọn LIỀN NHAU cùng nhóm nằm dưới 1 dòng tiêu đề nhóm (không chọn
   * được, bàn phím bỏ qua; tìm kiếm hết lựa chọn của nhóm thì ẩn tiêu đề). Đặt lựa chọn không nhóm TRƯỚC các nhóm.
   * Không có nhóm → hiển thị như cũ.
   */
  group?: string;
  /** Cấp trong cây (vd team con trên sơ đồ tổ chức) — chỉ thụt lề dòng trong menu, trigger không đổi. */
  depth?: number;
  /** Chữ tìm thêm, không hiện (vd họ tên hồ sơ Nhân sự khi khác tên tài khoản — OGS-232): ô tìm khớp nhãn HOẶC chữ này. */
  keywords?: string;
  /** Hiện mờ, không chọn được (vd lựa chọn CEO khi người sửa chưa là CEO — OGS-219). Máy chủ vẫn phải tự chặn. */
  disabled?: boolean;
}

type Option = CustomSelectOption;

/**
 * Thuộc tính đánh dấu menu (portal ra body) của CustomSelect — popover chứa CustomSelect dùng
 * `target.closest(CUSTOM_SELECT_MENU_SELECTOR)` để không coi bấm vào menu là "bấm ra ngoài".
 */
export const CUSTOM_SELECT_MENU_SELECTOR = "[data-custom-select-menu]";

interface CustomSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  placeholder?: string;
  disabled?: boolean;
  /**
   * "filter" = nút lọc kiểu Jira: gọn (h-8), tự co theo nội dung, hiện "Nhãn" khi chưa
   * chọn và "Nhãn: giá trị" + tô xanh khi đang lọc. Dùng `label` + `allValue`.
   */
  variant?: "default" | "filter";
  /** Cỡ trigger mặc định: "md" = h-10 (form thường), "sm" = h-8 (form gọn, hàng công cụ). */
  size?: "md" | "sm";
  /**
   * Trigger tuỳ biến (vd avatar tròn / badge trạng thái trong ô bảng): thay nội dung trigger mặc định,
   * kiểu lấy hoàn toàn từ `triggerClassName`. Vẫn là combobox chuẩn (bàn phím, aria) + menu portal.
   */
  triggerContent?: ReactNode;
  /** Class cho trigger tuỳ biến (chỉ dùng cùng `triggerContent`). */
  triggerClassName?: string;
  /** Bề rộng tối thiểu của menu (px) khi trigger hẹp hơn danh sách — mặc định 200 với trigger tuỳ biến. */
  menuMinWidth?: number;
  /** Nhãn filter (variant="filter"), vd "Loại CV". */
  label?: string;
  /** Giá trị coi là "tất cả / chưa lọc" (variant="filter"), mặc định "all". */
  allValue?: string;
  /**
   * variant="filter": nút rộng hết khung chứa (hàng lọc điện thoại) thay vì co theo nội dung tối đa 200px.
   * "belowLg" = chỉ rộng hết khung dưới 1024px (lưới lọc điện thoại), từ lg trở lại co theo nội dung.
   */
  fullWidth?: boolean | "belowLg";
  /**
   * OGS-440 (variant="filter", hiện chỉ khung Tài chính bật): từ lg tên ô ("Kỳ", "Tài khoản"…) luôn hiện đủ, bỏ giới hạn 200px — chỉ
   * phần giá trị quá dài mới bị rút gọn (tối đa 180px), rê chuột xem đủ "Tên: giá trị". Dưới lg giữ như cũ (cùng co theo ô lưới).
   * Mặc định false = hành vi cũ.
   */
  keepLabel?: boolean;
  /** Optional accessible label for the trigger when no visible label is associated. */
  "aria-label"?: string;
  /** Optional id of an external element labelling the trigger. */
  "aria-labelledby"?: string;
  /** Optional id forwarded to the trigger element. */
  id?: string;
  /** Luôn hiện ô tìm, kể cả danh sách ngắn. Mặc định: chỉ hiện khi có hơn 5 lựa chọn. */
  alwaysSearchable?: boolean;
  /** Chữ khi tìm không ra lựa chọn nào. Mặc định "No results". */
  emptyText?: string;
  /** Mở menu ngay khi hiện (ô chọn trong Sheet khách hàng — nhấp đúp / F2 là mở danh sách). */
  defaultOpen?: boolean;
  /** Menu đóng mà không chọn gì (Esc, bấm ra ngoài, bấm lại nút). */
  onDismiss?: () => void;
}

/** Filter menu: tối đa 320px nhưng không rộng hơn viewport (điện thoại 320px). */
const FILTER_MENU_MAX_WIDTH = "min(320px, calc(100vw - 16px))";
/** Bề rộng tối thiểu của menu khi trigger hẹp (filter / trigger tuỳ biến). */
const NARROW_TRIGGER_MENU_MIN_WIDTH = 200;

const TRIGGER_SIZE_CLASS = {
  md: "h-10 rounded-lg px-3 text-sm",
  sm: "h-8 rounded-md px-2.5 text-[13px]",
} as const;

/** Tìm không phân biệt hoa thường / dấu tiếng Việt ("thang" khớp "Thắng"). */
function normalizeSearch(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/đ/gi, "d").toLowerCase().trim();
}

export function CustomSelect({
  value,
  onChange,
  options,
  placeholder: placeholderProp,
  disabled = false,
  variant = "default",
  size = "md",
  triggerContent,
  triggerClassName = "",
  menuMinWidth,
  label,
  allValue = "all",
  fullWidth = false,
  keepLabel = false,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  id,
  alwaysSearchable = false,
  emptyText: emptyTextProp,
  defaultOpen = false,
  onDismiss,
}: CustomSelectProps) {
  const t = useTranslations("components.customSelect");
  const placeholder = placeholderProp ?? t("chon");
  const emptyText = emptyTextProp ?? t("khongCoKetQua");
  const [open, setOpen] = useState(defaultOpen);
  // Bản mới nhất cho listener gắn document (mousedown ra ngoài).
  const dismissRef = useRef({ open, onDismiss });
  useEffect(() => {
    dismissRef.current = { open, onDismiss };
  });
  const [search, setSearch] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const baseId = useId();
  const listboxId = `${baseId}-listbox`;
  const optionId = (index: number) => `${baseId}-option-${index}`;

  const selected = options.find((o) => o.value === value);
  // Menu luôn nằm trong viewport: lật lên khi sát đáy màn hình, giới hạn chiều cao + cuộn trong.
  const { style: menuPosition, anchorWidth } = useDropdownPosition(open, triggerRef, dropdownRef);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (
        triggerRef.current && !triggerRef.current.contains(e.target as Node) &&
        dropdownRef.current && !dropdownRef.current.contains(e.target as Node)
      ) {
        if (dismissRef.current.open) dismissRef.current.onDismiss?.();
        setOpen(false);
        setSearch("");
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  useEffect(() => {
    // preventScroll: menu là fixed — focus không được kéo trang cuộn theo.
    if (open) inputRef.current?.focus({ preventScroll: true });
  }, [open]);

  const searchable = alwaysSearchable || options.length > 5;
  const needle = normalizeSearch(search);
  const filtered = needle
    ? options.filter((o) => normalizeSearch(o.label).includes(needle) || (!!o.keywords && normalizeSearch(o.keywords).includes(needle)))
    : options;

  // Keep the highlighted index in range as the filtered list changes. When the
  // list is open, default the highlight to the currently selected option (or the
  // first item) so keyboard users have a clear starting point.
  useEffect(() => {
    if (!open) {
      setActiveIndex(-1);
      return;
    }
    setActiveIndex((prev) => {
      if (filtered.length === 0) return -1;
      if (prev >= 0 && prev < filtered.length) return prev;
      const selectedIndex = filtered.findIndex((o) => o.value === value);
      return selectedIndex >= 0 ? selectedIndex : 0;
    });
  }, [open, filtered, value]);

  // Ensure the highlighted option stays visible while navigating with the keyboard.
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const node = dropdownRef.current?.querySelector<HTMLElement>(`#${CSS.escape(optionId(activeIndex))}`);
    node?.scrollIntoView({ block: "nearest" });
    // optionId is derived from baseId which is stable for this component instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeIndex]);

  const openDropdown = useCallback(() => {
    if (disabled) return;
    setOpen(true);
    setSearch("");
  }, [disabled]);

  const closeDropdown = useCallback((returnFocus: boolean) => {
    setOpen(false);
    setSearch("");
    dismissRef.current.onDismiss?.();
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  const selectOption = useCallback(
    (option: Option | undefined) => {
      if (!option || option.disabled) return;
      onChange(option.value);
      setOpen(false);
      setSearch("");
      triggerRef.current?.focus();
    },
    [onChange],
  );

  const handleTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (open) return; // When open, focus lives on the search input which owns navigation.
    switch (e.key) {
      case "ArrowDown":
      case "ArrowUp":
      case "Enter":
      case " ":
        e.preventDefault();
        openDropdown();
        break;
      default:
        break;
    }
  };

  const handleListKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActiveIndex((prev) => {
          if (filtered.length === 0) return -1;
          return prev < filtered.length - 1 ? prev + 1 : 0;
        });
        break;
      case "ArrowUp":
        e.preventDefault();
        setActiveIndex((prev) => {
          if (filtered.length === 0) return -1;
          return prev > 0 ? prev - 1 : filtered.length - 1;
        });
        break;
      case "Home":
        if (filtered.length > 0) {
          e.preventDefault();
          setActiveIndex(0);
        }
        break;
      case "End":
        if (filtered.length > 0) {
          e.preventDefault();
          setActiveIndex(filtered.length - 1);
        }
        break;
      case "Enter":
        e.preventDefault();
        if (activeIndex >= 0 && activeIndex < filtered.length) {
          selectOption(filtered[activeIndex]);
        }
        break;
      case "Escape":
        e.preventDefault();
        closeDropdown(true);
        break;
      default:
        break;
    }
  };

  const activeDescendant = open && activeIndex >= 0 ? optionId(activeIndex) : undefined;

  const isFilterActive = variant === "filter" && value !== allValue && value !== "";
  const hasCustomTrigger = triggerContent !== undefined;

  // Thuộc tính chung của mọi kiểu trigger: combobox mở listbox (bàn phím + aria).
  const triggerProps = {
    ref: triggerRef,
    id,
    type: "button" as const,
    role: "combobox" as const,
    "aria-haspopup": "listbox" as const,
    "aria-expanded": open,
    "aria-controls": open ? listboxId : undefined,
    "aria-activedescendant": activeDescendant,
    "aria-labelledby": ariaLabelledBy,
    onClick: () => {
      if (disabled) return;
      if (open) onDismiss?.();
      setOpen(!open);
      setSearch("");
    },
    onKeyDown: handleTriggerKeyDown,
    disabled,
  };

  // Trigger hẹp (filter / tuỳ biến) → menu có bề rộng tối thiểu; trigger mặc định → menu rộng bằng trigger.
  const menuStyle: CSSProperties =
    variant === "filter" || hasCustomTrigger
      ? { ...menuPosition, minWidth: Math.max(anchorWidth, menuMinWidth ?? NARROW_TRIGGER_MENU_MIN_WIDTH), maxWidth: FILTER_MENU_MAX_WIDTH }
      : { ...menuPosition, width: anchorWidth || undefined, minWidth: menuMinWidth };

  // 1 dòng option; `index` = vị trí trong `filtered` (id option / activeIndex) — tiêu đề nhóm không chiếm chỉ số.
  const renderOption = (option: Option, index: number) => {
    const isSelected = option.value === value;
    const isActive = index === activeIndex;
    return (
      <button
        key={option.value}
        id={optionId(index)}
        type="button"
        role="option"
        aria-selected={isSelected}
        aria-disabled={option.disabled || undefined}
        tabIndex={-1}
        onClick={() => {
          if (option.disabled) return;
          onChange(option.value);
          setOpen(false);
          setSearch("");
        }}
        onMouseEnter={() => setActiveIndex(index)}
        style={option.depth ? { paddingLeft: 12 + option.depth * 16 } : undefined}
        className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] transition-colors ${
          option.disabled
            ? "cursor-not-allowed text-slate-400"
            : isSelected
            ? "bg-blue-50 font-medium text-blue-700"
            : isActive
              ? "bg-slate-50 text-slate-700"
              : "text-slate-700 hover:bg-slate-50"
        }`}
      >
        {option.leading ? (
          <span className="flex min-w-0 flex-1 items-center gap-2 leading-snug">
            {/* Avatar / chấm màu chỉ để trang trí — tên truy cập của option = nhãn. */}
            <span aria-hidden="true" className="flex shrink-0">{option.leading}</span>
            <span className="min-w-0">{option.label}</span>
          </span>
        ) : (
          <span className="min-w-0 flex-1 leading-snug">{option.label}</span>
        )}
        {isSelected && (
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="shrink-0 text-blue-600">
            <path d="M3 8L6.5 11.5L13 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        )}
      </button>
    );
  };

  return (
    <>
      {hasCustomTrigger ? (
        <button
          {...triggerProps}
          aria-label={ariaLabel ?? selected?.label ?? placeholder}
          className={`${triggerClassName} ${disabled ? "cursor-default" : "cursor-pointer"}`}
        >
          {triggerContent}
        </button>
      ) : variant === "filter" ? (
        <button
          {...triggerProps}
          aria-label={ariaLabel ?? label ?? placeholder}
          // OGS-440: giá trị có thể bị rút gọn → rê chuột xem đủ "Tên: giá trị".
          title={keepLabel ? (isFilterActive && selected ? `${label ?? placeholder}: ${selected.label}` : (label ?? placeholder)) : undefined}
          className={`inline-flex h-8 ${
            fullWidth === "belowLg"
              ? `w-full max-w-full justify-between lg:w-auto ${keepLabel ? "" : "lg:max-w-[min(200px,100%)]"} lg:justify-start`
              : fullWidth
                ? "w-full max-w-full justify-between"
                : keepLabel
                  ? "max-w-full"
                  : "max-w-[min(200px,100%)]"
          } items-center gap-1 rounded-md border px-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 ${
            isFilterActive
              ? "border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100"
              : open
                ? "border-slate-300 bg-slate-50 text-slate-700"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          } ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
        >
          {keepLabel ? (
            // OGS-440: tên ô không co (chỉ bị chặn ở bề rộng nút), phần giá trị nhận chỗ còn lại + rút gọn (từ lg tối đa 180px).
            <span className="flex min-w-0 items-center">
              <span className="max-w-full shrink-0 truncate">
                {label ?? placeholder}
                {isFilterActive && selected ? <span className="font-semibold">:</span> : null}
              </span>
              {isFilterActive && selected ? (
                <span data-filter-value="" className="min-w-0 truncate pl-1 font-semibold lg:max-w-[180px]">{selected.label}</span>
              ) : null}
            </span>
          ) : (
            <span className="truncate">
              {label ?? placeholder}
              {isFilterActive && selected ? <span className="font-semibold">: {selected.label}</span> : null}
            </span>
          )}
          <svg
            width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"
            className={`shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""} ${isFilterActive ? "text-blue-500" : "text-slate-400"}`}
          >
            <path d="M4 6L8 10L12 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>
      ) : (
      <button
        {...triggerProps}
        aria-label={ariaLabel ?? (selected ? undefined : placeholder)}
        className={`flex w-full items-center justify-between border transition-all ${TRIGGER_SIZE_CLASS[size]} ${
          open
            ? "border-blue-500 bg-white shadow-[0_0_0_3px_color-mix(in_oklab,var(--brand-600)_10%,transparent)]"
            : "border-slate-200 bg-slate-50/50 hover:border-slate-300"
        } ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
      >
        {selected?.leading ? (
          <span className="flex min-w-0 flex-1 items-center gap-2 text-left text-slate-900">
            <span aria-hidden="true" className="flex shrink-0">{selected.leading}</span>
            <span className="min-w-0 truncate">{selected.label}</span>
          </span>
        ) : (
          <span className={`min-w-0 flex-1 truncate text-left ${selected ? "text-slate-900" : "text-slate-500"}`}>
            {selected?.label ?? placeholder}
          </span>
        )}
        <svg
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
          className={`ml-2 shrink-0 text-slate-400 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        >
          <path d="M4 6L8 10L12 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </button>
      )}

      {open && typeof document !== "undefined" && createPortal(
        <div
          ref={dropdownRef}
          data-custom-select-menu=""
          style={menuStyle}
          className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_12px_40px_-8px_rgba(0,0,0,0.15)]"
          onKeyDown={handleListKeyDown}
        >
          {searchable && (
            <div className="shrink-0 border-b border-slate-100 p-2">
              <input
                ref={inputRef}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("tim")}
                role="combobox"
                aria-expanded={true}
                aria-controls={listboxId}
                aria-activedescendant={activeDescendant}
                aria-autocomplete="list"
                aria-label={t("timTrongDanhSach")}
                className="w-full rounded-md border-0 bg-slate-50 px-3 py-1.5 text-[13px] text-slate-700 outline-none placeholder:text-slate-500"
              />
            </div>
          )}
          <div
            id={listboxId}
            role="listbox"
            tabIndex={searchable ? -1 : 0}
            aria-activedescendant={activeDescendant}
            ref={searchable ? undefined : (node) => {
              // When there is no search input, the listbox itself must be focusable
              // so keyboard navigation works. Focus it once on open.
              if (node && open) node.focus({ preventScroll: true });
            }}
            className="max-h-[200px] min-h-0 overflow-y-auto overscroll-contain py-1 outline-none"
          >
            {filtered.length === 0 ? (
              <div className="px-3 py-3 text-center text-[12px] text-slate-500">{emptyText}</div>
            ) : (
              // Đoạn không nhóm: option nằm thẳng trong listbox (như cũ). Đoạn có nhóm: role="group" + tiêu đề role="presentation"
              // (mẫu listbox nhóm của WAI-ARIA APG) — tiêu đề không phải option nên activeIndex / phím mũi tên tự bỏ qua.
              groupRuns(filtered).map((run, runIndex) => {
                const rows = run.items.map(({ item, index }) => renderOption(item, index));
                if (run.group === undefined) return <Fragment key={`run-${runIndex}`}>{rows}</Fragment>;
                const headerId = `${baseId}-group-${runIndex}`;
                return (
                  <div key={`run-${runIndex}`} role="group" aria-labelledby={headerId}>
                    <div
                      id={headerId}
                      role="presentation"
                      className={`${OPTION_GROUP_HEADER_CLASS} ${runIndex > 0 ? OPTION_GROUP_DIVIDER_CLASS : ""}`}
                    >
                      {run.group}
                    </div>
                    {rows}
                  </div>
                );
              })
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
