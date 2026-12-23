"use client";

import { useTranslations } from "next-intl";
import { CANCEL_REASON_MAX } from "@/lib/crm/client-status-model";

// OGS-169 — ô "Lý do hủy" của các form màn cũ khi chọn trạng thái hồ sơ Cancel (Đã hủy): form hồ sơ, popup Sửa thông tin, thẻ khách,
// form Thêm khách. Chỉ hiện khi chọn Cancel (legacyFormCancelReason); bắt buộc khi khách chưa ở Đã hủy — server kiểm lại (setCustomerStatus).

export function CancelReasonField({
  id,
  value,
  onChange,
  error,
  className,
  autoFocus,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  /** Lớp của ô nhập (theo kiểu form đang dùng). */
  className: string;
  autoFocus?: boolean;
}) {
  const t = useTranslations("components.crm.cancelReasonField");
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-[12px] font-medium text-slate-600">
        {t("lyDoHuy")} <span className="text-red-600" aria-hidden>*</span>
      </label>
      <textarea
        id={id}
        rows={2}
        value={value}
        maxLength={CANCEL_REASON_MAX}
        autoFocus={autoFocus}
        required
        placeholder={t("viDu")}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error || undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`${className} ${error ? "border-red-400" : ""}`}
      />
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-[12px] text-red-600">{error}</p>
      ) : (
        <p className="text-[12px] text-slate-500">{t("batBuocKhiChuyen")}</p>
      )}
    </div>
  );
}
