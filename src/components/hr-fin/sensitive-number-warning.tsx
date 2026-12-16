"use client";

import { useTranslations } from "next-intl";
import { hasSensitiveNumber } from "@/lib/hr-fin/hr-fin-model";

/**
 * Cảnh báo vàng khi mô tả việc HR & FIN có dãy giống số tài khoản (9–16 chữ số) / CCCD (12 số) — OGS-148, spec mục 7. Chỉ cảnh báo,
 * vẫn cho lưu. Không có dãy nào → không vẽ gì.
 */
export function SensitiveNumberWarning({ text, className = "" }: { text: string | null | undefined; className?: string }) {
  const t = useTranslations("components.hrFin.sensitiveNumberWarning");
  if (!hasSensitiveNumber(text)) return null;
  return (
    <p role="status" className={`flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[12px] text-amber-800 ${className}`}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0" aria-hidden>
        <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4M12 17h.01" />
      </svg>
      <span>{t("canhBao")}</span>
    </p>
  );
}
