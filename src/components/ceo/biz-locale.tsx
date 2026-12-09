"use client";

import { createContext, useContext, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { BIZ_LOCALE_COOKIE, BIZ_LOCALES, bizMessages, type BizLocale, type BizMessages } from "@/lib/ceo/goal-business-i18n";
import { cn } from "@/lib/utils";

// Ngôn ngữ của phần "Mục tiêu kinh doanh" (OGS-78) phía client: trang server đọc cookie `ogs_locale` rồi bọc provider này.
// Khi gộp OGS-73: thay bằng provider i18n chung, bỏ BizLanguageSwitch.

const BizLocaleContext = createContext<BizLocale>("vi");

export function BizLocaleProvider({ locale, children }: { locale: BizLocale; children: ReactNode }) {
  return <BizLocaleContext.Provider value={locale}>{children}</BizLocaleContext.Provider>;
}

export function useBizT(): { t: BizMessages; locale: BizLocale } {
  const locale = useContext(BizLocaleContext);
  return { t: bizMessages(locale), locale };
}

/** Nút VI | EN (tạm, tới khi có nút chung của OGS-73): ghi cookie 1 năm rồi tải lại dữ liệu máy chủ. */
export function BizLanguageSwitch({ locale, label }: { locale: BizLocale; label: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  function choose(next: BizLocale) {
    if (next === locale) return;
    document.cookie = `${BIZ_LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    startTransition(() => router.refresh());
  }
  return (
    <div role="group" aria-label={label} className="inline-flex h-7 overflow-hidden rounded-md border border-[#E5EAE6] bg-white text-[11px] font-semibold">
      {BIZ_LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          disabled={pending}
          aria-pressed={l === locale}
          onClick={() => choose(l)}
          className={cn(
            "px-2.5 uppercase transition-colors disabled:opacity-60",
            l === locale ? "bg-[#1E3A2B] text-white" : "text-slate-600 hover:bg-[#F3F6F4]",
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
