"use client";

import { useContext, useState } from "react";
import { RealtimeUserContext } from "@/hooks/use-realtime-events";
import { useBannerSnoozed, useDesktopPermission, useEnableDesktopNotify } from "@/hooks/use-desktop-notify";
import { snoozeBanner } from "@/lib/desktop-notify-settings";
import { useTranslations } from "next-intl";

/**
 * App-shell strip inviting the user to allow OS notifications. Shown only while
 * the browser has not been asked yet (permission "default") and the user has
 * not put it off in the last 7 days ("Để sau"). "Bật" asks the browser right
 * from the click (browsers ignore permission prompts without a gesture).
 */
export function DesktopNotifyBanner() {
  const t = useTranslations("components.notifications.desktopNotifyBanner");
  const userId = useContext(RealtimeUserContext);
  const permission = useDesktopPermission();
  const snoozed = useBannerSnoozed(userId);
  const enable = useEnableDesktopNotify(userId);
  const [asking, setAsking] = useState(false);

  if (!userId || permission !== "default" || snoozed) return null;

  async function onEnable() {
    setAsking(true);
    try {
      const result = await enable();
      // Prompt dismissed without a choice → don't nag again this week.
      if (result === "default" && userId) snoozeBanner(userId);
    } finally {
      setAsking(false);
    }
  }

  return (
    <section
      aria-labelledby="desktop-notify-banner-title"
      className="relative flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-blue-100 bg-gradient-to-r from-blue-50 via-white to-white px-4 py-2.5 md:px-8 motion-safe:animate-fade-in"
    >
      <span
        aria-hidden="true"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white shadow-[0_4px_12px_-4px_color-mix(in_oklab,var(--brand-600)_60%,transparent)]"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 01-3.46 0" />
        </svg>
      </span>
      <div className="min-w-0 flex-1">
        <h2 id="desktop-notify-banner-title" className="text-[13px] font-semibold text-slate-900">
          {t("batThongBaoDeKhong")}
        </h2>
        <p className="text-[12px] text-slate-600">
          {t("hienThongBaoTrenMay")}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => snoozeBanner(userId)}
          className="h-8 rounded-lg px-3 text-[12px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300"
        >
          {t("deSau")}
        </button>
        <button
          type="button"
          onClick={onEnable}
          disabled={asking}
          aria-busy={asking || undefined}
          className="h-8 rounded-lg bg-blue-600 px-4 text-[12px] font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-1 disabled:opacity-60"
        >
          {asking ? t("dangHoi") : t("bat")}
        </button>
      </div>
    </section>
  );
}
