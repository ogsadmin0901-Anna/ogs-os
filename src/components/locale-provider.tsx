"use client";

import { createContext, useContext, useCallback } from "react";
import { type TranslationKey, translations } from "@/lib/i18n";

interface LocaleContextType {
  t: (key: TranslationKey) => string;
}

const LocaleContext = createContext<LocaleContextType | null>(null);

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const t = useCallback((key: TranslationKey) => translations.en[key], []);

  return (
    <LocaleContext.Provider value={{ t }}>
      {children}
    </LocaleContext.Provider>
  );
}

export function useLocale() {
  const context = useContext(LocaleContext);
  if (!context) throw new Error("useLocale must be used within LocaleProvider");
  return context;
}
