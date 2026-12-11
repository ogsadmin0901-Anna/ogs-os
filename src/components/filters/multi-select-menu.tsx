"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useDropdownPosition } from "@/hooks/use-dropdown-position";
import { useTranslations } from "next-intl";

export interface MultiSelectOption {
  value: string;
  label: string;
  /** Avatar / icon trước nhãn (aria-hidden). */
  leading?: ReactNode;
  /** Cấp trong cây (vd team con) — thụt lề dòng trong menu. */
  depth?: number;
  /** Tên nhóm: lựa chọn liền nhau cùng nhóm có 1 dòng tiêu đề phía trên (vd "Thành viên" / "Freelancer"). */
  group?: string;
  /** Nút nhỏ cuối dòng (vd "Sửa") — bấm KHÔNG bật / tắt lựa chọn. */
  trailing?: ReactNode;
  /** Chữ phụ khi rê chuột (title). */
  hint?: string;
}

export interface MultiSelectMenuProps {
  open: boolean;
  /** Trigger đã mở menu — để định vị + bỏ qua khi bấm ra ngoài. */
  anchorRef: RefObject<HTMLElement | null>;
  options: readonly MultiSelectOption[];
  selected: readonly string[];
  onToggle: (value: string) => void;
  /** Bỏ chọn mọi giá trị trong menu này (nút cuối menu, chỉ hiện khi đang chọn). */
  onClear?: () => void;
  /** returnFocus = trả focus về trigger (Esc / Tab), false khi bấm ra ngoài. */
  onClose: (returnFocus: boolean) => void;
  /** Nhãn truy cập của danh sách, vd "Người phụ trách". */
  label: string;
  searchPlaceholder?: string;
  /** Có → chân menu luôn hiện "Chọn tất cả" + "Bỏ chọn" (thay cho nút "Bỏ chọn" chỉ hiện khi đang chọn). */
  onSelectAll?: () => void;
  /** Bề rộng tối thiểu (px): menu rộng = max(trigger, minWidth), không vượt viewport. Không có → 300px. */
  minWidth?: number;
  /** Lật ngang: canh trái trigger khi bên phải đủ chỗ, không thì canh phải trigger. */
  flipX?: boolean;
  /** Chữ khi menu không có lựa chọn nào (khác "Không tìm thấy" khi ô tìm kiếm lọc hết). */
  emptyText?: string;
  /** Nút thêm ở chân menu (vd "+ Thêm freelancer") — luôn hiện. */
  footerAction?: { label: string; onClick: () => void };
}

/** Rộng tối đa 300px nhưng không vượt viewport (điện thoại 320px). */
const MENU_WIDTH = "min(300px, calc(100vw - 16px))";
const widthWithin = (px: number) => `min(${px}px, calc(100vw - 16px))`;
/** Nút trong chân menu nhận Tab (ô tìm kiếm luôn là phần tử đầu). */
const FOOTER_ACTION = "button[data-menu-action]:not(:disabled)";
const norm = (s: string) => s.toLocaleLowerCase("vi").normalize("NFC");

/**
 * Menu chọn nhiều (portal ra body): ô tìm kiếm + danh sách checkbox. Bàn phím: ↑/↓/Home/End di chuyển,
 * Enter bật/tắt, Esc / Tab đóng (trả focus về trigger). Bấm ra ngoài → đóng. Menu đứng mở khi chọn
 * để tick được nhiều giá trị liền tay.
 */
export function MultiSelectMenu(props: MultiSelectMenuProps) {
  if (!props.open || typeof document === "undefined") return null;
  // Mount lại mỗi lần mở → ô tìm kiếm + dòng đang trỏ tự reset.
  return createPortal(<MenuBody {...props} />, document.body);
}

