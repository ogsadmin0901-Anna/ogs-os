"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, ExternalLink, MoreHorizontal, Unlink } from "lucide-react";
import { useDropdownPosition } from "@/hooks/use-dropdown-position";
import { cn } from "@/lib/utils";
import { FOCUS } from "../project-ui";
import { useTranslations } from "next-intl";

// Menu "⋯" của 1 epic trong dự án: xem chi tiết epic (side panel), lên / xuống, bỏ khỏi dự án. Không sửa được dự án → chỉ
// "Xem chi tiết".

const ITEM_CLASS =
  "flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] outline-none transition-colors disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent";

export function MenuItem({
  icon,
  onSelect,
  disabled = false,
  danger = false,
  children,
}: {
  icon: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      data-menu-item={disabled ? undefined : ""}
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        ITEM_CLASS,
        danger ? "font-medium text-rose-700 hover:bg-rose-50 focus-visible:bg-rose-50" : "text-slate-700 hover:bg-slate-50 focus-visible:bg-slate-50",
      )}
    >
      <span aria-hidden className={cn("flex shrink-0", danger ? "text-rose-600" : "text-slate-500")}>
        {icon}
      </span>
      {children}
    </button>
  );
}

export const Separator = () => <div role="separator" className="my-1 h-px bg-slate-100" />;

/** Đóng menu khi bấm ra ngoài / Esc, ↑/↓ chuyển mục — dùng lại cho menu "⋯" của file dự án (EXC-2061). */
export function useMenuDismiss(
  open: boolean,
  menuRef: RefObject<HTMLDivElement | null>,
  triggerRef: RefObject<HTMLButtonElement | null>,
  close: (restoreFocus: boolean) => void,
) {
  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>("[data-menu-item]")?.focus();
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      close(false);
    };
    // Capture trên window: Esc chỉ đóng menu; ↑/↓ chuyển mục; Tab rời menu.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close(true);
        return;
      }
      if (e.key === "Tab") return close(false);
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>("[data-menu-item]") ?? []);
      if (items.length === 0) return;
      e.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next = e.key === "ArrowDown" ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
      items[next].focus();
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, menuRef, triggerRef, close]);
}

interface GroupMenuProps {
  label: string;
  canEdit: boolean;
  isFirst: boolean;
  isLast: boolean;
  busy: boolean;
  onOpenDetail: (() => void) | null;
  onMove: (direction: "up" | "down") => void;
  onUnlink: () => void;
}

export function GroupMenu({ label, canEdit, isFirst, isLast, busy, onOpenDetail, onMove, onUnlink }: GroupMenuProps) {
  const t = useTranslations("components.projects.plan.groupMenu");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const { style } = useDropdownPosition(open, triggerRef, menuRef, { flipX: true });
  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);
  useMenuDismiss(open, menuRef, triggerRef, close);

  if (!canEdit && !onOpenDetail) return null;
  const menuLabel = t("thaoTacEpic", { label });
  const pick = (action: () => void) => {
    close(true);
    action();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-group-menu
        aria-label={menuLabel}
        title={t("thaoTac")}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={busy}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-50 aria-expanded:bg-slate-200/70 aria-expanded:text-slate-800",
          FOCUS,
        )}
      >
        <MoreHorizontal size={16} aria-hidden />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={menuLabel}
            style={style}
            className="w-[220px] overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-[0_8px_24px_-6px_rgba(15,23,42,0.18),0_2px_6px_-2px_rgba(15,23,42,0.08)]"
          >
            {onOpenDetail && (
              <MenuItem icon={<ExternalLink size={14} />} onSelect={() => pick(onOpenDetail)}>
                {t("xemChiTietEpic")}
              </MenuItem>
            )}
            {canEdit && (
              <>
                {onOpenDetail && <Separator />}
                <MenuItem icon={<ArrowUp size={14} />} disabled={isFirst} onSelect={() => pick(() => onMove("up"))}>
                  {t("chuyenLenTren")}
                </MenuItem>
                <MenuItem icon={<ArrowDown size={14} />} disabled={isLast} onSelect={() => pick(() => onMove("down"))}>
                  {t("chuyenXuongDuoi")}
                </MenuItem>
                <Separator />
                <MenuItem danger icon={<Unlink size={14} />} onSelect={() => pick(onUnlink)}>
                  {t("boKhoiDuAn")}
                </MenuItem>
              </>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
