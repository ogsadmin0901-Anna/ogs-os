"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Info } from "lucide-react";

/** Trễ trước khi hiện khi rê chuột (tránh nháy khi lướt qua). */
const HOVER_DELAY_MS = 150;

/**
 * Nút ⓘ cạnh 5 mục của tab Discovery: giải thích luồng (thay cho đoạn văn + sơ đồ luồng cũ).
 * Rê chuột / focus → hiện; bấm → ghim (màn cảm ứng); Esc / bấm ra ngoài → đóng.
 */
export function WorkItemIntakeHelp() {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const timer = useRef<number | null>(null);
  const popoverId = useId();
  const open = hovered || pinned;

  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setPinned(false);
      setHovered(false);
    }
    function onPointerDown(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) { setPinned(false); setHovered(false); }
    }
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [open]);

  function enter() {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setHovered(true), HOVER_DELAY_MS);
  }
  function leave() {
    if (timer.current) window.clearTimeout(timer.current);
    setHovered(false);
  }

  return (
    <div ref={rootRef} className="relative shrink-0" onMouseEnter={enter} onMouseLeave={leave}>
      <button type="button" aria-label="Discovery hoạt động thế nào?" aria-expanded={open}
        aria-describedby={open ? popoverId : undefined}
        onClick={() => setPinned((v) => !v)} onFocus={() => setHovered(true)} onBlur={() => setHovered(false)}
        className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${open ? "bg-white text-slate-800 shadow-sm" : "text-slate-500 hover:bg-white hover:text-slate-800"}`}>
        <Info size={15} strokeWidth={2} aria-hidden />
      </button>
      {open && (
        <div id={popoverId} role="tooltip"
          className="absolute right-0 top-full z-40 mt-1.5 w-[min(320px,calc(100vw-32px))] rounded-lg border border-slate-200 bg-white p-3.5 text-[12px] leading-5 text-slate-600 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.22)] sm:left-0 sm:right-auto">
          <p className="text-[13px] font-semibold text-slate-800">Cân nhắc User Story trước khi đưa vào làm</p>
          <ol className="mt-2 space-y-1.5">
            <HelpStep n={1} tone="bg-violet-100 text-violet-700">
              US mới nằm ở <b className="font-semibold text-slate-800">Cần quyết định</b>, chưa vào Backlog hay Sprint.
            </HelpStep>
            <HelpStep n={2} tone="bg-teal-100 text-teal-700">
              <b className="font-semibold text-slate-800">Tiếp theo</b> / <b className="font-semibold text-slate-800">Để sau</b>:
              vẫn ở Discovery, cho cả nhóm biết khi nào sẽ làm.
            </HelpStep>
            <HelpStep n={3} tone="bg-blue-100 text-blue-700">
              <b className="font-semibold text-slate-800">Làm ngay</b>: US xuống cuối Backlog để xếp sprint như mọi việc khác.
            </HelpStep>
            <HelpStep n={4} tone="bg-slate-200 text-slate-700">
              <b className="font-semibold text-slate-800">Không làm</b>: cần ghi lý do, mở lại được bất cứ lúc nào.
            </HelpStep>
          </ol>
          <p className="mt-2.5 border-t border-slate-100 pt-2 text-slate-500">
            Ai có quyền sửa mục trong space đều quyết định được. Lỡ tay thì dùng Hoàn tác trên thông báo, hoặc
            “Đưa về Discovery” khi việc chưa bắt đầu.
          </p>
        </div>
      )}
    </div>
  );
}

function HelpStep({ n, tone, children }: { n: number; tone: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-2">
      <span aria-hidden className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${tone}`}>{n}</span>
      <span>{children}</span>
    </li>
  );
}
