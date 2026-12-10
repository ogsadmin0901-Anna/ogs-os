"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { CUSTOM_SELECT_MENU_SELECTOR, CustomSelect } from "@/components/custom-select";
import type { DisplayMonths } from "@/lib/timeline-done-epics";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

export type { DisplayMonths };

// Menu "Tùy chọn" của Timeline space (kiểu Jira): hiện epic đã xong + dải tháng, mở/thu mọi epic.

/** w-72 */
const POPOVER_W = 288;

const DISPLAY_MONTH_OPTIONS = (t: Translate): { value: DisplayMonths; label: string }[] => ([
  { value: "3", label: t("k3Thang") },
  { value: "6", label: t("k6Thang") },
  { value: "12", label: t("k12Thang") },
  { value: "all", label: t("tatCa") },
]);

interface TimelineSettingsMenuProps {
  showCompleted: boolean;
  onShowCompletedChange: (value: boolean) => void;
  displayMonths: DisplayMonths;
  onDisplayMonthsChange: (value: DisplayMonths) => void;
  /** Đang lọc theo goal → epic đã xong luôn hiện (ghi chú). */
  focusActive: boolean;
  onExpandAll: () => void;
  onCollapseAll: () => void;
}

export function TimelineSettingsMenu(props: TimelineSettingsMenuProps) {
  const t = useTranslations("components.spaces.timelineSettingsMenu");
  const { showCompleted, onShowCompletedChange, displayMonths, onDisplayMonthsChange, focusActive, onExpandAll, onCollapseAll } = props;
  const [open, setOpen] = useState(false);
  // Neo popover theo cạnh trái nút khi bên phải đủ chỗ (màn nhỏ: nút xuống dòng sát trái → mở sang trái sẽ bị sidebar che).
  const [alignLeft, setAlignLeft] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Đóng khi bấm ra ngoài / Esc.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      // Menu của ô "Dải tháng" (CustomSelect) portal ra body → bấm vào đó không phải "bấm ra ngoài".
      if (target instanceof Element && target.closest(CUSTOM_SELECT_MENU_SELECTOR)) return;
      if (rootRef.current && !rootRef.current.contains(target)) setOpen(false);
    };
    // Esc đã được menu CustomSelect dùng (preventDefault) → chỉ đóng menu đó, giữ popover.
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          const r = rootRef.current?.getBoundingClientRect();
          if (!open && r) setAlignLeft(r.left + POPOVER_W + 16 <= window.innerWidth || r.right < POPOVER_W + 16);
          setOpen((o) => !o);
        }}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50",
          open ? "border-slate-300 bg-slate-50 text-slate-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
        )}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
        {t("tuyChon")}
      </button>
      {open && (
        <div className={cn("absolute top-9 z-50 w-72", alignLeft ? "left-0" : "right-0", "max-w-[calc(100vw-32px)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_12px_40px_-8px_rgba(0,0,0,0.15)]")}>
          <div className="px-3 py-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{t("daiHienThi")}</p>
            <div className="mt-2 flex items-center justify-between">
              <span className="text-[13px] text-slate-700">{t("hienDaHoanThanh")}</span>
              <button
                type="button"
                role="switch"
                aria-checked={showCompleted}
                aria-label={t("hienDaHoanThanh")}
                onClick={() => onShowCompletedChange(!showCompleted)}
                className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50", showCompleted ? "bg-blue-500" : "bg-slate-300")}
              >
                <span className={cn("absolute left-0 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform", showCompleted ? "translate-x-4" : "translate-x-0.5")} />
              </button>
            </div>
            <div className="mt-2">
              <CustomSelect
                size="sm"
                value={displayMonths}
                onChange={(v) => onDisplayMonthsChange(v as DisplayMonths)}
                options={DISPLAY_MONTH_OPTIONS(t)}
                disabled={!showCompleted}
                aria-label={t("daiThangCuaEpicDa")}
              />
            </div>
            <p className="mt-1.5 text-[12px] leading-snug text-slate-500">
              {focusActive
                ? t("dangLocTheoGoalEpic")
                : t("epicDaHoanThanhCo")}
            </p>
          </div>
          <div className="border-t border-slate-100 py-1">
            <button type="button" onClick={() => { onExpandAll(); setOpen(false); }} className="block w-full px-3 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50">
              {t("moRongMoiEpic")}
            </button>
            <button type="button" onClick={() => { onCollapseAll(); setOpen(false); }} className="block w-full px-3 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50">
              {t("thuGonMoiEpic")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
