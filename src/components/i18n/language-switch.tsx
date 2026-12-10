"use client";

import { useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { setMyLocale } from "@/actions/profile";
import { LOCALES, normalizeLocale, type AppLocale } from "@/i18n/locale";
import { actionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";

// Nút "VI | EN" (OGS-73): 2 lựa chọn, ngôn ngữ đang dùng được tô nổi. Bấm → lưu vào hồ sơ (User.locale + cookie) rồi tải lại
// dữ liệu trang (router.refresh) — áp ngay, không đăng xuất. Lưu lỗi → toast lỗi, giữ ngôn ngữ cũ (useOptimistic tự trả về).
// Dùng ở menu người dùng (đáy sidebar, cả menu ☰ mobile) và trang Hồ sơ cá nhân.

const LABEL: Record<AppLocale, string> = { vi: "VI", en: "EN" }; // i18n-ignore — mã ngôn ngữ, không dịch

export function LanguageSwitch({ tone = "light", className }: { tone?: "light" | "dark"; className?: string }) {
  const t = useTranslations("components.i18n.languageSwitch");
  const router = useRouter();
  const current = normalizeLocale(useLocale());
  const [shown, setShown] = useOptimistic<AppLocale, AppLocale>(current, (_, next) => next);
  const [pending, startTransition] = useTransition();

  function choose(next: AppLocale) {
    if (next === shown || pending) return;
    startTransition(async () => {
      setShown(next);
      try {
        await setMyLocale(next);
        router.refresh();
      } catch (err) {
        toast.error(actionErrorMessage(err, t("khongDoiDuocNgonNgu")));
      }
    });
  }

  return (
    <div
      role="radiogroup"
      aria-label={t("ngonNguGiaoDien")}
      aria-busy={pending || undefined}
      className={cn(
        "inline-flex shrink-0 items-center rounded-md p-0.5 text-[11px] font-semibold",
        tone === "dark" ? "bg-white/10" : "border border-slate-200 bg-slate-50",
        className,
      )}
    >
      {LOCALES.map((code, i) => {
        const on = code === shown;
        return (
          <span key={code} className="flex items-center">
            {i > 0 && <span aria-hidden className={cn("px-0.5", tone === "dark" ? "text-white/30" : "text-slate-300")}>|</span>}
            <button
              type="button"
              role="radio"
              aria-checked={on}
              title={code === "vi" ? t("tiengViet") : t("tiengAnh")}
              disabled={pending}
              onClick={() => choose(code)}
              className={cn(
                "h-6 min-w-8 rounded px-2 transition-colors disabled:cursor-wait",
                on
                  ? tone === "dark"
                    ? "bg-white text-[#1E3A2B]"
                    : "bg-[#1E3A2B] text-white shadow-sm"
                  : tone === "dark"
                    ? "text-white/70 hover:text-white"
                    : "text-slate-500 hover:text-slate-800",
              )}
            >
              {LABEL[code]}
            </button>
          </span>
        );
      })}
    </div>
  );
}
