"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Repeat } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { Translate } from "@/i18n/translate";
import { CUSTOM_SELECT_MENU_SELECTOR } from "@/components/custom-select";
import { useDropdownPosition } from "@/hooks/use-dropdown-position";
import { EMPTY_RECURRENCE, QuickCreateRecurrenceFields, type RecurrenceDraft } from "./quick-create-recurrence-fields";

// OGS-335 — ô Lặp lại gọn cho các form tạo nhanh (dùng lại khối "Lặp lại & nhắc việc" của form "+ Tạo nhanh" — OGS-215):
//  - QuickRecurrenceChip: nút nhỏ "Lặp lại" (Quick Add 1 dòng trên máy tính, ô thêm việc trong dự án) → bấm mở hộp nổi (portal ra
//    document.body, bám theo nút, không bị khung cuộn ngang của thanh 1 dòng cắt). Đã chọn → nút hiện tóm tắt ngắn (vd "Hằng ngày").
//  - QuickRecurrenceSection: khối thu gọn của form gọn (tấm trượt điện thoại / hộp nổi nút +) — bấm để mở khối chọn ngay trong form.
// Máy chủ: có lặp mà chưa chọn ngày → hạn hôm nay 17:00 (recurringStartDue); luật lặp kiểm lại bằng normalizeRecurrence.

/** Tóm tắt ngắn trên nút: "Hằng ngày" · "Hằng tuần · T2, T6" · "Mỗi 2 tuần"…; Không lặp lại → null. */
export function recurrenceSummary(d: RecurrenceDraft, t: Translate): string | null {
  if (d.kind === "none") return null;
  if (d.kind === "weekly" && d.weekdays.length) return `${t("kind.weekly")} · ${d.weekdays.map((w) => t(`weekday.${w}`)).join(", ")}`;
  if (d.kind === "custom") return `${t("moi")} ${Number(d.customEvery) || 1} ${t(`unit.${d.customUnit}`)}`;
  return t(`kind.${d.kind}`);
}

const POPOVER_W = 420;

/** Nút "Lặp lại" + hộp nổi chọn lặp. `className` = kiểu nút của form chứa; `activeClassName` khi đã chọn lặp. */
export function QuickRecurrenceChip({
  value,
  onChange,
  disabled,
  className,
  idleClassName,
  activeClassName,
  iconSize = 14,
}: {
  value: RecurrenceDraft;
  onChange: (next: RecurrenceDraft) => void;
  disabled?: boolean;
  className?: string;
  idleClassName?: string;
  activeClassName?: string;
  iconSize?: number;
}) {
  const t = useTranslations("components.quickCreate.recurrence");
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const { style } = useDropdownPosition(open, triggerRef, panelRef);
  const summary = recurrenceSummary(value, t);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      // Menu của các ô chọn trong hộp (CustomSelect) portal ra body → bấm vào đó không phải "bấm ra ngoài".
      if (target instanceof Element && target.closest(CUSTOM_SELECT_MENU_SELECTOR)) return;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };
  // Esc của ô chọn đang mở (CustomSelect gọi preventDefault) chỉ đóng ô chọn; còn lại đóng hộp — không để Esc lan lên form chứa.
  const onPanelKey = (e: ReactKeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? panelId : undefined}
        aria-label={summary ? `${t("lapLai")}: ${summary}` : t("lapLai")}
        title={summary ?? t("lapLai")}
        className={cn(className, summary ? activeClassName : idleClassName)}
        data-quick-recurrence-toggle
      >
        <Repeat size={iconSize} aria-hidden className="shrink-0" />
        <span className="min-w-0 truncate">{summary ?? t("lapLai")}</span>
      </button>
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={panelRef}
            id={panelId}
            role="dialog"
            aria-label={t("tieuDe")}
            style={{ ...style, width: `min(${POPOVER_W}px, calc(100vw - 16px))` }}
            onKeyDown={onPanelKey}
            className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_12px_40px_-8px_rgba(0,0,0,0.2)]"
            data-quick-recurrence-popover
          >
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
              <QuickCreateRecurrenceFields value={value} onChange={onChange} disabled={disabled} />
              <p className="text-[12px] text-slate-500">{t("hanLap")}</p>
            </div>
            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-100 px-3 py-2">
              {value.kind !== "none" && (
                <button
                  type="button"
                  onClick={() => {
                    onChange({ ...EMPTY_RECURRENCE });
                    close();
                  }}
                  className="inline-flex h-8 items-center rounded-md px-2.5 text-[13px] font-medium text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
                >
                  {t("kind.none")}
                </button>
              )}
              <button
                type="button"
                onClick={close}
                className="inline-flex h-8 items-center rounded-md bg-blue-600 px-3 text-[13px] font-semibold text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
                data-quick-recurrence-done
              >
                {t("xong")}
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/** Khối Lặp lại thu gọn của form gọn: 1 dòng (biểu tượng + tóm tắt) → bấm mở khối chọn ngay trong form. */
export function QuickRecurrenceSection({
  value,
  onChange,
  disabled,
  triggerClassName,
}: {
  value: RecurrenceDraft;
  onChange: (next: RecurrenceDraft) => void;
  disabled?: boolean;
  triggerClassName?: string;
}) {
  const t = useTranslations("components.quickCreate.recurrence");
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const summary = recurrenceSummary(value, t);
  return (
    <div data-quick-recurrence-section>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
        aria-expanded={open}
        aria-controls={bodyId}
        className={cn(triggerClassName, "justify-between", summary && "border-blue-200 bg-blue-50 text-blue-800")}
        data-quick-recurrence-toggle
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <Repeat size={15} aria-hidden className={cn("shrink-0", summary ? "text-blue-600" : "text-slate-400")} />
          <span className="min-w-0 truncate">{summary ? `${t("lapLai")}: ${summary}` : t("lapLai")}</span>
        </span>
        <ChevronDown size={14} aria-hidden className={cn("shrink-0 text-slate-400 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div id={bodyId} className="mt-2 space-y-2">
          <QuickCreateRecurrenceFields value={value} onChange={onChange} disabled={disabled} />
          <p className="text-[12px] text-slate-500">{t("hanLap")}</p>
        </div>
      )}
    </div>
  );
}
