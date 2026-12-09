"use client";

// ↑ ↓ chọn dòng + Enter mở cho bảng (OGS-74 / UX-05 — máy tính). Bắt phím ở document khi: bảng đang hiện, không gõ trong ô nhập,
// không có hộp thoại / menu phủ trang, không thao tác trong panel chi tiết. Dòng cần data-row-index={i} trong `bodyRef`.

import { useEffect, useRef, useState, type RefObject } from "react";
import { isTypingTarget, nextRowIndex } from "@/lib/app-shell/shell-ux-model";

export function useRowCursor({
  enabled,
  count,
  bodyRef,
  onEnter,
  activeIndex = -1,
}: {
  enabled: boolean;
  count: number;
  bodyRef: RefObject<HTMLElement | null>;
  onEnter: (index: number) => void;
  /** Dòng đang mở trong panel → con trỏ đứng ở đó. */
  activeIndex?: number;
}) {
  const [cursor, setCursor] = useState(-1);
  const state = useRef({ cursor, count, onEnter });
  state.current = { cursor, count, onEnter };

  useEffect(() => {
    if (activeIndex >= 0) setCursor(activeIndex);
  }, [activeIndex]);

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Enter") return;
      const body = bodyRef.current;
      if (!body || body.offsetParent === null) return; // bảng đang ẩn (điện thoại)
      const target = e.target as HTMLElement | null;
      if (isTypingTarget(target) || document.querySelector('[aria-modal="true"], [role="menu"], [role="listbox"]')) return;
      if (target?.closest?.("[data-docked-panel]")) return;
      const { cursor: at, count: n, onEnter: enter } = state.current;
      if (e.key === "Enter") {
        // Enter trên nút / link đang focus → để nút tự xử lý.
        if (target && target !== document.body && target.closest?.("button, a, input, select, textarea, [role=button]")) return;
        if (at < 0 || at >= n) return;
        e.preventDefault();
        enter(at);
        return;
      }
      e.preventDefault();
      const next = nextRowIndex(at, e.key === "ArrowDown" ? 1 : -1, n);
      setCursor(next);
      body.querySelector<HTMLElement>(`[data-row-index="${next}"]`)?.scrollIntoView({ block: "nearest" });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [enabled, bodyRef]);

  return [cursor, setCursor] as const;
}

/**
 * ↑ ↓ cho danh sách mà mỗi dòng có 1 link chính (đánh dấu data-row-link): phím mũi tên đưa focus tới link dòng trước / sau,
 * Enter là Enter của link (mở trang). Dùng cho danh sách nhiều nhóm (02 Dự án) — thứ tự theo thứ tự trên trang.
 */
export function useLinkRowNav(containerRef: RefObject<HTMLElement | null>, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const root = containerRef.current;
      if (!root || root.offsetParent === null) return;
      const target = e.target as HTMLElement | null;
      if (isTypingTarget(target) || document.querySelector('[aria-modal="true"], [role="menu"], [role="listbox"]')) return;
      if (target?.closest?.("[data-docked-panel]")) return;
      const links = Array.from(root.querySelectorAll<HTMLElement>("[data-row-link]")).filter((el) => el.offsetParent !== null);
      if (links.length === 0) return;
      e.preventDefault();
      const at = links.indexOf(document.activeElement as HTMLElement);
      const next = nextRowIndex(at, e.key === "ArrowDown" ? 1 : -1, links.length);
      links[next]?.focus();
      links[next]?.scrollIntoView({ block: "nearest" });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [containerRef, enabled]);
}