function MenuBody({ anchorRef, options, selected, onToggle, onClear, onClose, label, searchPlaceholder, onSelectAll, minWidth, flipX, emptyText, footerAction }: MultiSelectMenuProps) {
  const t = useTranslations("components.filters.multiSelectMenu");
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const baseId = useId();
  const listId = `${baseId}-list`;
  const optionId = (i: number) => `${baseId}-opt-${i}`;
  const { style, anchorWidth } = useDropdownPosition(true, anchorRef, menuRef, { flipX });
  const width = minWidth === undefined ? MENU_WIDTH : widthWithin(Math.max(anchorWidth, minWidth));

  const visible = useMemo(() => {
    const q = norm(query.trim());
    return q ? options.filter((o) => norm(o.label).includes(q)) : options;
  }, [options, query]);
  const activeIndex = visible.length === 0 ? -1 : Math.min(active, visible.length - 1);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const selectedHere = options.filter((o) => selectedSet.has(o.value)).length;

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    function onPointerDown(e: MouseEvent) {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      onClose(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [anchorRef, onClose]);

  useEffect(() => {
    if (activeIndex < 0) return;
    menuRef.current?.querySelector<HTMLElement>(`#${CSS.escape(optionId(activeIndex))}`)?.scrollIntoView({ block: "nearest" });
    // optionId chỉ phụ thuộc baseId (ổn định trong vòng đời menu).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex]);

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    // Nút ở chân menu đang focus: Enter/Space là của nút, chỉ Esc/Tab do menu xử lý.
    const onFooterButton = e.target instanceof HTMLButtonElement && e.target.hasAttribute("data-menu-action");
    if (onFooterButton && e.key !== "Escape" && e.key !== "Tab") return;
    const last = visible.length - 1;
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); setActive(activeIndex >= last ? 0 : activeIndex + 1); break;
      case "ArrowUp": e.preventDefault(); setActive(activeIndex <= 0 ? last : activeIndex - 1); break;
      case "Home": e.preventDefault(); setActive(0); break;
      case "End": e.preventDefault(); setActive(last); break;
      case "Enter":
        e.preventDefault();
        if (activeIndex >= 0) onToggle(visible[activeIndex].value);
        break;
      // stopPropagation: Esc chỉ đóng menu, không đóng luôn side panel / modal phía dưới.
      case "Escape": e.preventDefault(); e.stopPropagation(); onClose(true); break;
      case "Tab": {
        // Tab giữa ô tìm kiếm ↔ các nút ở chân menu; ra khỏi menu → đóng, focus về trigger
        // trước rồi trình duyệt chuyển tiếp sang phần tử kế (không chặn mặc định).
        const stops = [inputRef.current, ...(menuRef.current?.querySelectorAll<HTMLElement>(FOOTER_ACTION) ?? [])];
        const edge = e.shiftKey ? stops[0] : stops[stops.length - 1];
        if (e.target !== edge) break;
        onClose(true);
        break;
      }
      default: break;
    }
  }

  const activeDescendant = activeIndex >= 0 ? optionId(activeIndex) : undefined;

  return (
    <div ref={menuRef} style={{ ...style, width }} onKeyDown={handleKeyDown}
      className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_12px_40px_-8px_rgba(15,23,42,0.22)]">
      <div className="shrink-0 border-b border-slate-100 p-2">
        <input ref={inputRef} value={query} onChange={(e) => { setQuery(e.target.value); setActive(0); }}
          placeholder={searchPlaceholder ?? t("tim")} role="combobox" aria-expanded aria-controls={listId}
          aria-activedescendant={activeDescendant} aria-autocomplete="list" aria-label={t("tim2", { value: label.toLowerCase() })}
          className="w-full rounded-md border border-transparent bg-slate-50 px-2.5 py-1.5 text-[13px] text-slate-700 outline-none placeholder:text-slate-400 focus:border-blue-300 focus:bg-white" />
      </div>
      <div id={listId} role="listbox" aria-multiselectable aria-label={label}
        className="min-h-0 max-h-[280px] overflow-y-auto overscroll-contain py-1">
        {visible.length === 0 ? (
          <div className="px-3 py-4 text-center text-[12px] text-slate-500">{options.length === 0 && emptyText ? emptyText : t("khongTimThay")}</div>
        ) : visible.map((option, i) => {
          const isSelected = selectedSet.has(option.value);
          const header = option.group !== undefined && option.group !== visible[i - 1]?.group;
          return (
            <div key={option.value} role="presentation">
              {header && <div role="presentation" className={`px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 ${i > 0 ? "mt-1 border-t border-slate-100" : ""}`}>{option.group}</div>}
              <div id={optionId(i)} role="option" aria-selected={isSelected} title={option.hint}
                onMouseDown={(e) => e.preventDefault()} onClick={() => { setActive(i); onToggle(option.value); }} onMouseEnter={() => setActive(i)}
                style={option.depth ? { paddingLeft: 12 + option.depth * 16 } : undefined}
                className={`flex cursor-pointer items-center gap-2.5 px-3 py-1.5 text-[13px] ${i === activeIndex ? "bg-slate-100" : ""} ${isSelected ? "font-medium text-blue-800" : "text-slate-700"}`}>
                <span aria-hidden className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors ${isSelected ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white"}`}>
                  {isSelected && <svg width="10" height="10" viewBox="0 0 16 16" fill="none"><path d="M3 8.5L6.5 12L13 4.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                </span>
                {option.leading && <span aria-hidden className="shrink-0">{option.leading}</span>}
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                {option.trailing && <span className="shrink-0" onMouseDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>{option.trailing}</span>}
              </div>
            </div>
          );
        })}
      </div>
      {onSelectAll ? (
        options.length > 0 && (
          <div className="flex shrink-0 items-center gap-1 border-t border-slate-100 px-2 py-1.5">
            {/* Bấm xong nút có thể bị vô hiệu: đưa focus về ô tìm kiếm TRƯỚC, để Esc / mũi tên vẫn tới được menu. */}
            <button type="button" data-menu-action disabled={selectedHere === options.length}
              onClick={() => { inputRef.current?.focus({ preventScroll: true }); onSelectAll(); }}
              className="rounded-md px-2 py-1 text-[12px] font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:cursor-default disabled:text-slate-400 disabled:hover:bg-transparent">
              {t("chonTatCa")}
            </button>
            {onClear && (
              <button type="button" data-menu-action disabled={selectedHere === 0}
                onClick={() => { inputRef.current?.focus({ preventScroll: true }); onClear(); }}
                className="rounded-md px-2 py-1 text-[12px] font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:cursor-default disabled:text-slate-400 disabled:hover:bg-transparent">
                {t("boChon", { value: selectedHere > 0 ? ` (${selectedHere})` : "" })}
              </button>
            )}
            <span className="ml-auto pr-1 text-[12px] tabular-nums text-slate-500">{selectedHere}/{options.length}</span>
          </div>
        )
      ) : onClear && selectedHere > 0 && (
        <div className="shrink-0 border-t border-slate-100 px-2 py-1.5">
          {/* Bỏ hết lựa chọn → nút biến mất: đưa focus về ô tìm kiếm TRƯỚC, để Esc / mũi tên vẫn tới được menu. */}
          <button type="button" data-menu-action onClick={() => { inputRef.current?.focus({ preventScroll: true }); onClear(); }}
            className="w-full rounded-md px-2 py-1 text-left text-[12px] font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-500">
            {t("boChon2", { selectedHere })}
          </button>
        </div>
      )}
      {footerAction && (
        <div className="shrink-0 border-t border-slate-100 px-2 py-1.5">
          <button type="button" data-menu-action onClick={footerAction.onClick}
            className="w-full rounded-md px-2 py-1 text-left text-[12px] font-semibold text-blue-700 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-500">
            {footerAction.label}
          </button>
        </div>
      )}
    </div>
  );
}
