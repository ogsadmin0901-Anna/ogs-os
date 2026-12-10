import "server-only";
import { getLocale } from "next-intl/server";
import { chatTranslator, normalizeChatLocale, type ChatLocale, type ChatTranslator } from "@/lib/chat/chat-i18n";

// Ngôn ngữ của phần Chat mới (OGS-37) = lựa chọn chung VI | EN của người dùng (OGS-73, next-intl getLocale: hồ sơ → cookie → VI).

export async function getChatLocale(): Promise<ChatLocale> {
  try {
    return normalizeChatLocale(await getLocale());
  } catch {
    // Ngoài request (script, test) → VI.
    return "vi";
  }
}

/** Bộ dịch theo ngôn ngữ của request — server action báo lỗi / server component. */
export async function getChatT(): Promise<ChatTranslator> {
  return chatTranslator(await getChatLocale());
}
