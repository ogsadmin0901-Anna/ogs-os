"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { SWIPE_ACTION_WIDTH, dragOffset, settlesOpen, startsAtEdge, swipeIntent } from "./my-task-swipe-model";

// OGS-270 — trượt trái trên thẻ việc (điện thoại, trang /calendar?view=tasks): lộ nút Lưu trữ (trung tính; ở ô "Đã lưu trữ" là Bỏ lưu trữ)
// + Xoá (đỏ, chỉ khi `entry.canDelete`). Tự làm bằng pointer event (không thư viện): `touch-action: pan-y` để trình duyệt vẫn cuộn dọc —
// cuộn dọc bắt đầu thì trình duyệt huỷ cử chỉ (pointercancel). Chỉ ngón tay / bút (chuột dùng menu ⋯). Luật quãng / mép màn:
// my-task-swipe-model.ts. Mỗi lần chỉ mở 1 thẻ (`openKey` ở màn cha); chạm ra ngoài / chạm vào thẻ / trượt phải → đóng.

/** Điều khiển trượt dùng chung cho mọi thẻ của danh sách (màn cha giữ thẻ đang mở + xử lý Lưu trữ / Xoá). */
export interface SwipeControls {
  /** entryKey của thẻ đang mở (null = không thẻ nào). */
  openKey: string | null;
  setOpenKey: (key: string | null) => void;
  /** Lưu trữ (archived = true) / Bỏ lưu trữ (false). */
  onArchive: (entry: MyWorkEntry, archived: boolean) => void;
  /** Bấm Xoá → màn cha mở hộp xác nhận (thẻ vẫn mở tới khi hộp đóng). */
  onDelete: (entry: MyWorkEntry) => void;
}

type Gesture = { pointerId: number; x: number; y: number; base: number; intent: "horizontal" | "vertical" | null };

export function SwipeRow({
  entry,
  rowKey,
  controls,
  className,
  rowClassName = "rounded-xl",
  children,
}: {
  entry: MyWorkEntry;
  rowKey: string;
  controls: SwipeControls;
  /** Lớp của thẻ (nền, viền, bóng, padding) — đặt lên phần trượt. */
  className: string;
  /** Lớp của khung ngoài (<li>) — mặc định bo góc như thẻ; dòng phẳng (OGS-278) truyền "" . */
  rowClassName?: string;
  children: ReactNode;
}) {
  const t = useTranslations("components.myTasks.myTaskSwipe");
  const { openKey, setOpenKey, onArchive, onDelete } = controls;
  const open = openKey === rowKey;
  const archived = entry.archived === true;
  const canDelete = entry.canDelete === true;
  const width = SWIPE_ACTION_WIDTH * (canDelete ? 2 : 1);
  const [drag, setDragState] = useState<number | null>(null);
  /** Bản mới nhất của `drag` (pointerup có thể tới trước lần vẽ lại). */
  const dragRef = useRef<number | null>(null);
  const setDrag = (value: number | null) => {
    dragRef.current = value;
    setDragState(value);
  };
  const gesture = useRef<Gesture | null>(null);
  /** Vừa kéo / vừa đóng bằng chạm → bỏ cú click đi kèm (không mở việc, không tick nhầm). */
  const swallowClick = useRef(false);
  const rowRef = useRef<HTMLLIElement>(null);

  // Đang mở: chạm ra ngoài thẻ → đóng (hộp xác nhận xoá là portal ngoài thẻ — màn cha tự đóng khi hộp xong).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && rowRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest("[role='alertdialog'],[role='dialog']")) return;
      setOpenKey(null);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open, setOpenKey]);

  const offset = drag ?? (open ? -width : 0);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    swallowClick.current = false;
    if (e.pointerType === "mouse" || !e.isPrimary) return;
    if (startsAtEdge(e.clientX, window.innerWidth)) return;
    gesture.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, base: open ? -width : 0, intent: null };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (g.intent === null) {
      g.intent = swipeIntent(dx, dy);
      if (g.intent === "vertical") {
        gesture.current = null;
        return;
      }
      if (g.intent === null) return;
      // Bắt đầu trượt ngang: giữ ngón tay cho thẻ này, đóng thẻ khác đang mở.
      e.currentTarget.setPointerCapture?.(e.pointerId);
      if (!open) setOpenKey(null);
    }
    setDrag(dragOffset(g.base, dx, width));
  };

  const finish = (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gesture.current = null;
    if (g.intent !== "horizontal") {
      // Chạm (không kéo) vào thẻ đang mở → đóng, bỏ click.
      if (open && !cancelled) {
        swallowClick.current = true;
        setOpenKey(null);
      }
      return;
    }
    swallowClick.current = true;
    const final = dragRef.current ?? g.base;
    setDrag(null);
    setOpenKey(!cancelled && settlesOpen(final, width) ? rowKey : null);
  };

  const shown = offset !== 0 || drag !== null;
  const actionClass =
    "flex h-full flex-col items-center justify-center gap-1 text-[12px] font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/70";

  return (
    <li ref={rowRef} className={cn("relative overflow-hidden", rowClassName)} data-mobile-task-card data-swipe-open={open || undefined}>
      <div
        className={cn("absolute inset-y-0 right-0 flex transition-opacity duration-200", shown ? "opacity-100" : "opacity-0")}
        style={{ width }}
        aria-hidden={!open || undefined}
        data-swipe-actions
      >
        <button
          type="button"
          tabIndex={open ? 0 : -1}
          onClick={() => {
            setOpenKey(null);
            onArchive(entry, !archived);
          }}
          className={cn(actionClass, "flex-1 bg-slate-500 active:bg-slate-600")}
          data-swipe-archive={archived ? "unarchive" : "archive"}
        >
          {archived ? <ArchiveRestore size={18} aria-hidden /> : <Archive size={18} aria-hidden />}
          {archived ? t("boLuuTru") : t("luuTru")}
        </button>
        {canDelete && (
          <button
            type="button"
            tabIndex={open ? 0 : -1}
            onClick={() => onDelete(entry)}
            className={cn(actionClass, "flex-1 bg-red-600 active:bg-red-700")}
            data-swipe-delete
          >
            <Trash2 size={18} aria-hidden />
            {t("xoa")}
          </button>
        )}
      </div>
      <div
        className={cn("relative", className, drag === null && "transition-transform duration-200 ease-out")}
        style={{ transform: offset ? `translate3d(${offset}px,0,0)` : undefined, touchAction: "pan-y pinch-zoom" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => finish(e, false)}
        onPointerCancel={(e) => finish(e, true)}
        onClickCapture={(e) => {
          if (!swallowClick.current) return;
          swallowClick.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {children}
      </div>
    </li>
  );
}
