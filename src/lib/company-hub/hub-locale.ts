import "server-only";
import { getLocale } from "next-intl/server";
import { normalizeHubLocale, type HubLocale, type HubTranslator } from "@/lib/company-hub/hub-i18n";
import { hubAppTranslator } from "@/lib/company-hub/hub-i18n-app";

// Ngôn ngữ của người xem cho Company Hub = lựa chọn chung VI | EN của người dùng (OGS-73, next-intl getLocale: hồ sơ → cookie → VI).
// Chạy ngoài request (không có ngữ cảnh next-intl) → VI.

export async function getHubLocale(): Promise<HubLocale> {
  try {
    return normalizeHubLocale(await getLocale());
  } catch {
    return "vi";
  }
}

export async function getHubT(): Promise<{ locale: HubLocale; t: HubTranslator }> {
  const locale = await getHubLocale();
  return { locale, t: hubAppTranslator(locale) };
}
