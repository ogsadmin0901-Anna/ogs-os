import vi from "./messages/vi.json";
import en from "./messages/en.json";

// Chữ song ngữ VI / EN của phần Chat mới (OGS-37: nhóm kênh, kênh dự án, kênh ngoài, mã việc). THUẦN — dùng chung server (action báo
// lỗi theo ngôn ngữ) + client (useChatT). Test: chat-i18n.test.ts (khoá vi ↔ en khớp, mọi khoá code dùng đều có).
// Bộ chữ chung OGS-73 (messages/*.json + next-intl) CHƯA vào develop khi làm việc này → dùng bộ chữ riêng cùng dạng cây
// `chatChannels.*` và cùng cookie ngôn ngữ `ogs_locale` (như Company Hub — OGS-34). Khi OGS-73 vào develop: chép cây `chatChannels`
// vào messages/vi.json / en.json, đổi chatTranslator → useTranslations / getTranslations("chatChannels"), getChatLocale → getAppLocale,
// bỏ ChatLanguageSwitch.

export const CHAT_LOCALES = ["vi", "en"] as const;
export type ChatLocale = (typeof CHAT_LOCALES)[number];

/** Cookie ngôn ngữ — trùng tên với OGS-73 (src/i18n/locale.ts LOCALE_COOKIE) và Company Hub. */
export const CHAT_LOCALE_COOKIE = "ogs_locale";
export const CHAT_LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function normalizeChatLocale(value: unknown): ChatLocale {
  return value === "en" ? "en" : "vi";
}

type Tree = { [key: string]: string | Tree };

export const CHAT_MESSAGES: Record<ChatLocale, Tree> = {
  vi: (vi as Tree).chatChannels as Tree,
  en: (en as Tree).chatChannels as Tree,
};

function lookup(tree: Tree, key: string): string | null {
  let node: string | Tree | undefined = tree;
  for (const part of key.split(".")) {
    if (!node || typeof node === "string") return null;
    node = node[part];
  }
  return typeof node === "string" ? node : null;
}

export type ChatTranslator = (key: string, vars?: Record<string, string | number>) => string;

/** Bộ dịch: khoá "a.b" trong cây chatChannels; thiếu ở EN → bản VI; thiếu cả hai → trả khoá. `{tên}` thay bằng vars. */
export function chatTranslator(locale: ChatLocale): ChatTranslator {
  const primary = CHAT_MESSAGES[locale];
  return (key, vars) => {
    const raw = lookup(primary, key) ?? lookup(CHAT_MESSAGES.vi, key) ?? key;
    if (!vars) return raw;
    return raw.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
  };
}

/** Mọi khoá dạng "a.b.c" (test so khoá vi ↔ en). */
export function flattenChatKeys(tree: Tree = CHAT_MESSAGES.vi, prefix = ""): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out.push(path);
    else out.push(...flattenChatKeys(v, path));
  }
  return out;
}
