"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { ct, type CommerceLocale, type CommerceMsgKey } from "@/lib/commerce/commerce-i18n";

// Ngôn ngữ của trang 04 Commerce (OGS-80): máy chủ đọc ngôn ngữ chung (OGS-73, getLocale) rồi truyền `locale` xuống; client dùng
// useCommerceT(). Nút VI | EN chung nằm ở menu người dùng / Hồ sơ cá nhân.

type T = (key: CommerceMsgKey, vars?: Readonly<Record<string, string | number>>) => string;

const Ctx = createContext<CommerceLocale>("vi");

export function CommerceLocaleProvider({ locale, children }: { locale: CommerceLocale; children: ReactNode }) {
  return <Ctx.Provider value={locale}>{children}</Ctx.Provider>;
}

export function useCommerceT(): { locale: CommerceLocale; t: T } {
  const locale = useContext(Ctx);
  return useMemo(() => ({ locale, t: (key, vars) => ct(key, vars, locale) }), [locale]);
}
