"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { startFloor } from "@/lib/company-start";

// Chọn khoảng ngày bằng lịch (2 tháng cạnh nhau): bấm ngày bắt đầu rồi ngày kết thúc (rê chuột xem trước khoảng),
// hoặc gõ vào 2 ô Từ / Đến; "Áp dụng" mới gửi ra ngoài. Cột trái (tuỳ chọn) = các mốc chọn nhanh của nơi dùng.
// Ngày "YYYY-MM-DD", tuần bắt đầu thứ Hai. Esc / bấm ra ngoài để đóng.
// OGS-286: mốc nhỏ nhất không sớm hơn 01/01/2026 (COMPANY_START_DATE); không lùi lịch về tháng trước mốc đó.

type Ymd = string;

export interface RangeShortcut {
  label: string;
  active?: boolean;
  onPick: () => void;
}

// Thứ trong tuần (thứ Hai đầu tuần) — khoá i18n components.ui.dateRangePicker.weekdays.* (OGS-116).
const WEEKDAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number): Ymd => `${y}-${pad(m + 1)}-${pad(d)}`;
const isYmd = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
export const fmtVnDate = (v: Ymd) => (isYmd(v) ? v.split("-").reverse().join("/") : v);
const daysBetween = (a: Ymd, b: Ymd) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000) + 1;
const todayYmd = () => {
  const d = new Date();
  return ymd(d.getFullYear(), d.getMonth(), d.getDate());
};

/** Tháng bên trái để ngày `d` nằm ở tháng bên phải (2 tháng: tháng trước + tháng của d). */
function leftMonthFor(d: Ymd): { y: number; m: number } {
  const y = Number(d.slice(0, 4));
  const m = Number(d.slice(5, 7)) - 1;
  return m === 0 ? { y: y - 1, m: 11 } : { y, m: m - 1 };
}

function monthOf(d: Ymd): { y: number; m: number } {
  return { y: Number(d.slice(0, 4)), m: Number(d.slice(5, 7)) - 1 };
}

function monthCells(y: number, m: number): (Ymd | null)[] {
  const first = new Date(Date.UTC(y, m, 1)).getUTCDay(); // 0 = CN
  const lead = (first + 6) % 7;
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const cells: (Ymd | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) cells.push(ymd(y, m, d));
  while (cells.length % 7) cells.push(null);
  return cells;
}

function MonthGrid({ y, m, start, end, hover, min, max, onPick, onHover }: {
  y: number; m: number; start: Ymd | null; end: Ymd | null; hover: Ymd | null; min: Ymd; max: Ymd;
  onPick: (d: Ymd) => void; onHover: (d: Ymd | null) => void;
}) {
  const t = useTranslations("components.ui.dateRangePicker");
  const today = todayYmd();
  // Đang chọn dở (có start, chưa có end) → xem trước tới ngày đang rê chuột.
  const tail = end ?? (start && hover ? hover : null);
  const [lo, hi] = start && tail ? (start <= tail ? [start, tail] : [tail, start]) : [start, start];
  return (
    <div className="w-[252px]">
      <p className="mb-2 text-center text-[13px] font-semibold text-slate-800">{t("thangNam", { m: m + 1, y })}</p>
      <div className="grid grid-cols-7 text-center text-[11px] font-medium text-slate-400">
        {WEEKDAY_KEYS.map((w) => <span key={w} className="py-1">{t(`weekdays.${w}`)}</span>)}
      </div>
      <div className="grid grid-cols-7" onMouseLeave={() => onHover(null)}>
        {monthCells(y, m).map((d, i) => {
          if (!d) return <span key={`e${i}`} className="h-9" />;
          const disabled = d < min || d > max;
          const edge = d === lo || d === hi;
          const inside = lo && hi && d > lo && d < hi;
          return (
            <span key={d} className={cn("flex h-9 items-center justify-center", inside && "bg-blue-50", d === lo && hi && hi !== lo && "rounded-l-full bg-blue-50", d === hi && lo && hi !== lo && "rounded-r-full bg-blue-50")}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onPick(d)}
                onMouseEnter={() => onHover(d)}
                aria-label={fmtVnDate(d)}
                aria-pressed={edge}
                className={cn(
                  "h-9 w-9 rounded-full text-[13px] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 disabled:cursor-not-allowed disabled:text-slate-300",
                  edge ? "bg-blue-600 font-semibold text-white" : inside ? "text-blue-800 hover:bg-blue-100" : "text-slate-700 hover:bg-slate-100",
                  !edge && d === today && "font-semibold text-blue-600 ring-1 ring-inset ring-blue-300",
                )}
              >
                {Number(d.slice(8))}
              </button>
            </span>
          );
        })}
      </div>
    </div>
  );
}

