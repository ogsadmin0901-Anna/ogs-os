"use client";

import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

// Ô nhập nhiều dòng tự cao theo nội dung (owner 2026-11-04: ô brief / chiến lược "quá nhỏ và ngắn"): tối thiểu `minRows` dòng,
// gõ thêm thì cao lên, không phải cuộn bên trong ô. Dialog chứa nó tự cuộn khi dài. Đổi bề ngang (hiện thanh cuộn dialog, xoay
// màn hình) → chữ xuống dòng khác → đo lại, không cắt mất dòng cuối.

interface AutoGrowTextareaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "rows"> {
  value: string;
  /** Số dòng tối thiểu khi ô trống / ít chữ. */
  minRows?: number;
}

function fitHeight(el: HTMLTextAreaElement) {
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight + 2}px`;
}

export function AutoGrowTextarea({ value, minRows = 4, className, ...rest }: AutoGrowTextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    if (ref.current) fitHeight(ref.current);
  }, [value]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fitHeight(el);
    });
    observer.observe(el);
    // Font web tải xong sau lần đo đầu → chữ đổi cỡ dòng mà bề ngang không đổi → đo lại (không thì chữ dài bị cắt lúc mới mở trang).
    let alive = true;
    void document.fonts?.ready.then(() => {
      if (alive) fitHeight(el);
    });
    return () => {
      alive = false;
      observer.disconnect();
    };
  }, []);

  return <textarea ref={ref} rows={minRows} value={value} className={cn("resize-none overflow-hidden", className)} {...rest} />;
}
