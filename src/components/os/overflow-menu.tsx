"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { MoreHorizontal } from "lucide-react";
import { useDropdownPosition } from "@/hooks/use-dropdown-position";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Menu "⋯" dùng chung (OGS-100): thao tác phụ của trang / của 1 dòng gom vào đây để mỗi trang chỉ còn 1 nút chính. Menu portal ra
// document.body (nổi trên mọi lớp, kể cả hộp thoại), luôn nằm trong màn hình (useDropdownPosition), Esc / bấm ra ngoài để đóng,
// ↑ ↓ chuyển mục. Vùng bấm nút và từng mục ≥ 44px trên điện thoại.

export interface OverflowMenuItem {
  key: string;
  label: string;
  icon?: ReactNode;
  /** Có href → mục là link (mở tab mới khi external). */
  href?: string;
  external?: boolean;
  onSelect?: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Ẩn mục (vd không có quyền) — tiện khi dựng mảng. */
  hidden?: boolean;
}

const ITEM =
  "flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left text-[14px] outline-none transition-colors md:min-h-9 md:text-[13px] disabled:cursor-not-allowed disabled:opacity-50";

export function OverflowMenu({
  items,
  label,
  trigger,
  triggerVariant = "secondary",
  triggerClassName,
  align = "end",
}: {
  items: readonly OverflowMenuItem[];
  /** Tên đọc cho trình đọc màn hình của nút (mặc định "Thao tác khác"). */
  label?: string;
  /** Nội dung nút; mặc định là dấu "⋯". */
  trigger?: ReactNode;
  /** Kiểu nút khi có `trigger`: nút chính (vd "+" của trang trên điện thoại) hay nút phụ. */
  triggerVariant?: "primary" | "secondary";
  triggerClassName?: string;
  /** Menu canh theo mép phải (end) hay trái (start) của nút. */
  align?: "start" | "end";
}) {
  const t = useTranslations("components.os.overflowMenu");
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const { style } = useDropdownPosition(open, triggerRef, menuRef, { flipX: align === "end" });
  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>("[data-menu-item]")?.focus();
    const onDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      close(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close(true);
        return;
      }
      if (e.key === "Tab") return close(false);
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const list = Array.from(menuRef.current?.querySelectorAll<HTMLElement>("[data-menu-item]") ?? []);
      if (list.length === 0) return;
      e.preventDefault();
      const at = list.indexOf(document.activeElement as HTMLElement);
      list[e.key === "ArrowDown" ? (at + 1) % list.length : (at - 1 + list.length) % list.length].focus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open, close]);

  const shown = items.filter((i) => !i.hidden);
  if (shown.length === 0) return null;
  const name = label ?? t("thaoTacKhac");

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label || !trigger ? name : undefined}
        title={label || !trigger ? name : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        data-overflow-menu
        onClick={() => setOpen((v) => !v)}
        className={cn(
          trigger
            ? cn("os-btn", triggerVariant === "primary" ? "os-btn-primary" : "os-btn-secondary")
            : "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--os-radius)] border border-[var(--os-line)] bg-white text-slate-600 transition-colors hover:bg-[var(--os-input)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--os-accent)] md:h-8 md:w-8",
          triggerClassName,
        )}
      >
        {trigger ?? <MoreHorizontal size={16} aria-hidden />}
      </button>
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={name}
            style={style}
            className="flex min-w-[200px] max-w-[calc(100vw-16px)] flex-col overflow-y-auto rounded-[var(--os-radius-lg)] border border-[var(--os-line)] bg-white py-1 shadow-[var(--os-shadow-pop)]"
          >
            {shown.map((item) => {
              const cls = cn(
                ITEM,
                item.danger
                  ? "font-medium text-[var(--os-danger)] hover:bg-[var(--os-danger-soft)] focus-visible:bg-[var(--os-danger-soft)]"
                  : "text-[var(--os-ink)] hover:bg-[var(--os-input)] focus-visible:bg-[var(--os-input)]",
              );
              const inner = (
                <>
                  {item.icon && (
                    <span aria-hidden className={cn("flex shrink-0", item.danger ? "text-[var(--os-danger)]" : "text-slate-500")}>
                      {item.icon}
                    </span>
                  )}
                  <span className="min-w-0 truncate">{item.label}</span>
                </>
              );
              if (item.href && !item.disabled) {
                return item.external ? (
                  <a
                    key={item.key}
                    role="menuitem"
                    data-menu-item=""
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => close(false)}
                    className={cls}
                  >
                    {inner}
                  </a>
                ) : (
                  <Link key={item.key} role="menuitem" data-menu-item="" href={item.href} onClick={() => close(false)} className={cls}>
                    {inner}
                  </Link>
                );
              }
              return (
                <button
                  key={item.key}
                  type="button"
                  role="menuitem"
                  data-menu-item={item.disabled ? undefined : ""}
                  disabled={item.disabled}
                  onClick={() => {
                    close(true);
                    item.onSelect?.();
                  }}
                  className={cls}
                >
                  {inner}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}
