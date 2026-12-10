"use client";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft } from "lucide-react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useTranslations } from "next-intl";
import { useMediaQuery } from "@/components/spaces/calendar/calendar-hooks";
import { DETAIL_SLOT_ID, clampPanelWidth, parsePanelWidth } from "@/lib/app-shell/shell-ux-model";

interface SidePanelProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  headerExtra?: React.ReactNode;
  children: React.ReactNode;
  width?: string;
  /** Bề rộng tối đa; mặc định 90vw. Panel cần mở toàn màn điện thoại truyền "max-w-full sm:max-w-[90vw]". */
  maxWidth?: string;
  /**
   * Bố cục 2 cột (OGS-74 / UX-05): máy tính (≥ 1024px) panel gắn bên phải vùng nội dung — không phủ nền, bảng bên trái vẫn bấm /
   * cuộn / dùng ↑ ↓ được, kéo mép trái để đổi độ rộng (nhớ trên máy theo khoá này). Màn nhỏ hơn: như cũ (phủ lên trang; điện thoại
   * rộng hết màn, có nút Quay lại — danh sách và bộ lọc phía sau giữ nguyên).
   */
  dockKey?: string;
}

// Stack các panel đang mở: chỉ panel TRÊN CÙNG (mở sau cùng) phản hồi Escape
// → tránh đóng luôn panel cha khi mở panel lồng bên trong.
const openPanelStack: symbol[] = [];


const widthKey = (key: string) => `ogs.panel.${key}.width`;
const widthListeners = new Set<() => void>();
function subscribeWidth(cb: () => void) {
  widthListeners.add(cb);
  return () => widthListeners.delete(cb);
}

export function SidePanel({ open, onClose, title, headerExtra, children, width = "w-full sm:w-[45vw] sm:min-w-[480px]", maxWidth = "max-w-[90vw]", dockKey }: SidePanelProps) {
  const t = useTranslations("components.sidePanel");
  const wide = useMediaQuery("(min-width: 1024px)", false);
  // Panel chỉ vẽ ở trình duyệt (portal) → đọc chỗ gắn ngay lúc vẽ, không nháy bản phủ trang trước khi gắn.
  const slot = open && dockKey && wide && typeof document !== "undefined" ? document.getElementById(DETAIL_SLOT_ID) : null;
  const docked = slot !== null;

  const panelRef = useFocusTrap<HTMLDivElement>({ active: open && !docked });
  const titleId = useId();
  const idRef = useRef<symbol | null>(null);
  if (idRef.current === null) idRef.current = Symbol("side-panel");

  // Đăng ký vào stack khi mở; gỡ khi đóng/unmount.
  useEffect(() => {
    if (!open) return;
    const id = idRef.current!;
    openPanelStack.push(id);
    return () => {
      const i = openPanelStack.indexOf(id);
      if (i !== -1) openPanelStack.splice(i, 1);
    };
  }, [open]);

  // Close on Escape — chỉ khi là panel trên cùng.
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      // Esc đã được hộp xác nhận / menu phía trên dùng (preventDefault) → không đóng panel theo.
      if (e.defaultPrevented) return;
      if (e.key === "Escape" && openPanelStack[openPanelStack.length - 1] === idRef.current) {
        onClose();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, onClose]);

  // Close on click backdrop only
  const backdropRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || docked) return;
    const handler = (e: MouseEvent) => {
      // Only close when clicking directly on the backdrop, not on any portaled element
      if (e.target === backdropRef.current) onClose();
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open, onClose, docked]);

  if (!open) return null;

  const header = (
    <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-2.5 sm:px-5 sm:py-3">
      {/* Điện thoại: panel rộng hết màn như 1 trang → nút Quay lại về danh sách (bộ lọc giữ nguyên). */}
      <button
        type="button"
        onClick={onClose}
        className="-ml-1 flex h-11 shrink-0 items-center gap-1 rounded-lg px-2 text-[15px] font-medium text-slate-700 hover:bg-slate-100 sm:hidden"
      >
        <ArrowLeft size={18} aria-hidden />
        {t("quayLai")}
      </button>
      <div id={titleId} className="min-w-0 flex-1 truncate text-[14px] font-semibold text-slate-800">{title}</div>
      <div className="flex items-center gap-2">
        {headerExtra}
        <button onClick={onClose} className="hidden h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 sm:flex" title={t("closeEsc")} aria-label={t("closeEsc")}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
        </button>
      </div>
    </div>
  );

  if (docked && dockKey && slot) {
    return createPortal(
      <DockedPanel dockKey={dockKey} titleId={titleId} header={header}>
        {children}
      </DockedPanel>,
      slot,
    );
  }

  return createPortal(
    <>
      {/* Backdrop — click to close */}
      <div ref={backdropRef} className="fixed inset-0 z-40 bg-black/20 backdrop-blur-[1px] transition-opacity" />

      {/* Panel */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`fixed right-0 top-0 z-50 flex h-full flex-col pt-[env(safe-area-inset-top)] ${width} ${maxWidth} overflow-hidden bg-white shadow-2xl transition-transform duration-300 animate-in slide-in-from-right`}
      >
        {header}

        {/* Content — scrollable */}
        <div className="min-h-0 flex-1 overflow-y-auto pb-[env(safe-area-inset-bottom)]">
          {children}
        </div>
      </div>
    </>,
    document.body,
  );
}

