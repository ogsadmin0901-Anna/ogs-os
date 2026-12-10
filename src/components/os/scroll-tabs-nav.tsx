"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useScrollFade } from "@/components/os/use-scroll-fade";
import { cn } from "@/lib/utils";

/**
 * Khung cuộn ngang của OsTabs (OGS-100): mép còn tab bị che thì mờ dần, tab đang mở (aria-current="page") được cuộn vào giữa tầm nhìn
 * — điện thoại hẹp vẫn thấy tab đang chọn. Ít tab, không tràn → không có dấu.
 */
export function ScrollTabsNav({ ariaLabel, activeKey, className, children }: { ariaLabel: string; activeKey: string; className?: string; children: ReactNode }) {
  const navRef = useRef<HTMLElement>(null);
  const fade = useScrollFade(navRef);
  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    // Chỉ cuộn ngang trong thanh (không scrollIntoView — tránh kéo cả trang).
    if (nav && active) nav.scrollLeft = Math.max(0, active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2);
  }, [activeKey]);
  return (
    <nav ref={navRef} aria-label={ariaLabel} className={cn("os-no-scrollbar relative overflow-x-auto", fade, className)}>
      {children}
    </nav>
  );
}
