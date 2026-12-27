"use client";

import { useId, useState, useTransition } from "react";
import { Moon, PanelTop, Sun, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { setMyUiTheme } from "@/actions/profile";
import { actionErrorMessage } from "@/lib/action-error";
import { UI_THEME_ATTR, UI_THEMES, type UiTheme } from "@/lib/ui-theme-model";
import { cn } from "@/lib/utils";

const ICON: Record<UiTheme, LucideIcon> = { light: Sun, dark: Moon, "green-top": PanelTop };
const LABEL_KEY = { light: "sang", dark: "toi", "green-top": "sangDauTrangXanh" } as const satisfies Record<UiTheme, string>;

/**
 * Thẻ "Theme" ở Hồ sơ cá nhân (OGS-184), cạnh thẻ Ngôn ngữ: 3 lựa chọn Sáng · Tối · Sáng, đầu trang xanh (OGS-293 đổi tên, giá trị lưu vẫn "green-top"), lựa chọn đang dùng được đánh dấu.
 * Bấm → đổi <html data-ui-theme> ngay (không tải lại trang) rồi lưu vào tài khoản; lưu lỗi → trả về theme cũ + báo lỗi ngắn.
 */
export function ThemeCard({ initial }: { initial: UiTheme }) {
  const t = useTranslations("components.profile.themeCard");
  const id = useId();
  const [current, setCurrent] = useState<UiTheme>(initial);
  const [pending, startTransition] = useTransition();

  function apply(theme: UiTheme) {
    document.documentElement.setAttribute(UI_THEME_ATTR, theme);
  }

  function choose(next: UiTheme) {
    if (next === current || pending) return;
    const prev = current;
    apply(next);
    setCurrent(next);
    startTransition(async () => {
      try {
        await setMyUiTheme(next);
      } catch (err) {
        apply(prev);
        setCurrent(prev);
        toast.error(actionErrorMessage(err, t("khongLuuDuocTheme")));
      }
    });
  }

  return (
    <section aria-labelledby={`${id}-title`} className="rounded-xl border border-slate-200/60 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="text-[13px] font-semibold text-slate-800">{t("theme")}</h2>
          <p className="mt-0.5 text-[12px] text-slate-500">{t("moTa")}</p>
        </div>
        <div
          role="radiogroup"
          aria-labelledby={`${id}-title`}
          aria-busy={pending || undefined}
          className="grid w-full grid-cols-3 gap-2 sm:w-auto"
        >
          {UI_THEMES.map((theme) => {
            const on = theme === current;
            const Icon = ICON[theme];
            return (
              <button
                key={theme}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={pending && !on}
                onClick={() => choose(theme)}
                className={cn(
                  "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-lg border px-2 py-1.5 text-center text-[13px] font-medium leading-tight transition-colors sm:flex-row sm:gap-1.5 sm:px-3 sm:py-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40 disabled:cursor-wait md:min-h-9",
                  on
                    ? "border-os-accent bg-os-accent-soft text-os-accent-ink"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900",
                )}
              >
                <Icon size={16} strokeWidth={1.75} aria-hidden />
                <span className="sm:whitespace-nowrap">{t(LABEL_KEY[theme])}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
