"use client";

import { BTN_PRIMARY, BTN_SECONDARY } from "@/components/goals/goal-modal";
import { useTranslations } from "next-intl";

interface UnsavedBarProps {
  /** Số ô đã đổi (mọi vai trò). */
  changeCount: number;
  roleNames: string[];
  saving: boolean;
  onReset: () => void;
  onSave: () => void;
}

/** Thanh nháp dính đáy: "N thay đổi chưa lưu ở K vai trò: …" + Huỷ / Lưu thay đổi. */
export function UnsavedBar({ changeCount, roleNames, saving, onReset, onSave }: UnsavedBarProps) {
  const t = useTranslations("components.permissions.unsavedBar");
  if (roleNames.length === 0) return null;
  return (
    <div
      role="region"
      aria-label={t("thayDoiChuaLuu")}
      className="sticky bottom-3 z-30 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-amber-200 bg-amber-50/95 px-4 py-2.5 shadow-[0_8px_24px_-8px_rgba(15,23,42,0.25)] backdrop-blur-sm md:mr-16"
    >
      <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" aria-hidden />
      <p className="min-w-0 flex-1 text-[13px] text-amber-900">
        <span className="font-semibold">
          {t("thayDoiChuaLuuB", { changeCount })}
        </span>{t("oVaiTro", { length: roleNames.length, value: roleNames.join(", ") })}
      </p>
      <button type="button" onClick={onReset} disabled={saving} className={`${BTN_SECONDARY} h-8 text-[12px] hover:bg-amber-100`}>
        {t("huy")}
      </button>
      <button type="button" onClick={onSave} disabled={saving} className={`${BTN_PRIMARY} h-8 px-3 text-[12px]`}>
        {saving ? t("dangLuu") : t("luuThayDoi")}
      </button>
    </div>
  );
}
