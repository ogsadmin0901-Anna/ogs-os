"use client";

// Phím tắt toàn app (OGS-74 — máy tính): "/" hoặc Ctrl/Cmd+K mở tìm, "C" tạo nhanh, "?" bảng phím tắt. Không bắt phím khi đang gõ
// trong ô nhập / ô soạn thảo, hay khi đang mở hộp thoại. ↑ ↓ Enter Esc của bảng do bảng tự xử lý (DataTable / SplitView).

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { SHORTCUT_HELP, isTypingTarget, shortcutAction } from "@/lib/app-shell/shell-ux-model";
import { OPEN_QUICK_CREATE_EVENT, OPEN_SEARCH_EVENT, OPEN_SHORTCUTS_EVENT, fireShellEvent } from "@/components/os/shell-events";

/** Đang có hộp thoại / menu mở (khung modal) → phím tắt nhường cho hộp đó. */
function modalOpen(): boolean {
  return !!document.querySelector('[aria-modal="true"], [role="menu"]');
}

export function KeyboardShortcuts() {
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const action = shortcutAction(e, isTypingTarget(document.activeElement as HTMLElement | null));
      if (!action || modalOpen()) return;
      e.preventDefault();
      if (action === "search") fireShellEvent(OPEN_SEARCH_EVENT);
      else if (action === "quick-create") fireShellEvent(OPEN_QUICK_CREATE_EVENT);
      else setHelp(true);
    };
    const onOpenHelp = () => setHelp(true);
    document.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_SHORTCUTS_EVENT, onOpenHelp);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_SHORTCUTS_EVENT, onOpenHelp);
    };
  }, []);

  return help ? <ShortcutHelpDialog onClose={() => setHelp(false)} /> : null;
}

function Kbd({ children }: { children: string }) {
  return (
    <kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded border border-[var(--os-line)] bg-[var(--os-input)] px-1.5 font-sans text-[12px] font-semibold text-[var(--os-ink)] shadow-[inset_0_-1px_0_rgba(0,0,0,0.08)]">
      {children}
    </kbd>
  );
}

function ShortcutHelpDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations("components.os.keyboardShortcuts");
  const ref = useFocusTrap<HTMLDivElement>({ active: true });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/30 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="shortcut-help-title" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <h2 id="shortcut-help-title" className="text-[16px] font-bold text-[var(--os-ink)]">
            {t("title")}
          </h2>
          <button type="button" onClick={onClose} aria-label={t("dong")} className="os-icon-btn -mr-2">
            <X size={18} aria-hidden />
          </button>
        </div>
        <ul className="mt-3 divide-y divide-[var(--os-line)]">
          {SHORTCUT_HELP.map((s) => (
            <li key={s.labelKey} className="flex items-center justify-between gap-4 py-2.5 text-[14px] text-slate-700">
              <span>{t(`help.${s.labelKey}`)}</span>
              <span className="flex shrink-0 items-center gap-1">
                {s.keys.map((k) => (
                  <Kbd key={k}>{k}</Kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[13px] text-[var(--os-muted-strong)]">{t("khongChayKhiGo")}</p>
      </div>
    </div>,
    document.body,
  );
}
