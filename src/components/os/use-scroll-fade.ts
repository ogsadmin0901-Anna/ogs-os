"use client";

import { useEffect, useState, type RefObject } from "react";
import { scrollFadeClass, type ScrollFade } from "@/lib/app-shell/scroll-fade-model";

/**
 * Dấu "còn nội dung" của thanh cuộn ngang (OGS-100): mép còn tab bị che thì mờ dần (class os-fade-*). Không tràn (ít tab) → không có
 * dấu. Đo lại khi cuộn / đổi cỡ. Trả class để gắn vào chính phần tử cuộn.
 */
export function useScrollFade(ref: RefObject<HTMLElement | null>): string {
  const [fade, setFade] = useState<ScrollFade>("none");
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setFade(scrollFadeClass(el.scrollLeft, el.scrollWidth, el.clientWidth)));
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", measure);
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [ref]);
  return fade === "none" ? "" : `os-fade-${fade}`;
}
