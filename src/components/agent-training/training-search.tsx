"use client";

import { useEffect, useRef, useState } from "react";

// Ô tìm kiến thức: gõ xong (dừng 350ms) mới lọc — bộ lọc trên URL nên đỡ tải lại trang mỗi phím.

const SEARCH_DEBOUNCE_MS = 350;

export function SearchBox({ value, onSearch }: { value: string; onSearch: (q: string) => void }) {
  const [text, setText] = useState(value);
  // Câu đã gửi gần nhất + hàm lọc mới nhất: tải lại trang (lâu) không làm gửi lặp, đổi bộ lọc khác không làm mất chữ đang gõ.
  const sentRef = useRef(value);
  const onSearchRef = useRef(onSearch);
  useEffect(() => {
    onSearchRef.current = onSearch;
  });

  // Ô tìm bị đổi từ ngoài (bấm ô tổng quan → bỏ lọc): hiện đúng chữ đang lọc. Kết quả của chính câu vừa gửi thì không đụng chữ đang gõ.
  useEffect(() => {
    if (value === sentRef.current) return;
    sentRef.current = value;
    setText(value);
  }, [value]);

  // Gõ xong mới lọc (đỡ tải lại trang mỗi phím).
  useEffect(() => {
    const q = text.trim();
    if (q === sentRef.current) return;
    const timer = setTimeout(() => {
      sentRef.current = q;
      onSearchRef.current(q);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  return (
    <div className="relative min-w-0 flex-1">
      <svg
        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        aria-hidden
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Tìm kiến thức…"
        aria-label="Tìm kiến thức"
        maxLength={200}
        className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 text-[13px] text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
      />
    </div>
  );
}
