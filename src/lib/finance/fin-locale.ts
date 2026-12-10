import "server-only";
import { cookies } from "next/headers";
import { FIN_LOCALE_COOKIE, finMessages, toFinLocale, type FinLocale, type FinMessages } from "@/lib/finance/pnl-i18n";

// Ngôn ngữ của người xem cho phần Finance song ngữ (OGS-85): cookie `ogs_locale` (mặc định VI). Khi gộp OGS-73: đổi sang getAppLocale.

export async function getFinLocale(): Promise<FinLocale> {
  const store = await cookies();
  return toFinLocale(store.get(FIN_LOCALE_COOKIE)?.value);
}

export async function getFinMessages(): Promise<FinMessages> {
  return finMessages(await getFinLocale());
}
