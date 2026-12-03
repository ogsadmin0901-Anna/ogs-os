"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Portal } from "./portal";

interface Props {
  anchorRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  width?: number;
  maxHeight?: number;
  align?: "left" | "right";
  children: React.ReactNode;
}

/** Popup `fixed` neo theo phần tử (thoát overflow của bảng). Đóng khi bấm ra ngoài, Esc, cuộn trang. */
export function Popover({ anchorRef, onClose, width = 260, maxHeight = 420, align = "left", children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    const r = anchorRef.current?.getBoundingClientRect();
    if (!r) return;
    const rawLeft = align === "right" ? r.right - width : r.left;
    const left = Math.max(8, Math.min(rawLeft, window.innerWidth - width - 8));
    const below = r.bottom + 4;
    const top = below + maxHeight > window.innerHeight ? Math.max(8, Math.min(below, window.innerHeight - maxHeight - 8)) : below;
    setPos({ top, left });
  }, [anchorRef, width, maxHeight, align]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !anchorRef.current?.contains(t)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onScroll = (e: Event) => !ref.current?.contains(e.target as Node) && onClose();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onClose);
    };
  }, [anchorRef, onClose]);

  return (
    <Portal>
    <div
      ref={ref}
      style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width, maxHeight }}
      className="fixed z-[60] flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
    >
      {children}
    </div>
    </Portal>
  );
}
