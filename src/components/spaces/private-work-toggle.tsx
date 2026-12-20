"use client";

import { useId } from "react";
import { Lock } from "lucide-react";
import { useTranslations } from "next-intl";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

// Ô bật / tắt "Riêng tư" của việc (OGS-175) — form Tạo việc và panel chi tiết. Chỉ người tạo việc thấy ô này (nơi dùng tự kiểm).
// `assigneeBlocked` = đang bật mà người làm là người khác → báo lỗi ngay dưới ô (máy chủ cũng chặn: privateWriteError).

export function PrivateWorkToggle({
  checked,
  onChange,
  disabled,
  assigneeBlocked,
  className,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  assigneeBlocked?: boolean;
  className?: string;
}) {
  const t = useTranslations("components.spaces.privateWorkToggle");
  const labelId = useId();
  const hintId = useId();
  return (
    <div className={cn("space-y-1", className)} data-private-toggle>
      <div className="flex items-center gap-2.5">
        <Switch checked={checked} onChange={onChange} disabled={disabled} aria-labelledby={labelId} aria-describedby={hintId} />
        <span id={labelId} className="inline-flex items-center gap-1 text-[13px] font-semibold text-slate-700">
          <Lock size={13} aria-hidden className="text-slate-500" />
          {t("riengTu")}
        </span>
      </div>
      <p id={hintId} className="text-[12px] text-slate-500">
        {t("moTa")}
      </p>
      {assigneeBlocked && (
        <p role="alert" className="text-[12px] font-medium text-red-700">
          {t("tatTruocKhiGiao")}
        </p>
      )}
    </div>
  );
}

/** Khoá nhỏ cạnh tiêu đề việc Riêng tư (chỉ người tạo thấy được việc nên chỉ họ thấy khoá). */
export function PrivateWorkBadge({ className }: { className?: string }) {
  const t = useTranslations("components.spaces.privateWorkToggle");
  return (
    <span title={t("viecRiengTu")} aria-label={t("viecRiengTu")} role="img" className={cn("inline-flex shrink-0 text-slate-500", className)}>
      <Lock size={13} aria-hidden />
    </span>
  );
}
