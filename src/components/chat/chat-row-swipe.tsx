"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { SWIPE_ACTION_WIDTH, dragOffset, settlesOpen, startsAtEdge, swipeIntent } from "@/components/my-tasks/my-task-swipe-model";
import type { SwipeOpenState } from "@/components/my-tasks/my-task-swipe";

// OGS-393 — vuốt trái 1 dòng hội thoại ở cột trái 09 Chat (điện thoại / màn cảm ứng): lộ nút đỏ "Xoá" (ẩn hội thoại với mình — màn cha
// mở hộp xác nhận). Cùng cách vuốt với thẻ việc (OGS-270, my-task-swipe.tsx) và cùng luật THUẦN my-task-swipe-model.ts: chỉ ngón tay /
// bút (chuột dùng menu chuột phải / nút ⋯), `touch-action: pan-y` để cuộn dọc danh sách vẫn là cuộn (kéo dọc trước → bỏ cử chỉ),
// bỏ chạm sát mép màn (vuốt lùi trang của Safari). Mỗi lần chỉ mở 1 dòng (`openKey` ở màn cha); chạm ra ngoài / chạm vào dòng / vuốt
// phải → đóng. Dòng đang mở mà mở hộp xác nhận thì vẫn mở tới khi hộp đóng.

type Gesture = { pointerId: number; x: number; y: number; base: number; intent: "horizontal" | "vertical" | null };

const WIDTH = SWIPE_ACTION_WIDTH;

export function ChatSwipeRow({
  rowKey,
  open: openState,
  onDelete,
  deleteLabel,
  className,
  children,
}: {
  rowKey: string;
  open: SwipeOpenState;
  /** Bấm nút Xoá → màn cha mở hộp xác nhận. */
  onDelete: () => void;
  deleteLabel: string;
  /** Lớp của phần trượt (nền phải đặc để che nút phía sau). */
  className?: string;
  children: ReactNode;
}) {
  const { openKey, setOpenKey } = openState;
  const open = openKey === rowKey;
  const [drag, setDragState] = useState<number | null>(null);
  /** Bản mới nhất của `drag` (pointerup có thể tới trước lần vẽ lại). */
  const dragRef = useRef<number | null>(null);
  const setDrag = (value: number | null) => {
    dragRef.current = value;
    setDragState(value);
  };
  const gesture = useRef<Gesture | null>(null);
  /** Vừa kéo / vừa đóng bằng chạm → bỏ cú click đi kèm (không mở hội thoại nhầm). */
  const swallowClick = useRef(false);
  const rowRef = useRef<HTMLDivElement>(null);

  // Đang mở: chạm ra ngoài dòng → đóng (hộp xác nhận là portal ngoài dòng — màn cha tự đóng khi hộp xong).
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

  const offset = drag ?? (open ? -WIDTH : 0);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    swallowClick.current = false;
    if (e.pointerType === "mouse" || !e.isPrimary) return;
    if (startsAtEdge(e.clientX, window.innerWidth)) return;
    gesture.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, base: open ? -WIDTH : 0, intent: null };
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
      // Bắt đầu vuốt ngang: giữ ngón tay cho dòng này, đóng dòng khác đang mở.
      e.currentTarget.setPointerCapture?.(e.pointerId);
      if (!open) setOpenKey(null);
    }
    setDrag(dragOffset(g.base, dx, WIDTH));
  };

  const finish = (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gesture.current = null;
    if (g.intent !== "horizontal") {
      // Chạm (không kéo) vào dòng đang mở → đóng, không mở hội thoại.
      if (open && !cancelled) {
        swallowClick.current = true;
        setOpenKey(null);
      }
      return;
    }
    swallowClick.current = true;
    const final = dragRef.current ?? g.base;
    setDrag(null);
    setOpenKey(!cancelled && settlesOpen(final, WIDTH) ? rowKey : null);
  };

  const shown = offset !== 0 || drag !== null;

  return (
    <div ref={rowRef} className="relative overflow-hidden rounded-lg" data-chat-swipe-open={open || undefined}>
      <div
        className={cn("absolute inset-y-0 right-0 flex transition-opacity duration-200", shown ? "opacity-100" : "opacity-0")}
        style={{ width: WIDTH }}
        aria-hidden={!open || undefined}
        data-chat-swipe-actions
      >
        <button
          type="button"
          tabIndex={open ? 0 : -1}
          onClick={onDelete}
          className="flex h-full flex-1 flex-col items-center justify-center gap-1 bg-red-600 text-[12px] font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/70 active:bg-red-700"
          data-chat-swipe-delete
        >
          <Trash2 size={18} aria-hidden />
          {deleteLabel}
        </button>
      </div>
      <div
        className={cn("relative bg-white", className, drag === null && "transition-transform duration-200 ease-out")}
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
    </div>
  );
}
