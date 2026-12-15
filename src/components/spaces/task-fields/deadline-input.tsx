"use client";

import { useState } from "react";
import { toast } from "sonner";
import { duePatchOf, sameDue, type DuePatch, type DueValue } from "@/lib/work-item-deadline-model";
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

  const base = "min-w-0 rounded-md border border-slate-200 bg-white px-2 text-slate-700 focus:border-blue-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60";
  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-1.5 ${className}`} data-deadline-input>
      <input type="date" value={draft.date} disabled={disabled} aria-label={t("ngayHan")}
        onChange={(e) => void commit({ date: e.target.value, time: e.target.value ? draft.time : "" })}
        className={`${base} min-w-[128px] flex-1 ${inputClassName}`} />
      <input type="time" value={draft.time} disabled={disabled || !draft.date} aria-label={t("gioHan")}
        title={t("deTrongGio")} placeholder="--:--"
        onChange={(e) => setDraft((d) => ({ ...d, time: e.target.value }))}
        onBlur={(e) => void commit({ ...draft, time: e.target.value })}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        className={`${base} w-[104px] shrink-0 ${inputClassName}`} />
    </div>
  );
}
