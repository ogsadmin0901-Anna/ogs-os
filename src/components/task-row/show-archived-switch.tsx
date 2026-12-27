"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

// OGS-306 — công tắc "Hiện việc đã lưu trữ" của các danh sách việc (Lưu trữ riêng từng người — OGS-270). Mặc định tắt: ẩn việc người xem đã lưu
// trữ; bật → hiện lại, thao tác Lưu trữ của dòng thành "Bỏ lưu trữ".

export function ShowArchivedSwitch({ checked, onChange, className }: { checked: boolean; onChange: (next: boolean) => void; className?: string }) {
  const t = useTranslations("components.taskRow");
  const id = useId();
  return (
    <label className={cn("inline-flex min-h-9 cursor-pointer items-center gap-2 text-[13px] text-os-ink", className)} data-show-archived>
      <Switch checked={checked} onChange={onChange} aria-labelledby={id} />
      <span id={id}>{t("hienDaLuuTru")}</span>
    </label>
  );
}
