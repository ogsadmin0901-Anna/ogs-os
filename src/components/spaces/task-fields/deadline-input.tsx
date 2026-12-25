"use client";

import { useState } from "react";
import { toast } from "sonner";
import { duePatchOf, sameDue, type DuePatch, type DueValue } from "@/lib/work-item-deadline-model";
import { dmyOf } from "@/lib/my-work-item/my-work-item-model";
import { useTranslations } from "next-intl";

/**
 * Ô Hạn = ngày + giờ (OGS-152) — dùng chung chi tiết việc, Việc của tôi, Lịch. Ngày lưu ngay khi chọn; giờ lưu khi rời ô. Để trống giờ
 * → hạn tính 23:59 (chỉ hiện ngày). Chưa có ngày thì khoá ô giờ. Ô gốc của trình duyệt → chạm được trên điện thoại.
 * `value` là giá trị đã lưu (đổi từ ngoài — vd tải lại — thì ô theo); `onSave` nhận patch cho updateWorkItem, lỗi → ô trả về cũ.
 */
export function DeadlineInput({ value, onSave, disabled = false, className = "", inputClassName = "h-9 text-[13px]" }: {
  value: DueValue;
  onSave: (patch: DuePatch, next: DueValue) => Promise<boolean | void> | boolean | void;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
}) {
  const t = useTranslations("components.spaces.taskFields.deadlineInput");
  const [draft, setDraft] = useState<DueValue>(value);
  const [saved, setSaved] = useState<DueValue>(value);
  // Giá trị từ ngoài đổi (lưu ở màn khác / tải lại) → ô theo giá trị mới (mẫu "adjust state on prop change" của React).
  const [prevValue, setPrevValue] = useState<DueValue>(value);
  if (!sameDue(prevValue, value)) {
    setPrevValue(value);
    setSaved(value);
    setDraft(value);
  }

  async function commit(next: DueValue) {
    const normalized = next.date ? next : { date: "", time: "" };
    setDraft(normalized);
    if (sameDue(normalized, saved)) return;
    const patch = duePatchOf(normalized);
    if (!patch) { toast.error(t("hanKhongHopLe")); setDraft(saved); return; }
    const prev = saved;
    setSaved(normalized);
    const ok = await onSave(patch, normalized);
    if (ok === false) { setSaved(prev); setDraft(prev); }
  }

  // OGS-262: điện thoại chữ 16px cho cả ô ngày lẫn ô giờ (bằng lớp dd/mm/yyyy; dưới 16px iPhone tự phóng to khi chạm) — thắng text-[..]
  // của inputClassName vì biến thể max-md được xếp sau.
  const base = "min-w-0 rounded-md border border-slate-200 bg-white px-2 text-slate-700 focus:border-blue-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 max-md:text-[16px]";
  // OGS-262: điện thoại — ô ngày gốc hiện theo ngôn ngữ máy ("13 Dec 2026" trên iPhone tiếng Anh) → chữ của ô trong suốt, lớp chữ tự vẽ
  // dd/mm/yyyy đè lên (không nhận chạm — chạm vẫn mở bộ chọn ngày của máy). Máy tính (≥ md) giữ ô gốc như cũ.
  // os-date-input + w-full + min-w-0: Safari iOS không cho ô ngày tràn khung (OGS-228 / OGS-261).
  const shown = dmyOf(draft.date);
  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-1.5 ${className}`} data-deadline-input>
      <div className="relative min-w-[128px] flex-1">
        <input type="date" value={draft.date} disabled={disabled} aria-label={t("ngayHan")}
          onChange={(e) => void commit({ date: e.target.value, time: e.target.value ? draft.time : "" })}
          className={`${base} os-date-input w-full max-md:text-transparent max-md:[&::-webkit-date-and-time-value]:text-transparent max-md:[&::-webkit-datetime-edit]:text-transparent ${inputClassName}`} />
        <span aria-hidden data-deadline-dmy
          className={`pointer-events-none absolute inset-y-0 left-0 right-0 flex items-center truncate px-[9px] text-[16px] tabular-nums md:hidden ${shown ? "text-slate-700" : "text-slate-400"} ${disabled ? "opacity-60" : ""}`}>
          {shown || t("dinhDang")}
        </span>
      </div>
      <input type="time" value={draft.time} disabled={disabled || !draft.date} aria-label={t("gioHan")}
        title={t("deTrongGio")} placeholder="--:--"
        onChange={(e) => setDraft((d) => ({ ...d, time: e.target.value }))}
        onBlur={(e) => void commit({ ...draft, time: e.target.value })}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        className={`${base} w-[104px] shrink-0 ${inputClassName}`} />
    </div>
  );
}
