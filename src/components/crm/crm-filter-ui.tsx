"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

// Thanh lọc phẳng kiểu Jira của trang Khách hàng (Kanban / Bản đồ): khung thanh lọc, ô tìm (debounce → URL), nút link.

const CARD = "rounded-xl border border-slate-200/70 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]";
export const BTN_LINK = "rounded px-1.5 py-1 text-[12px] font-medium text-blue-600 transition-colors hover:bg-blue-50 hover:text-blue-700";

/** Thanh lọc phẳng (ô tìm + các nút lọc + số dòng bên phải). */
export function FilterBar({ children, count }: { children: ReactNode; count?: ReactNode }) {
  return (
    <div className={cn(CARD, "flex flex-wrap items-center gap-2 p-2.5")}>
      {children}
      {count !== undefined && (
        <span className="ml-auto pr-1 text-[12px] text-slate-500" aria-live="polite">
          {count}
        </span>
      )}
    </div>
  );
}

const SEARCH_DEBOUNCE_MS = 350;

/** Ô tìm: gõ xong 350ms mới gọi onSearch; đồng bộ lại khi URL đổi từ ngoài (VD "Xoá lọc"). */
export function SearchBox({
  value,
  onSearch,
  placeholder,
  label,
  className,
}: {
  value: string;
  onSearch: (value: string) => void;
  placeholder: string;
  label: string;
  className?: string;
}) {
  const [text, setText] = useState(value);
  const [synced, setSynced] = useState(value);
  if (value !== synced) {
    setSynced(value);
    if (text.trim() !== value) setText(value);
  }

  // onSearch mới mỗi render → giữ trong ref; nhớ giá trị đã gửi để không gửi lặp khi URL chưa kịp đổi.
  const onSearchRef = useRef(onSearch);
  const sentRef = useRef(value);
  useEffect(() => {
    onSearchRef.current = onSearch;
  });
  useEffect(() => {
    sentRef.current = synced;
  }, [synced]);
  useEffect(() => {
    const trimmed = text.trim();
    if (trimmed === synced || trimmed === sentRef.current) return;
    const timer = setTimeout(() => {
      sentRef.current = trimmed;
      onSearchRef.current(trimmed);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, synced]);

  return (
    <div className={cn("relative w-full sm:w-[240px]", className)}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden>
        <circle cx="11" cy="11" r="8" />
        <path d="M21 21l-4.35-4.35" />
      </svg>
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        maxLength={100}
        className="h-8 w-full rounded-md border border-slate-200 bg-white pl-8 pr-2 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
      />
    </div>
  );
}
