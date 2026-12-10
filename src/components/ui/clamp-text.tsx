"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Đoạn chữ dài (brief, chiến lược): hiện `lines` dòng đầu + "Xem thêm" — mục dài không đẩy cả trang xuống, các mục ngắn / dài
// trông đều nhau (owner 2026-11-04: "UI/UX quá tệ nếu phần nội dung không đều nhau"). Chữ ngắn hơn `lines` dòng → không có nút.

interface ClampTextProps {
  text: string;
  lines?: number;
  className?: string;
}

export function ClampText({ text, lines = 5, className }: ClampTextProps) {
  const t = useTranslations("components.ui.clampText");
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    const measure = () => setOverflowing(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, expanded, lines]);

  return (
    <>
      <p
        ref={ref}
        className={cn("whitespace-pre-line break-words", className)}
        style={expanded ? undefined : { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: lines, overflow: "hidden" }}
      >
        {text}
      </p>
      {(overflowing || expanded) && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="mt-1 rounded text-[13px] font-medium text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
        >
          {expanded ? t("thuGon") : t("xemThem")}
        </button>
      )}
    </>
  );
}
