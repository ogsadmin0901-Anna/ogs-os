"use client";

import { createContext, useContext, useMemo, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CHAT_LOCALE_COOKIE,
  CHAT_LOCALE_COOKIE_MAX_AGE,
  CHAT_LOCALES,
  chatTranslator,
  type ChatLocale,
  type ChatTranslator,
} from "@/lib/chat/chat-i18n";
import { cn } from "@/lib/utils";

// Ngôn ngữ của phần Chat mới (OGS-37) phía trình duyệt. Server đọc cookie `ogs_locale` ở layout (dashboard) rồi truyền vào đây —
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

/**
 * Nút VI | EN (tạm, tới khi OGS-73 có nút chung): ghi cookie `ogs_locale` rồi tải lại dữ liệu trang (router.refresh) — cùng cookie với
 * OGS-73, nên khi OGS-73 vào develop chỉ cần bỏ nút này.
 */
export function ChatLanguageSwitch({ className }: { className?: string }) {
  const { locale, t } = useChatLocale();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const pick = (next: ChatLocale) => {
    if (next === locale || pending) return;
    document.cookie = `${CHAT_LOCALE_COOKIE}=${next}; path=/; max-age=${CHAT_LOCALE_COOKIE_MAX_AGE}; samesite=lax`;
    startTransition(() => router.refresh());
  };
  return (
    <div role="group" aria-label={t("locale.label")} className={cn("inline-flex items-center rounded-md border border-slate-200 p-0.5", className)}>
      {CHAT_LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => pick(l)}
          aria-pressed={l === locale}
          disabled={pending}
          className={cn(
            "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase transition-colors",
            l === locale ? "bg-[#1E3A2B] text-white" : "text-slate-500 hover:bg-slate-100",
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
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
