"use client";

// Chú thích khi rê chuột / focus bàn phím (OGS-74 / UX-05) cho icon, mã cũ, chip trạng thái. Vẽ ra document.body (position fixed) nên
// không bị khung cuộn / overflow cắt mất. Máy cảm ứng không có rê chuột → không hiện (chữ đầy đủ phải có sẵn qua aria-label / nội dung).

import { cloneElement, isValidElement, useCallback, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { createPortal } from "react-dom";

type Side = "top" | "bottom" | "right";

interface Props {
  label: ReactNode;
  children: ReactElement<Record<string, unknown>>;
  side?: Side;
  /** Chỉ hiện khi khớp media query (vd "(max-width: 1023px)" — cột icon của tablet). */
  media?: string;
  disabled?: boolean;
}

export function OsTooltip({ label, children, side = "top", media, disabled }: Props) {
  const id = useId();
  const ref = useRef<HTMLElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  const show = useCallback(() => {
    const el = ref.current;
    if (!el || disabled || !label) return;
    if (media && !window.matchMedia(media).matches) return;
    const r = el.getBoundingClientRect();
    if (side === "right") setPos({ left: r.right + 8, top: r.top + r.height / 2 });
    else if (side === "bottom") setPos({ left: r.left + r.width / 2, top: r.bottom + 6 });
    else setPos({ left: r.left + r.width / 2, top: r.top - 6 });
  }, [disabled, label, media, side]);
  const hide = useCallback(() => setPos(null), []);

  if (!isValidElement(children)) return children;
  const child = cloneElement(children, {
    ref: (node: HTMLElement | null) => {
      ref.current = node;
    },
    onMouseEnter: (e: React.MouseEvent) => {
      (children.props.onMouseEnter as ((e: React.MouseEvent) => void) | undefined)?.(e);
      show();
    },
    onMouseLeave: (e: React.MouseEvent) => {
      (children.props.onMouseLeave as ((e: React.MouseEvent) => void) | undefined)?.(e);
      hide();
    },
    onFocus: (e: React.FocusEvent) => {
      (children.props.onFocus as ((e: React.FocusEvent) => void) | undefined)?.(e);
      if ((e.target as HTMLElement).matches?.(":focus-visible")) show();
    },
    onBlur: (e: React.FocusEvent) => {
      (children.props.onBlur as ((e: React.FocusEvent) => void) | undefined)?.(e);
      hide();
    },
    "aria-describedby": pos ? id : (children.props["aria-describedby"] as string | undefined),
  });

  const transform = side === "right" ? "translateY(-50%)" : side === "bottom" ? "translateX(-50%)" : "translate(-50%, -100%)";
  return (
    <>
      {child}
      {pos &&
        typeof document !== "undefined" &&
        createPortal(
          <span
            id={id}
            role="tooltip"
            style={{ left: pos.left, top: pos.top, transform }}
            className="pointer-events-none fixed z-[100] max-w-xs rounded-md bg-slate-900 px-2 py-1 text-[12px] font-medium leading-snug text-white shadow-lg"
          >
            {label}
          </span>,
          document.body,
        )}
    </>
  );
}
