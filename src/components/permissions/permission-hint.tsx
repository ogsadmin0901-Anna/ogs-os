"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";

const TOOLTIP_WIDTH = 300;
const VIEWPORT_GUTTER = 8;

/**
 * Icon "i" cạnh tên quyền + tooltip mô tả. Tooltip portal ra body (vị trí fixed) để không bị khung cuộn của ma trận cắt;
 * hiện khi hover hoặc focus bàn phím. Trình đọc màn hình nhận mô tả qua aria-describedby (span ẩn luôn có trong DOM).
 * `text` nhiều dòng (\n) — vd cặp quyền "Của mình: … / Tất cả: …".
 */
export function PermissionHint({ text, label: labelProp }: { text: string; /** Tên truy cập của nút "i". */ label?: string }) {
  const t = useTranslations("components.permissions.permissionHint");
  const label = labelProp ?? t("moTaQuyen");
  const id = useId();
  const ref = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  // Tooltip đứng yên (fixed) → cuộn trang / khung ma trận thì ẩn đi thay vì lệch khỏi icon.
  useEffect(() => {
    if (!pos) return;
    const hide = () => setPos(null);
    window.addEventListener("scroll", hide, true);
    return () => window.removeEventListener("scroll", hide, true);
  }, [pos]);

  function show() {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    const maxLeft = window.innerWidth - TOOLTIP_WIDTH - VIEWPORT_GUTTER;
    setPos({ top: rect.bottom + 6, left: Math.max(VIEWPORT_GUTTER, Math.min(rect.left - 8, maxLeft)) });
  }

  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        aria-describedby={id}
        onMouseEnter={show}
        onMouseLeave={() => setPos(null)}
        onFocus={show}
        onBlur={() => setPos(null)}
        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:text-slate-600 focus-visible:text-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30"
      >
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
          <circle cx="8" cy="8" r="6.25" />
          <path d="M8 7.25v3.5M8 5.1v.01" strokeLinecap="round" />
        </svg>
      </button>
      <span id={id} className="sr-only">{text}</span>
      {pos &&
        createPortal(
          <div
            aria-hidden
            className="pointer-events-none fixed z-[9999] whitespace-pre-line rounded-md bg-slate-800 px-2.5 py-1.5 text-[12px] leading-snug text-white shadow-lg"
            style={{ top: pos.top, left: pos.left, maxWidth: TOOLTIP_WIDTH }}
          >
            {text}
          </div>,
          document.body,
        )}
    </>
  );
}
