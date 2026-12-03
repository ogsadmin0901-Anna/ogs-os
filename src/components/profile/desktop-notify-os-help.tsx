"use client";

import { useSyncExternalStore } from "react";
import { ExternalLink } from "lucide-react";
import { detectBrowserName, detectOs, osNotificationSettingsUrl, osNotificationSteps } from "@/lib/desktop-notify-os";

const noopSubscribe = () => () => {};
const OS_LABEL = { mac: "macOS", windows: "Windows", other: "máy này" } as const;

/**
 * "Không thấy popup?" — trình duyệt đã cho phép nhưng hệ điều hành chưa cho trình duyệt hiện thông báo.
 * Một nút mở thẳng Cài đặt Thông báo của máy + 3 bước cho đúng hệ điều hành/trình duyệt đang dùng.
 * Snapshot của useSyncExternalStore phải là giá trị ổn định (chuỗi) — trả object mới mỗi lần = vòng render vô hạn.
 */
export function DesktopNotifyOsHelp() {
  const os = useSyncExternalStore(noopSubscribe, detectOs, () => null);
  const browser = useSyncExternalStore(noopSubscribe, detectBrowserName, () => null);
  const settingsUrl = useSyncExternalStore(noopSubscribe, osNotificationSettingsUrl, () => null);
  if (!os || !browser) return null;
  const steps = osNotificationSteps().steps;

  return (
    <div className="rounded-lg border border-amber-200/70 bg-amber-50/50 p-3">
      <p className="text-[12px] font-semibold text-slate-800">Có âm báo nhưng không thấy popup ngoài màn hình?</p>
      <p className="mt-0.5 text-[12px] text-slate-600">
        {OS_LABEL[os]} đang chưa cho {browser} hiện thông báo. Trang web không tự bật được chỗ này — bật một lần là xong:
      </p>
      {settingsUrl && (
        <a
          href={settingsUrl}
          className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-[12px] font-semibold text-white shadow-sm transition-colors hover:bg-slate-700 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-1"
        >
          <ExternalLink size={13} aria-hidden="true" />
          Mở Cài đặt Thông báo của {OS_LABEL[os]}
        </a>
      )}
      <ol className="mt-2 list-decimal space-y-0.5 pl-4 text-[12px] text-slate-600">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </div>
  );
}
