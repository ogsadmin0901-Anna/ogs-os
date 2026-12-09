"use client";

import { createContext, useContext, useMemo, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ct, type CommerceLocale, type CommerceMsgKey } from "@/lib/commerce/commerce-i18n";
import { COMMERCE_LOCALE_COOKIE } from "@/lib/commerce/commerce-locale";
import { cn } from "@/lib/utils";

// Ngôn ngữ của trang 04 Commerce (OGS-80): máy chủ đọc cookie rồi truyền `locale` xuống; client dùng useCommerceT().
// Nút VI | EN là nút TẠM (như Hub) — khi OGS-73 gộp, thay bằng ngôn ngữ chung của app và bỏ cookie riêng.

type T = (key: CommerceMsgKey, vars?: Readonly<Record<string, string | number>>) => string;

const Ctx = createContext<CommerceLocale>("vi");

export function CommerceLocaleProvider({ locale, children }: { locale: CommerceLocale; children: ReactNode }) {
  return <Ctx.Provider value={locale}>{children}</Ctx.Provider>;
}

export function useCommerceT(): { locale: CommerceLocale; t: T } {
  const locale = useContext(Ctx);
  return useMemo(() => ({ locale, t: (key, vars) => ct(key, vars, locale) }), [locale]);
}

/** Nút VI | EN tạm: lưu cookie 1 năm rồi tải lại dữ liệu máy chủ. */
export function CommerceLocaleToggle() {
  const { locale, t } = useCommerceT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const choose = (next: CommerceLocale) => {
    if (next === locale) return;
    document.cookie = `${COMMERCE_LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    startTransition(() => router.refresh());
  };
  return (
    <div role="group" aria-label={t("lang.label")} aria-busy={pending || undefined} className="inline-flex h-7 overflow-hidden rounded-md border border-[#E5EAE6] bg-white text-[11px] font-semibold">
      {(["vi", "en"] as const).map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={l === locale}
          onClick={() => choose(l)}
          className={cn("px-2.5 transition-colors", l === locale ? "bg-[#1E3A2B] text-white" : "text-slate-600 hover:bg-slate-50")}
        >
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
