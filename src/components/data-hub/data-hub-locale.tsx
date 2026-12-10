"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { dt, type DataHubLocale, type DataHubMsgKey } from "@/lib/data-hub/data-hub-i18n";

// Ngôn ngữ của trang 07 Data Hub (OGS-83): máy chủ đọc ngôn ngữ chung (OGS-73, getLocale) rồi truyền `locale` xuống; client dùng
// useDataHubT(). Nút VI | EN chung nằm ở menu người dùng / Hồ sơ cá nhân.

type T = (key: DataHubMsgKey, vars?: Readonly<Record<string, string | number>>) => string;

const Ctx = createContext<DataHubLocale>("vi");

export function DataHubLocaleProvider({ locale, children }: { locale: DataHubLocale; children: ReactNode }) {
  return <Ctx.Provider value={locale}>{children}</Ctx.Provider>;
}

export function useDataHubT(): { locale: DataHubLocale; t: T } {
  const locale = useContext(Ctx);
  return useMemo(() => ({ locale, t: (key, vars) => dt(key, vars, locale) }), [locale]);
}
