import { useId } from "react";
import { useTranslations } from "next-intl";
import { LanguageSwitch } from "@/components/i18n/language-switch";

// Thẻ "Ngôn ngữ" ở Hồ sơ cá nhân (OGS-73) — cùng nút VI | EN với menu người dùng.
export function LanguageCard() {
  const t = useTranslations("components.profile.languageCard");
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`} className="rounded-xl border border-slate-200/60 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="text-[13px] font-semibold text-slate-800">{t("ngonNgu")}</h2>
          <p className="mt-0.5 text-[12px] text-slate-500">{t("ngonNguHienThi")}</p>
        </div>
        <LanguageSwitch />
      </div>
    </section>
  );
}
