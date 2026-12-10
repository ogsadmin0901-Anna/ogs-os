"use client";

import { createContext, useContext, type ReactNode } from "react";
import { bizMessages, type BizLocale, type BizMessages } from "@/lib/ceo/goal-business-i18n";

// Ngôn ngữ của phần "Mục tiêu kinh doanh" (OGS-78) phía client: trang server đọc ngôn ngữ chung (OGS-73, getLocale) rồi bọc
// provider này. Nút VI | EN chung nằm ở menu người dùng / Hồ sơ cá nhân.

const BizLocaleContext = createContext<BizLocale>("vi");

export function BizLocaleProvider({ locale, children }: { locale: BizLocale; children: ReactNode }) {
  return <BizLocaleContext.Provider value={locale}>{children}</BizLocaleContext.Provider>;
}

export function useBizT(): { t: BizMessages; locale: BizLocale } {
  const locale = useContext(BizLocaleContext);
  return { t: bizMessages(locale), locale };
}
