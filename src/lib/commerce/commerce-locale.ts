import type { CommerceLocale } from "@/lib/commerce/commerce-i18n";

// Nút VI | EN tạm của trang 04 Commerce (OGS-80) — lưu lựa chọn ở cookie để máy chủ dựng đúng ngôn ngữ. THUẦN.
// Khi OGS-73 (song ngữ chung) gộp: bỏ cookie riêng này, đọc ngôn ngữ chung của app.

export const COMMERCE_LOCALE_COOKIE = "ogs_commerce_locale";

export function parseCommerceLocale(v: string | null | undefined): CommerceLocale {
  return v === "en" ? "en" : "vi";
}
