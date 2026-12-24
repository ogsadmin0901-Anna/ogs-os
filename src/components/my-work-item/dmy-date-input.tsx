"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { dmyOf, maskDmyInput, parseDmy, parseHm } from "@/lib/my-work-item/my-work-item-model";
import { duePatchOf, sameDue, type DuePatch, type DueValue } from "@/lib/work-item-deadline-model";
import { cn } from "@/lib/utils";

// OGS-242: ô ngày dd/mm/yyyy của màn việc gọn — ô chữ (không dùng ô ngày gốc của trình duyệt, vì nó hiện mm/dd/yyyy theo máy). Gõ số tự
// chèn "/"; lưu khi rời ô / Enter; sai dạng → báo + trả về giá trị cũ. Chỉ dùng trên màn gọn (các màn khác giữ ô cũ).

const BASE =
  "h-11 min-w-0 rounded-md border border-slate-200 bg-white px-2.5 text-[14px] tabular-nums text-slate-700 placeholder:text-slate-400 focus:border-blue-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 sm:h-9 sm:text-[13px]";

/** 1 ô ngày: `value` = "YYYY-MM-DD" hoặc "" — onSave nhận "YYYY-MM-DD" / "" (xoá). */
export function DmyDateInput({ value, onSave, disabled = false, label, className }: {
  value: string;
  onSave: (ymd: string) => void;
  disabled?: boolean;
  label: string;
  className?: string;
}) {
  const t = useTranslations("components.myWorkItem.dateInput");
  const [draft, setDraft] = useState(dmyOf(value));
  const [synced, setSynced] = useState(value);
  if (synced !== value) {
    setSynced(value);
    setDraft(dmyOf(value));
  }
  function commit() {
    const ymd = parseDmy(draft);
    if (ymd === null) {
      toast.error(t("ngayKhongHopLe"));
      setDraft(dmyOf(value));
      return;
    }
    setDraft(dmyOf(ymd));
    if (ymd !== value) onSave(ymd);
  }
  return (
    <input type="text" inputMode="numeric" autoComplete="off" value={draft} disabled={disabled} aria-label={label}
      placeholder={t("dinhDang")} maxLength={10}
      onChange={(e) => setDraft(maskDmyInput(e.target.value))}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      className={cn(BASE, "w-[132px]", className)} data-dmy-input />
  );
}

/**
 * Ô Hạn = ngày dd/mm/yyyy + giờ HH:mm (như DeadlineInput — OGS-152: để trống giờ → hạn 23:59). Lưu khi rời ô; `onSave` trả false (lỗi)
 * → ô trả về giá trị đã lưu.
 */
export function DmyDeadlineInput({ value, onSave, disabled = false }: {
  value: DueValue;
  onSave: (patch: DuePatch, next: DueValue) => Promise<boolean>;
  disabled?: boolean;
}) {
  const t = useTranslations("components.myWorkItem.dateInput");
  const [date, setDate] = useState(dmyOf(value.date));
  const [time, setTime] = useState(value.time);
  const [synced, setSynced] = useState<DueValue>(value);
  if (!sameDue(synced, value)) {
    setSynced(value);
    setDate(dmyOf(value.date));
    setTime(value.time);
  }
  const reset = () => { setDate(dmyOf(value.date)); setTime(value.time); };

  async function commit(nextDate: string, nextTime: string) {
    const ymd = parseDmy(nextDate);
    const hm = parseHm(nextTime);
    if (ymd === null || hm === null) {
      toast.error(ymd === null ? t("ngayKhongHopLe") : t("gioKhongHopLe"));
      reset();
      return;
    }
    const next: DueValue = ymd ? { date: ymd, time: hm } : { date: "", time: "" };
    setDate(dmyOf(next.date));
    setTime(next.time);
    if (sameDue(next, value)) return;
    const patch = duePatchOf(next);
    if (!patch) { toast.error(t("ngayKhongHopLe")); reset(); return; }
    if (!(await onSave(patch, next))) reset();
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5" data-dmy-deadline>
      <input type="text" inputMode="numeric" autoComplete="off" value={date} disabled={disabled} aria-label={t("ngayHan")}
        placeholder={t("dinhDang")} maxLength={10}
        onChange={(e) => setDate(maskDmyInput(e.target.value))}
        onBlur={(e) => void commit(e.target.value, time)}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        className={cn(BASE, "w-[132px]")} data-dmy-input />
      <input type="text" inputMode="numeric" autoComplete="off" value={time} disabled={disabled || !date.trim()} aria-label={t("gioHan")}
        placeholder={t("dinhDangGio")} title={t("deTrongGio")} maxLength={5}
        onChange={(e) => setTime(e.target.value)}
        onBlur={(e) => void commit(date, e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        className={cn(BASE, "w-[84px]")} />
    </div>
  );
}
