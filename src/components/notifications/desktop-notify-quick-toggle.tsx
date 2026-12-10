"use client";

import { useContext } from "react";
import Link from "next/link";
import { Monitor } from "lucide-react";
import { RealtimeUserContext } from "@/hooks/use-realtime-events";
import { Switch } from "@/components/ui/switch";
import { useDesktopNotifySettings, useDesktopPermission, useEnableDesktopNotify } from "@/hooks/use-desktop-notify";
import { useTranslations } from "next-intl";

// Dòng "Thông báo trên máy" ở cuối hộp chuông: bật/tắt nhanh trên máy này mà không phải vào trang Hồ sơ
// (trước đây sau khi bấm "Bật" ở banner, banner biến mất và không còn chỗ dễ thấy để bật/tắt lại).
export function DesktopNotifyQuickToggle({ onNavigate }: { onNavigate?: () => void }) {
  const t = useTranslations("components.notifications.desktopNotifyQuickToggle");
  const userId = useContext(RealtimeUserContext);
  const permission = useDesktopPermission();
  const [settings, update] = useDesktopNotifySettings(userId);
  const enable = useEnableDesktopNotify(userId);

  if (!userId || permission === "unsupported") return null;

  const on = permission === "granted" && settings.enabled;
  const status =
    permission === "denied" ? t("trinhDuyetDangChan") : permission === "default" ? t("chuaBat") : on ? t("dangBat") : t("dangTat");

  function toggle() {
    if (permission === "default") void enable();
    else if (permission === "granted") update({ enabled: !settings.enabled });
  }

  return (
    <div className="flex items-center gap-3 border-t border-slate-100 bg-slate-50/60 px-4 py-2.5">
      <Monitor size={15} aria-hidden className="shrink-0 text-slate-500" />
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-medium text-slate-700">{t("thongBaoTrenMay")}</p>
        <p className="text-[11px] text-slate-500">
          {status} ·{" "}
          <Link href="/profile#thong-bao-tren-may" onClick={onNavigate} className="text-blue-600 hover:underline">
            {permission === "denied" ? t("cachBatLai") : t("tuyChinh")}
          </Link>
        </p>
      </div>
      {permission !== "denied" && <Switch checked={on} onChange={toggle} aria-label={t("batTatThongBaoTren")} />}
    </div>
  );
}
