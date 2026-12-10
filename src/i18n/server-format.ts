import { getLocale } from "next-intl/server";
import { normalizeLocale, type AppLocale } from "@/i18n/locale";
import { bindFormat, type BoundFormat } from "@/lib/locale-format";

/** Ngôn ngữ giao diện ở server component / server action (OGS-73). */
export async function getAppLocaleCode(): Promise<AppLocale> {
  return normalizeLocale(await getLocale());
}

/** Bộ định dạng ngày / số / tiền đã gắn ngôn ngữ giao diện, dùng ở server component. */
export async function getFormat(): Promise<BoundFormat> {
  return bindFormat(await getAppLocaleCode());
}
