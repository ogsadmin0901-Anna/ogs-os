import type { CommerceLocale } from "@/lib/commerce/commerce-i18n";

// Ngôn ngữ của trang 04 Commerce (OGS-80) = ngôn ngữ chung của app (OGS-73, next-intl getLocale / useLocale). THUẦN.

export function parseCommerceLocale(v: string | null | undefined): CommerceLocale {
  return v === "en" ? "en" : "vi";
}
