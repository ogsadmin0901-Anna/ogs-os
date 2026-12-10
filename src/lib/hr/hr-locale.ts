import "server-only";
import { cookies } from "next/headers";
import { HR_LOCALE_COOKIE, normalizeHrLocale, type HrLocale } from "@/lib/hr/hr-i18n";

// Ngôn ngữ của request cho phần chữ mới của Nhân sự (OGS-89) — đọc cookie `ogs_locale` (cùng cookie OGS-73), mặc định VI.
export async function getHrLocale(): Promise<HrLocale> {
  try {
    return normalizeHrLocale((await cookies()).get(HR_LOCALE_COOKIE)?.value);
  } catch {
    return "vi";
  }
}
