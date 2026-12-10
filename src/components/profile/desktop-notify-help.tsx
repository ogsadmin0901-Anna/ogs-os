"use client";

import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";

type BrowserKey = "chrome" | "edge" | "safari" | "firefox";

type StepKey =
  | "chromeStep1"
  | "chromeStep2"
  | "edgeStep1"
  | "edgeStep2"
  | "safariStep1"
  | "safariStep2"
  | "firefoxStep1"
  | "firefoxStep2"
  | "reloadStep";

/** Các bước bỏ chặn thông báo theo trình duyệt — khoá chữ trong messages (components.profile.desktopNotifyHelp). */
const BROWSERS: readonly { key: BrowserKey; name: string; steps: readonly StepKey[] }[] = [
  { key: "chrome", name: "Chrome", steps: ["chromeStep1", "chromeStep2", "reloadStep"] },
  { key: "edge", name: "Edge", steps: ["edgeStep1", "edgeStep2", "reloadStep"] },
  { key: "safari", name: "Safari (macOS)", steps: ["safariStep1", "safariStep2", "reloadStep"] },
  { key: "firefox", name: "Firefox", steps: ["firefoxStep1", "firefoxStep2", "reloadStep"] },
];

function detectBrowser(): BrowserKey | null {
  const ua = navigator.userAgent;
  if (/Edg\//.test(ua)) return "edge";
  if (/Firefox\//.test(ua)) return "firefox";
  if (/Chrome\//.test(ua)) return "chrome";
  if (/Safari\//.test(ua)) return "safari";
  return null;
}

const noopSubscribe = () => () => {};

/** How to un-block notifications in each browser — the current browser first and open. */
export function DesktopNotifyUnblockHelp() {
  const t = useTranslations("components.profile.desktopNotifyHelp");
  const current = useSyncExternalStore(noopSubscribe, detectBrowser, () => null);
  const ordered = current ? [...BROWSERS].sort((a, b) => Number(b.key === current) - Number(a.key === current)) : BROWSERS;

  return (
    <div className="rounded-lg border border-red-100 bg-red-50/50 p-3">
      <p className="text-[12px] font-medium text-red-700">
        {t("trinhDuyetDangChanThong")}
      </p>
      <div className="mt-2 space-y-1.5">
        {ordered.map((browser) => (
          <details
            key={browser.key}
            open={browser.key === current}
            className="group rounded-md border border-slate-200/70 bg-white open:shadow-sm"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-md px-3 py-2 text-[12px] font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30">
              <span>
                {browser.name}
                {browser.key === current && (
                  <span className="ml-2 rounded-full border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                    {t("trinhDuyetNay")}
                  </span>
                )}
              </span>
              <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className="text-slate-500 transition-transform group-open:rotate-180">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </summary>
            <ol className="list-decimal space-y-1 px-3 pb-3 pl-8 text-[12px] text-slate-600">
              {browser.steps.map((step) => (
                <li key={step}>{t(step)}</li>
              ))}
            </ol>
          </details>
        ))}
      </div>
    </div>
  );
}
