"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { Check, Palette } from "lucide-react";
import type { CalendarDeadline, CalendarEpicRef, TimeBlockItem } from "@/lib/time-block-types";
import { COLOR_MODES, NO_EPIC_COLOR, epicColor, type CalendarColorMode } from "./calendar-colors";
import { CalendarPopover } from "./calendar-popover";
import { useTranslations } from "next-intl";

// Nút "Tô màu theo" trên thanh công cụ (như "màu lịch" của Google Calendar): chọn Epic · Loại việc · Người · 1 màu, kèm
// chú thích màu các Epic có trong tuần đang xem và cách đọc kiểu khối theo trạng thái.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:ring-offset-1";

interface CalendarColorPickerProps {
  mode: CalendarColorMode;
  onChange: (mode: CalendarColorMode) => void;
  blocks: readonly TimeBlockItem[];
  deadlines: readonly CalendarDeadline[];
  /** Class của nút (dùng chung kiểu nút bật / tắt của thanh công cụ). */
  buttonClassName: string;
  labelClassName: string;
}

/** Epic có trong dữ liệu đang hiện (khối + hạn chót), theo thứ tự màu; epic không được xem tên → "Epic bị ẩn". */
function epicsInView(blocks: readonly TimeBlockItem[], deadlines: readonly CalendarDeadline[]): { epics: CalendarEpicRef[]; hasNoEpic: boolean } {
  const byId = new Map<string, CalendarEpicRef>();
  let hasNoEpic = false;
  for (const epic of [...blocks.map((block) => block.workItem?.epic), ...deadlines.map((item) => item.epic)]) {
    if (epic) byId.set(epic.id, epic);
    else hasNoEpic = true;
  }
  return { epics: [...byId.values()].sort((a, b) => a.colorIndex - b.colorIndex), hasNoEpic };
}

function StatusLegend() {
  const t = useTranslations("components.spaces.calendar.calendarColorPicker");
  return (
    <ul className="space-y-1.5 text-[12px] text-slate-600">
      <li className="flex items-center gap-2">
        <span aria-hidden className="h-3.5 w-6 shrink-0 rounded-[3px] border border-azure-600 bg-white" />
        {t("chuaLam")}
      </li>
      <li className="flex items-center gap-2">
        <span aria-hidden className="h-3.5 w-6 shrink-0 rounded-[3px] bg-azure-600" />
        {t("dangLam")}
      </li>
      <li className="flex items-center gap-2">
        <span aria-hidden className="flex h-3.5 w-6 shrink-0 items-center justify-center rounded-[3px] bg-azure-600 opacity-50">
          <Check size={10} strokeWidth={3} className="text-white" />
        </span>
        {t("daXong")}
      </li>
    </ul>
  );
}

export function CalendarColorPicker({ mode, onChange, blocks, deadlines, buttonClassName, labelClassName }: CalendarColorPickerProps) {
  const tCalendarColors = useTranslations("components.spaces.calendar.calendarColors");
  const t = useTranslations("components.spaces.calendar.calendarColorPicker");
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const legend = useMemo(() => (mode === "epic" ? epicsInView(blocks, deadlines) : null), [mode, blocks, deadlines]);
  const current = COLOR_MODES(tCalendarColors).find((option) => option.value === mode) ?? COLOR_MODES(tCalendarColors)[0];

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t("toMauTheo", { label: current.label })}
        className={buttonClassName}
      >
        <Palette size={16} aria-hidden className="shrink-0" />
        <span className={labelClassName}>{t("mau", { label: current.label })}</span>
      </button>
      {open && (
        <CalendarPopover
          anchorRef={buttonRef}
          label={t("toMauTheo2")}
          initialFocus="[role='radio'][aria-checked='true']"
          onClose={close}
          className="w-[280px] max-w-[calc(100vw-16px)]"
        >
          <div role="radiogroup" aria-label={t("toMauTheo2")} className="p-1.5">
            <p className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t("toMauTheo2")}</p>
            {COLOR_MODES(tCalendarColors).map((option) => {
              const selected = option.value === mode;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onChange(option.value)}
                  className={`flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-slate-50 ${selected ? "bg-blue-50/70" : ""} ${FOCUS_RING}`}
                >
                  <span
                    aria-hidden
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${selected ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white"}`}
                  >
                    {selected && <Check size={10} strokeWidth={3} />}
                  </span>
                  <span className="min-w-0">
                    <span className={`block text-[13px] ${selected ? "font-semibold text-blue-800" : "font-medium text-slate-800"}`}>{option.label}</span>
                    <span className="block text-[11px] leading-4 text-slate-500">{option.hint}</span>
                  </span>
                </button>
              );
            })}
          </div>

          {legend && (legend.epics.length > 0 || legend.hasNoEpic) && (
            <div className="border-t border-slate-100 px-3.5 py-2.5">
              <p className="pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t("epicTrongTuan")}</p>
              <ul className="max-h-40 space-y-1 overflow-y-auto pr-1">
                {legend.epics.map((epic) => (
                  <li key={epic.id} className="flex min-w-0 items-center gap-2 text-[12px] text-slate-700">
                    <span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${epicColor(epic).dot}`} />
                    <span className="truncate">{epic.title ?? t("epicKhongCoQuyenXem")}</span>
                  </li>
                ))}
                {legend.hasNoEpic && (
                  <li className="flex items-center gap-2 text-[12px] text-slate-500">
                    <span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${NO_EPIC_COLOR.dot}`} />
                    {t("khongThuocEpicKhoiRieng")}
                  </li>
                )}
              </ul>
            </div>
          )}

          <div className="border-t border-slate-100 bg-slate-50/60 px-3.5 py-2.5">
            <p className="pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t("kieuKhoiTrangThai")}</p>
            <StatusLegend />
          </div>
        </CalendarPopover>
      )}
    </>
  );
}
