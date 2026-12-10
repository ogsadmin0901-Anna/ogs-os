import { useMemo } from "react";
import { useLocale } from "next-intl";
import { normalizeLocale, type AppLocale } from "@/i18n/locale";
import { bindFormat, type BoundFormat } from "@/lib/locale-format";

/** Ngôn ngữ giao diện đang dùng ("vi" | "en") — truyền vào các hàm định dạng cũ (formatVnd(x, locale)…). OGS-73. */
export function useAppLocale(): AppLocale {
  return normalizeLocale(useLocale());
}

/** Bộ định dạng ngày / số / tiền đã gắn ngôn ngữ giao diện (src/lib/locale-format.ts). */
export function useFormat(): BoundFormat {
  const locale = useAppLocale();
  return useMemo(() => bindFormat(locale), [locale]);
}
