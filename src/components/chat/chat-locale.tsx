"use client";

import { createContext, useContext, useMemo } from "react";
import {
  chatTranslator,
  type ChatLocale,
  type ChatTranslator,
} from "@/lib/chat/chat-i18n";

// Ngôn ngữ của phần Chat mới (OGS-37) phía trình duyệt. Server đọc ngôn ngữ chung (OGS-73) ở layout (dashboard) rồi truyền vào đây —
// không đọc document.cookie khi render (server và trình duyệt phải ra cùng chữ). Không có provider → VI.

interface ChatLocaleValue {
  locale: ChatLocale;
  t: ChatTranslator;
}

const ChatLocaleContext = createContext<ChatLocaleValue | null>(null);
const FALLBACK: ChatLocaleValue = { locale: "vi", t: chatTranslator("vi") };

export function ChatLocaleProvider({ locale, children }: { locale: ChatLocale; children: React.ReactNode }) {
  const value = useMemo(() => ({ locale, t: chatTranslator(locale) }), [locale]);
  return <ChatLocaleContext.Provider value={value}>{children}</ChatLocaleContext.Provider>;
}

export function useChatLocale(): ChatLocaleValue {
  return useContext(ChatLocaleContext) ?? FALLBACK;
}

/** Bộ dịch cây chatChannels.* theo ngôn ngữ đang chọn. */
export function useChatT(): ChatTranslator {
  return useChatLocale().t;
}

// ---------- Mã space có thật (nhận mã việc trong tin) ----------

const IssueKeysContext = createContext<ReadonlySet<string>>(new Set());

export function ChatIssueKeysProvider({ keys, children }: { keys: readonly string[]; children: React.ReactNode }) {
  const value = useMemo(() => new Set(keys), [keys]);
  return <IssueKeysContext.Provider value={value}>{children}</IssueKeysContext.Provider>;
}

/** Mã space có thật (chữ hoa) — chat-format chỉ biến "<MÃ>-<số>" thành link khi mã nằm trong đây (TASK luôn nhận). */
export function useChatIssueKeys(): ReadonlySet<string> {
  return useContext(IssueKeysContext);
}