/** Panel gắn bên phải (máy tính): độ rộng kéo được ở mép trái, nhớ trên máy; dùng bàn phím ← → trên tay nắm để đổi. */
function DockedPanel({ dockKey, titleId, header, children }: { dockKey: string; titleId: string; header: React.ReactNode; children: React.ReactNode }) {
  const t = useTranslations("components.sidePanel");
  const ref = useRef<HTMLElement>(null);
  const stored = useSyncExternalStore(
    subscribeWidth,
    () => {
      try {
        return parsePanelWidth(window.localStorage.getItem(widthKey(dockKey)));
      } catch {
        return parsePanelWidth(null);
      }
    },
    () => parsePanelWidth(null),
  );
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const containerWidth = () => ref.current?.parentElement?.getBoundingClientRect().width ?? window.innerWidth;
  const width = clampPanelWidth(dragWidth ?? stored, typeof window === "undefined" ? 1440 : containerWidth());

  const save = useCallback(
    (w: number) => {
      try {
        window.localStorage.setItem(widthKey(dockKey), String(w));
      } catch {
        // Chặn lưu → chỉ giữ trong lần mở này.
      }
      widthListeners.forEach((l) => l());
    },
    [dockKey],
  );

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    const total = containerWidth();
    let last = startW;
    const move = (ev: PointerEvent) => {
      last = clampPanelWidth(startW + (startX - ev.clientX), total);
      setDragWidth(last);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.removeProperty("user-select");
      document.body.style.removeProperty("cursor");
      save(last);
      setDragWidth(null);
    };
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const onHandleKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    save(clampPanelWidth(width + (e.key === "ArrowLeft" ? 40 : -40), containerWidth()));
  };

  return (
    <aside
      ref={ref}
      role="region"
      aria-labelledby={titleId}
      data-docked-panel
      data-fab-avoid
      style={{ width }}
      className="relative flex h-full min-h-0 shrink-0 flex-col border-l border-[var(--os-line)] bg-white shadow-[-8px_0_24px_-16px_rgba(15,23,42,0.25)] animate-in slide-in-from-right duration-200"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t("keoDeDoiDoRong")}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onKeyDown={onHandleKey}
        className="group absolute inset-y-0 -left-1.5 z-10 w-3 cursor-col-resize touch-none focus-visible:outline-none"
      >
        <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-transparent transition-colors group-hover:bg-[var(--os-accent)] group-focus-visible:bg-[var(--os-accent)]" />
      </div>
      {header}
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </aside>
  );
}
