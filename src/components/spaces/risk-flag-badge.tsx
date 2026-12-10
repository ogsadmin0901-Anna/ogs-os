"use client";

// Icon cờ rủi ro trên dòng / thẻ việc ở các màn danh sách (EXC-1786): Backlog, Board, Timeline, Sprint, Project, Release,
// Tìm kiếm, Calendar. Chỉ hiện với Story / Task đang có cờ (showsRiskFlag). Máy tính: rê chuột xem mô tả; điện thoại: chạm
// icon mở popover — chạm này KHÔNG mở việc (chặn click / pointerdown lan lên dòng, chặn điều hướng của Link bọc ngoài).

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Flag } from "lucide-react";
import { useDropdownPosition } from "@/hooks/use-dropdown-position";
import { showsRiskFlag } from "@/lib/work-item-risk-model";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

/** Việc tối thiểu để quyết định hiện cờ — đa số truy vấn danh sách có sẵn 3 trường này (include work_item). */
export interface RiskFlagItem {
  atRisk?: boolean | null;
  riskNote?: string | null;
  workItemType?: { name: string } | null;
}

const HOVER_OPEN_MS = 150;

/** Icon cờ đỏ cạnh tiêu đề (shrink-0 — tiêu đề tự cắt "…"); không phải Story / Task có cờ → không render gì. */
export function RiskFlagBadge({ item, typeName, className }: {
  item: RiskFlagItem;
  /** Truyền khi dữ liệu có tên loại ở chỗ khác (không phải item.workItemType.name). */
  typeName?: string | null;
  className?: string;
}) {
  if (!showsRiskFlag(typeName ?? item.workItemType?.name, item.atRisk)) return null;
  return <RiskFlagIcon note={item.riskNote ?? null} className={className} />;
}

function RiskFlagIcon({ note, className }: { note: string | null; className?: string }) {
  const tlWorkItem = useTranslations("common.workItem");
  // hover = đang rê chuột (rời là đóng); pinned = đã bấm / chạm (đóng khi bấm ra ngoài / Esc / bấm lại).
  const [mode, setMode] = useState<"closed" | "hover" | "pinned">("closed");
  const open = mode !== "closed";
  const triggerRef = useRef<HTMLSpanElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { style } = useDropdownPosition(open, triggerRef, popRef, { flipX: true });

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  useEffect(() => {
    if (mode !== "pinned") return;
    const onPointer = (e: globalThis.PointerEvent) => {
      const t = e.target as Node | null;
      if (t && (triggerRef.current?.contains(t) || popRef.current?.contains(t))) return;
      setMode("closed");
    };
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") setMode("closed"); };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [mode]);

  function clearTimer() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }
  function onEnter(e: PointerEvent) {
    if (e.pointerType !== "mouse") return;
    clearTimer();
    timer.current = setTimeout(() => setMode((m) => (m === "closed" ? "hover" : m)), HOVER_OPEN_MS);
  }
  function onLeave(e: PointerEvent) {
    if (e.pointerType !== "mouse") return;
    clearTimer();
    setMode((m) => (m === "hover" ? "closed" : m));
  }
  function toggle(e: MouseEvent | KeyboardEvent) {
    // Không mở việc / không đi theo Link của dòng.
    e.preventDefault();
    e.stopPropagation();
    clearTimer();
    setMode((m) => (m === "pinned" ? "closed" : "pinned"));
  }

  const text = note?.trim() || tlWorkItem("RISK_NOTE_EMPTY_LABEL");
  return (
    <>
      <span
        ref={triggerRef}
        role="button"
        tabIndex={0}
        aria-label={`${tlWorkItem("RISK_FLAG_ON_LABEL")}: ${text}`}
        aria-expanded={open}
        onClick={toggle}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") toggle(e); }}
        // Chặn kéo thả / mở việc của dòng khi chạm vào icon.
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onPointerEnter={onEnter}
        onPointerLeave={onLeave}
        className={cn(
          "inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-red-600 hover:bg-red-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-300",
          className,
        )}
      >
        <Flag size={12} strokeWidth={2.4} className="fill-red-500" aria-hidden />
      </span>
      {open && typeof document !== "undefined" && createPortal(
        <div
          ref={popRef}
          role="tooltip"
          style={style}
          // Portal vẫn lan sự kiện React lên dòng cha → chặn để chạm vào popover không mở việc / không kéo dòng.
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          className="w-max max-w-[min(280px,calc(100vw-16px))] overflow-y-auto rounded-md border border-slate-200 bg-white px-3 py-2 text-left shadow-lg"
        >
          <p className="flex items-center gap-1 text-[11px] font-semibold text-red-700">
            <Flag size={11} strokeWidth={2.4} className="fill-red-500 text-red-600" aria-hidden />
            {tlWorkItem("RISK_FLAG_ON_LABEL")}
          </p>
          <p className={cn("mt-0.5 whitespace-pre-wrap break-words text-[12px] leading-snug", note?.trim() ? "text-slate-700" : "italic text-slate-400")}>
            {text}
          </p>
        </div>,
        document.body,
      )}
    </>
  );
}
