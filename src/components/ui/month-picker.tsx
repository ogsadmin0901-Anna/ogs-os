"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarRange, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { startFloor } from "@/lib/company-start";

// Chọn 1 tháng (tháng + năm): bấm nút mở bảng 12 tháng, mũi tên đổi năm, bấm tháng là áp dụng ngay. Giá trị "YYYY-MM".
// Tháng ngoài [min, max] bị khoá. Esc / bấm ra ngoài để đóng. OGS-286: min không sớm hơn 01/2026 (COMPANY_START_MONTH).

const pad = (n: number) => String(n).padStart(2, "0");

export function MonthPicker({
  value,
  onPick,
  active = false,
  min: minProp,
  max = "2100-12",
  placeholder,
}: {
  /** Tháng đang chọn "YYYY-MM" (null = chưa chọn). */
  value: string | null;
  onPick: (month: string) => void;
  /** Nút sáng (đang lọc theo tháng đã chọn). */
  active?: boolean;
  min?: string;
  max?: string;
  placeholder?: string;
}) {
  const t = useTranslations("components.ui.monthPicker");
  const min = startFloor(minProp, "month");
  const [open, setOpen] = useState(false);
  const minYear = Number(min.slice(0, 4));
  const maxYear = Number(max.slice(0, 4));
  // Năm mở bảng: năm của tháng đang chọn, không trước năm của mốc nhỏ nhất (OGS-286 — giá trị cũ trước 2026).
  const openYear = () => Math.min(Math.max(Number((value ?? max).slice(0, 4)), minYear), maxYear);
  const [year, setYear] = useState(openYear);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const toggle = () => {
    if (!open) setYear(openYear());
    setOpen((o) => !o);
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggle}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[12px] font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40",
          active ? "border-slate-800 bg-slate-800 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
        )}
      >
        <CalendarRange size={14} aria-hidden />
        {value ? t("thangNam", { m: Number(value.slice(5, 7)), y: value.slice(0, 4) }) : (placeholder ?? t("chonThang"))}
      </button>
      {open && (
        <div role="dialog" aria-label={t("chonThang")} className="absolute left-0 top-full z-50 mt-1.5 w-[240px] rounded-xl border border-slate-200 bg-white p-3 shadow-[0_16px_40px_-12px_rgba(15,23,42,0.35)]">
          <div className="mb-2 flex items-center justify-between">
            <button type="button" aria-label={t("namTruoc")} disabled={year <= minYear} onClick={() => setYear((y) => y - 1)}
              className="rounded-md p-1 text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40">
              <ChevronLeft size={16} />
            </button>
            <span className="text-[13px] font-semibold tabular-nums text-slate-800">{t("nam", { y: year })}</span>
            <button type="button" aria-label={t("namSau")} disabled={year >= maxYear} onClick={() => setYear((y) => y + 1)}
              className="rounded-md p-1 text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40">
              <ChevronRight size={16} />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {Array.from({ length: 12 }, (_, i) => {
              const month = `${year}-${pad(i + 1)}`;
              const selected = month === value;
              return (
                <button
                  key={month}
                  type="button"
                  disabled={month < min || month > max}
                  aria-pressed={selected}
                  onClick={() => { onPick(month); setOpen(false); }}
                  className={cn(
                    "h-9 rounded-md text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed disabled:text-slate-300",
                    selected ? "bg-blue-600 text-white" : "text-slate-700 hover:bg-slate-100",
                  )}
                >
                  {t("thang", { m: i + 1 })}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
