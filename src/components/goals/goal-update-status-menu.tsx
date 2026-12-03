"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check, Ellipsis } from "lucide-react";
import type { GoalStatus } from "@prisma/client";
import { GOAL_STATUS_META } from "@/lib/goal-status";
import { cn } from "@/lib/utils";

// Nút "•••" cạnh lozenge của ô đăng update: chốt tay Done / Paused / Cancelled (giữ điểm).
// KHÔNG có "Pending": Pending chỉ là trạng thái trước update đầu tiên (như Atlassian Goals).
// Bàn phím: ↓/↑/Home/End, Enter/Space chọn, Esc/Tab đóng.

const MENU_ITEMS: { status: GoalStatus; label: string }[] = [
  { status: "DONE", label: "Hoàn thành (Done)" },
  { status: "PAUSED", label: "Tạm dừng (Paused)" },
  { status: "CANCELLED", label: "Huỷ (Cancelled)" },
];
const VIEWPORT_GUTTER = 8;
const ITEM_SELECTOR = '[role="menuitemradio"]';

export interface GoalUpdateStatusMenuProps {
  status: GoalStatus;
  onSelect: (status: GoalStatus) => void;
  disabled?: boolean;
}

/** Vị trí phím → chỉ số item kế tiếp (vòng tròn). -1 = phím không dùng. */
function indexForKey(key: string, current: number, count: number): number {
  if (key === "ArrowDown") return (current + 1) % count;
  if (key === "ArrowUp") return (current - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return -1;
}

export function GoalUpdateStatusMenu({ status, onSelect, disabled = false }: GoalUpdateStatusMenuProps) {
  const [open, setOpen] = useState(false);
  const [shiftX, setShiftX] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const menuItems = () => Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>(ITEM_SELECTOR) ?? []);

  function close(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  // Mở → kéo menu vào trong màn hình (điện thoại hẹp) + focus mục đang chọn.
  useLayoutEffect(() => {
    if (!open || !wrapRef.current || !menuRef.current) return;
    const left = wrapRef.current.getBoundingClientRect().left;
    const maxLeft = window.innerWidth - VIEWPORT_GUTTER - menuRef.current.offsetWidth;
    setShiftX(Math.max(VIEWPORT_GUTTER - left, Math.min(0, maxLeft - left)));
    const items = menuItems();
    items[Math.max(0, MENU_ITEMS.findIndex((it) => it.status === status))]?.focus();
    // Chỉ chạy lúc mở — đổi status trong khi mở không cần đặt lại focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function handleMenuKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") {
      e.preventDefault(); // GoalModal bỏ qua Esc đã preventDefault → không đóng cả popup KR
      close(true);
      return;
    }
    if (e.key === "Tab") {
      setOpen(false);
      return;
    }
    const items = menuItems();
    const next = indexForKey(e.key, items.indexOf(document.activeElement as HTMLButtonElement), items.length);
    if (next < 0) return;
    e.preventDefault();
    items[next]?.focus();
  }

  function pick(next: GoalStatus) {
    onSelect(next);
    close(true);
  }

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label="Trạng thái khác"
        title="Trạng thái khác"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={cn(
          "flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition-colors",
          "hover:bg-slate-50 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
          "disabled:cursor-not-allowed disabled:opacity-50",
          open && "bg-slate-100 text-slate-800",
        )}
      >
        <Ellipsis size={16} aria-hidden />
      </button>
      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label="Đặt trạng thái"
          onKeyDown={handleMenuKeyDown}
          style={{ transform: `translateX(${shiftX}px)` }}
          className="absolute left-0 top-full z-30 mt-1 w-56 rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
        >
          {MENU_ITEMS.map((item) => (
            <MenuItem key={item.status} item={item} checked={item.status === status} onPick={pick} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function MenuItem({
  item,
  checked,
  onPick,
}: {
  item: (typeof MENU_ITEMS)[number];
  checked: boolean;
  onPick: (status: GoalStatus) => void;
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={checked}
      tabIndex={-1}
      onClick={() => onPick(item.status)}
      className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] text-slate-700 transition-colors hover:bg-slate-50 focus:bg-slate-100 focus:outline-none"
    >
      <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", GOAL_STATUS_META[item.status].dot)} />
      <span className="min-w-0 flex-1">{item.label}</span>
      {checked ? <Check size={14} className="shrink-0 text-blue-600" aria-hidden /> : null}
    </button>
  );
}
