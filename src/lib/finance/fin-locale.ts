import "server-only";
import { getLocale } from "next-intl/server";
import { finMessages, toFinLocale, type FinLocale, type FinMessages } from "@/lib/finance/pnl-i18n";

// Ngôn ngữ của người xem cho phần Finance song ngữ (OGS-85) = lựa chọn chung VI | EN của người dùng (OGS-73, next-intl getLocale).
// Chạy ngoài request (không có ngữ cảnh next-intl) → VI.

export async function getFinLocale(): Promise<FinLocale> {
  try {
    return toFinLocale(await getLocale());
  } catch {
    return "vi";
  }
}

export async function getFinMessages(): Promise<FinMessages> {
  return finMessages(await getFinLocale());
}