export function DateRangePicker({ from, to, onApply, shortcuts = [], active = false, maxDays, min: minProp, max = "2100-12-31", label, reversedMessage, months = 2 }: {
  from: Ymd;
  to: Ymd;
  onApply: (from: Ymd, to: Ymd) => void;
  shortcuts?: RangeShortcut[];
  /** Nút sáng (khoảng đang áp dụng là khoảng tự chọn). */
  active?: boolean;
  maxDays?: number;
  min?: Ymd;
  max?: Ymd;
  label?: string;
  /** Câu báo khi gõ "Đến ngày" trước "Từ ngày" (nơi dùng có câu riêng theo spec, vd lịch giải đấu). */
  reversedMessage?: string;
  /** Số tháng hiện cạnh nhau. Chỗ hẹp (panel bên phải) truyền 1 để bảng chọn không bị cắt mép. */
  months?: 1 | 2;
}) {
  const t = useTranslations("components.ui.dateRangePicker");
  const min = startFloor(minProp, "date");
  const [open, setOpen] = useState(false);
  const errorId = useId();
  const [start, setStart] = useState<Ymd | null>(from);
  const [end, setEnd] = useState<Ymd | null>(to);
  const [hover, setHover] = useState<Ymd | null>(null);
  // 1 tháng → mở ngay tháng của ngày bắt đầu; 2 tháng → ngày kết thúc nằm ở tháng bên phải.
  const viewFor = (anchor: Ymd) => (months === 1 ? monthOf(anchor) : leftMonthFor(anchor));
  const [view, setView] = useState(() => (months === 1 ? monthOf(from) : leftMonthFor(to)));
  const ref = useRef<HTMLDivElement>(null);

  const reset = () => {
    setStart(from);
    setEnd(to);
    setHover(null);
    setView(months === 1 ? monthOf(from) : leftMonthFor(to));
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const pick = (d: Ymd) => {
    if (!start || end) { setStart(d); setEnd(null); return; }
    if (d < start) { setEnd(start); setStart(d); } else setEnd(d);
  };
  const shift = (n: number) => setView((v) => {
    const i = v.y * 12 + v.m + n;
    return { y: Math.floor(i / 12), m: ((i % 12) + 12) % 12 };
  });
  // Tháng đang hiện bên trái đã là tháng của mốc nhỏ nhất (hoặc sớm hơn) → khoá nút lùi tháng.
  const atMinMonth = view.y * 12 + view.m <= Number(min.slice(0, 4)) * 12 + Number(min.slice(5, 7)) - 1;
  const second = view.m === 11 ? { y: view.y + 1, m: 0 } : { y: view.y, m: view.m + 1 };
  const typed = (which: "start" | "end", v: string) => {
    if (which === "start") setStart(v || null); else setEnd(v || null);
    if (isYmd(v)) setView(which === "end" ? viewFor(v) : monthOf(v));
  };

  const valid = !!start && !!end && isYmd(start) && isYmd(end) && start <= end && start >= min && end <= max;
  // Gõ tay "Từ ngày" sau "Đến ngày" → không cho áp dụng, báo ngay tại ô (lịch tự đảo 2 đầu nên chỉ gặp khi gõ).
  const reversed = !!start && !!end && isYmd(start) && isYmd(end) && start > end;
  const tooLong = valid && maxDays != null && daysBetween(start!, end!) > maxDays;
  const inputClass = cn(
    "mt-0.5 block h-9 w-[150px] rounded-md border px-2 text-[13px] tabular-nums text-slate-800 outline-none focus:ring-2",
    reversed ? "border-red-400 focus:border-red-500 focus:ring-red-500/15" : "border-slate-200 focus:border-blue-500 focus:ring-blue-500/15",
  );
  const summary: ReactNode = valid
    ? <>{fmtVnDate(start!)} → {fmtVnDate(end!)} · {t("soNgay", { n: daysBetween(start!, end!) })}</>
    : start && !end ? t("chonNgayKetThuc") : t("chonNgayBatDau");

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => { if (!open) reset(); setOpen((o) => !o); }}
        className={cn(
          "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-[12px] font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40",
          active ? "border-slate-800 bg-slate-800 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
        )}
      >
        <CalendarDays size={14} aria-hidden className="shrink-0" />
        {fmtVnDate(from)} – {fmtVnDate(to)}
      </button>
      {open && (
        <div role="dialog" aria-label={label ?? t("khoangThoiGian")}
          className="absolute left-0 top-full z-50 mt-1.5 flex max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_16px_40px_-12px_rgba(15,23,42,0.35)] sm:flex-row">
          {shortcuts.length > 0 && (
            <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-slate-100 p-2 sm:w-[140px] sm:flex-col sm:border-b-0 sm:border-r">
              {shortcuts.map((s) => (
                <button key={s.label} type="button" onClick={() => { s.onPick(); setOpen(false); }}
                  className={cn("shrink-0 rounded-md px-2.5 py-1.5 text-left text-[12px] font-medium transition-colors",
                    s.active ? "bg-blue-50 text-blue-700" : "text-slate-600 hover:bg-slate-100")}>
                  {s.label}
                </button>
              ))}
            </div>
          )}
          <div className="p-4">
            <div className="mb-3 flex flex-wrap items-end gap-2">
              <label className="text-[11px] font-medium text-slate-500">
                {t("tuNgay")}
                <input type="date" min={min} max={max} value={start ?? ""} onChange={(e) => typed("start", e.target.value)}
                  aria-invalid={reversed || undefined} className={inputClass} />
              </label>
              <span className="pb-2 text-slate-400">→</span>
              <label className="text-[11px] font-medium text-slate-500">
                {t("denNgay")}
                <input type="date" min={min} max={max} value={end ?? ""} onChange={(e) => typed("end", e.target.value)}
                  aria-invalid={reversed || undefined} aria-describedby={reversed ? errorId : undefined} className={inputClass} />
              </label>
            </div>
            <div className="relative flex flex-col gap-4 md:flex-row md:gap-6">
              <button type="button" aria-label={t("thangTruoc")} disabled={atMinMonth} onClick={() => shift(-1)} className="absolute left-0 top-0 rounded-md p-1 text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"><ChevronLeft size={16} /></button>
              <button type="button" aria-label={t("thangSau")} onClick={() => shift(1)} className="absolute right-0 top-0 rounded-md p-1 text-slate-500 hover:bg-slate-100"><ChevronRight size={16} /></button>
              <MonthGrid {...view} start={start} end={end} hover={hover} min={min} max={max} onPick={pick} onHover={setHover} />
              {months === 2 && (
                <div className="hidden md:block">
                  <MonthGrid {...second} start={start} end={end} hover={hover} min={min} max={max} onPick={pick} onHover={setHover} />
                </div>
              )}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
              <span id={errorId} className={cn("text-[12px]", tooLong || reversed ? "font-medium text-red-700" : "text-slate-500")} role={tooLong || reversed ? "alert" : undefined}>
                {reversed ? (reversedMessage ?? t("tuNgayPhaiTruoc")) : tooLong ? t("khoangToiDa", { n: maxDays }) : summary}
              </span>
              <div className="ml-auto flex gap-2">
                <button type="button" onClick={() => setOpen(false)} className="h-8 rounded-md px-3 text-[12px] font-medium text-slate-600 hover:bg-slate-100">{t("huy")}</button>
                <button type="button" disabled={!valid || tooLong}
                  onClick={() => { onApply(start!, end!); setOpen(false); }}
                  className="h-8 rounded-md bg-blue-600 px-3 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
                  {t("apDung")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
