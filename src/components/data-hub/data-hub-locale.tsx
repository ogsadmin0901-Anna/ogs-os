"use client";

import { createContext, useContext, useMemo, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { DATA_HUB_LOCALE_COOKIE, dt, type DataHubLocale, type DataHubMsgKey } from "@/lib/data-hub/data-hub-i18n";
import { cn } from "@/lib/utils";

// Ngôn ngữ của trang 07 Data Hub (OGS-83): máy chủ đọc cookie rồi truyền `locale` xuống; client dùng useDataHubT().
// Nút VI | EN là nút TẠM (như Commerce OGS-80) — khi bộ song ngữ chung (OGS-73) gộp, thay bằng ngôn ngữ chung của app.

type T = (key: DataHubMsgKey, vars?: Readonly<Record<string, string | number>>) => string;

const Ctx = createContext<DataHubLocale>("vi");

export function DataHubLocaleProvider({ locale, children }: { locale: DataHubLocale; children: ReactNode }) {
  return <Ctx.Provider value={locale}>{children}</Ctx.Provider>;
}

export function useDataHubT(): { locale: DataHubLocale; t: T } {
  const locale = useContext(Ctx);
  return useMemo(() => ({ locale, t: (key, vars) => dt(key, vars, locale) }), [locale]);
}

/** Nút VI | EN tạm: lưu cookie 1 năm rồi tải lại dữ liệu máy chủ. */
export function DataHubLocaleToggle() {
  const { locale, t } = useDataHubT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const choose = (next: DataHubLocale) => {
    if (next === locale) return;
    document.cookie = `${DATA_HUB_LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    startTransition(() => router.refresh());
  };
  return (
    <div
      role="group"
      aria-label={t("lang.label")}
      aria-busy={pending || undefined}
      className="inline-flex h-7 shrink-0 overflow-hidden rounded-md border border-[#E5EAE6] bg-white text-[11px] font-semibold"
    >
      {(["vi", "en"] as const).map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={l === locale}
          onClick={() => choose(l)}
          className={cn("px-2.5 transition-colors", l === locale ? "bg-[#1E3A2B] text-white" : "text-slate-600 hover:bg-slate-50")}
        >
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
