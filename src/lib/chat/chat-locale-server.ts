import "server-only";
import { cookies } from "next/headers";
import { CHAT_LOCALE_COOKIE, chatTranslator, normalizeChatLocale, type ChatLocale, type ChatTranslator } from "@/lib/chat/chat-i18n";

// Ngôn ngữ của request (OGS-37) — cookie `ogs_locale` (chung với OGS-73 / Company Hub), không có → VI.

export async function getChatLocale(): Promise<ChatLocale> {
  try {
    return normalizeChatLocale((await cookies()).get(CHAT_LOCALE_COOKIE)?.value);
  } catch {
    // Ngoài request (script, test) → VI.
    return "vi";
  }
}

/** Bộ dịch theo ngôn ngữ của request — server action báo lỗi / server component. */
export async function getChatT(): Promise<ChatTranslator> {
  return chatTranslator(await getChatLocale());
}
