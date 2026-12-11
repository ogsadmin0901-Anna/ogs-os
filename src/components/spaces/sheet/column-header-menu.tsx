"use client";

import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useDropdownPosition } from "@/hooks/use-dropdown-position";
import { useTranslations } from "next-intl";

export interface ColumnHeaderMenuProps {
  /** Nút "⋮" đã mở menu — để định vị + bỏ qua khi bấm ra ngoài. */
  anchorRef: RefObject<HTMLElement | null>;
  columnLabel: string;
  isFrozenHere: boolean;
  /** Cột cố định (Type / Key / Summary): không ẩn / xoá được. */
  isLocked: boolean;
  onFreeze: () => void;
  onHide: () => void;
  onAddColumn: () => void;
  onRemove: () => void;
  /** returnFocus = trả focus về nút "⋮" (Esc / Tab), false khi bấm ra ngoài. */
  onClose: (returnFocus: boolean) => void;
}

const MENU_WIDTH = "min(220px, calc(100vw - 16px))";
const ITEM_SELECTOR = '[role="menuitem"]';

/**
 * Menu "⋮" của một cột trong sheet: portal ra body + `position: fixed` bám nút (useDropdownPosition) nên không bị
 * bảng (overflow-x) cắt; lật lên / canh phải khi thiếu chỗ. Bàn phím ↑/↓/Home/End, Esc / Tab đóng; bấm ra ngoài đóng.
 */
export function ColumnHeaderMenu(props: ColumnHeaderMenuProps) {
  if (typeof document === "undefined") return null;
  return createPortal(<MenuBody {...props} />, document.body);
}

function MenuBody({ anchorRef, columnLabel, isFrozenHere, isLocked, onFreeze, onHide, onAddColumn, onRemove, onClose }: ColumnHeaderMenuProps) {
  const t = useTranslations("components.spaces.sheet.columnHeaderMenu");
  const menuRef = useRef<HTMLDivElement>(null);
  const { style } = useDropdownPosition(true, anchorRef, menuRef, { flipX: true });
  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    menuRef.current?.querySelector<HTMLElement>(ITEM_SELECTOR)?.focus({ preventScroll: true });
    function onPointerDown(e: MouseEvent) {
      const target = e.target as Node;
      // Bấm trong menu (portal) hoặc vào chính nút mở → không tính là "ra ngoài".
      if (menuRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      onCloseRef.current(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [anchorRef]);

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>(ITEM_SELECTOR) ?? []);
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    const focusAt = (i: number) => items[(i + items.length) % items.length].focus();
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); focusAt(current + 1); break;
      case "ArrowUp": e.preventDefault(); focusAt(current - 1); break;
      case "Home": e.preventDefault(); focusAt(0); break;
      case "End": e.preventDefault(); focusAt(items.length - 1); break;
      // stopPropagation: Esc chỉ đóng menu, không đóng luôn side panel / modal phía dưới.
      case "Escape": e.preventDefault(); e.stopPropagation(); onClose(true); break;
      case "Tab": onClose(true); break;
      default: break;
    }
  }

  return (
    <div ref={menuRef} role="menu" aria-label={t("columnOptions", { columnLabel })} onKeyDown={handleKeyDown}
      style={{ ...style, width: MENU_WIDTH }}
      className="flex flex-col overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-[0_12px_40px_-8px_rgba(15,23,42,0.22)]">
      <MenuItem onSelect={onFreeze} icon={<path d="M12 2v8M5 5l2.5 2.5M19 5l-2.5 2.5M4 12h16M7 12v5a3 3 0 003 3h4a3 3 0 003-3v-5" />}>
        {isFrozenHere ? t("unfreezeColumns") : t("freezeColumnsUpToHere")}
      </MenuItem>
      {!isLocked && (
        <MenuItem onSelect={onHide} icon={<><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19" /><line x1="1" y1="1" x2="23" y2="23" /></>}>
          {t("hideColumn")}
        </MenuItem>
      )}
      <div role="separator" className="my-1 border-t border-slate-100" />
      <MenuItem onSelect={onAddColumn} icon={<path d="M15 3H9v18h6M3 12h18" />}>{t("addColumnToTheLeft")}</MenuItem>
      <MenuItem onSelect={onAddColumn} icon={<path d="M9 3h6v18H9M3 12h18" />}>{t("addColumnToTheRight")}</MenuItem>
      {!isLocked && (
        <>
          <div role="separator" className="my-1 border-t border-slate-100" />
          <MenuItem danger onSelect={onRemove} icon={<path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2" />}>
            {t("removeColumn")}
          </MenuItem>
        </>
      )}
    </div>
  );
}

function MenuItem({ icon, danger = false, onSelect, children }: { icon: ReactNode; danger?: boolean; onSelect: () => void; children: ReactNode }) {
  return (
    <button type="button" role="menuitem" tabIndex={-1} onClick={onSelect}
      className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] outline-none ${
        danger ? "text-red-600 hover:bg-red-50 focus:bg-red-50" : "text-slate-700 hover:bg-slate-50 focus:bg-slate-100"
      }`}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
        {icon}
      </svg>
      {children}
    </button>
  );
}
