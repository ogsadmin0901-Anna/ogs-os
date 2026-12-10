import "server-only";
import { cookies } from "next/headers";
import { HUB_LOCALE_COOKIE, hubTranslator, normalizeHubLocale, type HubLocale, type HubTranslator } from "@/lib/company-hub/hub-i18n";

// Ngôn ngữ của request (server component / server action) cho Company Hub — đọc cookie `ogs_locale` (cùng cookie OGS-73), mặc định VI.

export async function getHubLocale(): Promise<HubLocale> {
  try {
    return normalizeHubLocale((await cookies()).get(HUB_LOCALE_COOKIE)?.value);
  } catch {
    return "vi";
  }
}

export async function getHubT(): Promise<{ locale: HubLocale; t: HubTranslator }> {
  const locale = await getHubLocale();
  return { locale, t: hubTranslator(locale) };
}
