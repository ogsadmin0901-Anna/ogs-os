"use client";

import { useCallback, useEffect, useRef, type HTMLAttributes, type ReactNode, type Ref } from "react";
import { useScrollFade } from "@/components/os/use-scroll-fade";
import { cn } from "@/lib/utils";

/** Phần tử đang chọn trong thanh: link (aria-current="page"), tab (aria-selected) hoặc chip bật (aria-pressed). */
const ACTIVE_SELECTOR = '[aria-current="page"], [role="tab"][aria-selected="true"], [aria-pressed="true"]';

/**
 * Khung thanh tab / hàng chip dùng chung (OGS-100, OGS-227): 1 hàng, không xuống dòng; tràn thì chỉ vuốt ngang — không trôi lên xuống,
 * không cuộn chéo (class os-tab-scroll: overflow-y hidden, touch-action pan-x, overscroll-behavior-x contain). Mép còn tab bị che thì mờ
 * dần; tab đang chọn được cuộn vào giữa tầm nhìn khi mở trang / đổi tab. Ít tab, không tràn → không có dấu.
 *
 * `as` / `role`: thanh link dùng <nav>; thanh nút role="tab" dùng as="div" role="tablist"; hàng chip role="group".
 * `fit`: thanh tự co giãn (vd tab hồ sơ khách trên desktop — tab thừa dồn vào nút "Thêm ▾"): không cuộn, không mờ mép, không tự cuộn,
 * để menu thả xuống không bị cắt.
 */
export function ScrollTabsNav({
  ariaLabel,
  activeKey,
  className,
  children,
  as: Tag = "nav",
  role,
  fit = false,
  ref,
  ...rest
}: {
  /** Bỏ trống khi khung chỉ bọc 1 tablist đã có nhãn riêng (vd tab hồ sơ khách). */
  ariaLabel?: string;
  /** Đổi → cuộn lại tab đang chọn vào giữa. */
  activeKey: string | null | undefined;
  className?: string;
  children: ReactNode;
  as?: "nav" | "div";
  role?: "tablist" | "group";
  fit?: boolean;
  ref?: Ref<HTMLElement>;
} & Omit<HTMLAttributes<HTMLElement>, "children" | "className" | "role" | "aria-label">) {
  const navRef = useRef<HTMLElement | null>(null);
  const fade = useScrollFade(navRef);
  const setRef = useCallback(
    (el: HTMLElement | null) => {
      navRef.current = el;
      if (typeof ref === "function") ref(el);
      else if (ref) (ref as { current: HTMLElement | null }).current = el;
    },
    [ref],
  );
  useEffect(() => {
    const nav = navRef.current;
    if (!nav || fit || nav.scrollWidth <= nav.clientWidth) return;
    const active = nav.querySelector<HTMLElement>(ACTIVE_SELECTOR);
    // Chỉ cuộn ngang trong thanh (không scrollIntoView — tránh kéo cả trang).
    if (active) nav.scrollLeft = Math.max(0, active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2);
  }, [activeKey, fit]);
  return (
    <Tag
      ref={setRef}
      role={role}
      aria-label={ariaLabel}
      data-scroll-tabs={fit ? "fit" : "scroll"}
      className={cn("relative min-w-0", !fit && ["os-tab-scroll os-no-scrollbar", fade], className)}
      {...rest}
    >
      {children}
    </Tag>
  );
}
