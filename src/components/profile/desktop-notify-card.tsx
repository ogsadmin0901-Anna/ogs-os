"use client";

import { useId, useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  sendTestDesktopNotification,
  useDesktopNotifySettings,
  useDesktopPermission,
  useEnableDesktopNotify,
} from "@/hooks/use-desktop-notify";
import type { DesktopPermission } from "@/lib/desktop-notify";
import type { DesktopNotifySettings } from "@/lib/desktop-notify-rules";
import { DesktopNotifyUnblockHelp } from "@/components/profile/desktop-notify-help";
import { DesktopNotifyOsHelp } from "@/components/profile/desktop-notify-os-help";
import { Switch } from "@/components/ui/switch";
import { useBranding } from "@/components/branding/branding-provider";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

type Status = "off" | "on" | "blocked" | "unsupported";

const STATUS = (t: Translate): Record<Status, { label: string; className: string; dot: string }> => ({
  off: { label: t("chuaBat"), className: "border-slate-200 bg-slate-50 text-slate-600", dot: "bg-slate-400" },
  on: { label: t("daBat"), className: "border-emerald-200 bg-emerald-50 text-emerald-700", dot: "bg-emerald-500" },
  blocked: { label: t("biChan"), className: "border-red-200 bg-red-50 text-red-700", dot: "bg-red-500" },
  unsupported: { label: t("khongHoTro"), className: "border-slate-200 bg-slate-50 text-slate-600", dot: "bg-slate-400" },
});

function statusOf(permission: DesktopPermission, enabled: boolean): Status {
  if (permission === "unsupported") return "unsupported";
  if (permission === "denied") return "blocked";
  return permission === "granted" && enabled ? "on" : "off";
}

type ToggleKey = Exclude<keyof DesktopNotifySettings, "enabled">;

const TOGGLES = (t: Translate): readonly { key: ToggleKey; label: string; hint: string }[] => ([
  { key: "dm", label: t("tinNhanRieng"), hint: t("moiTinNhan11") },
  { key: "mention", label: t("nhacDenBan"), hint: t("khiAiDoTenBan") },
  { key: "group", label: t("tinTrongNhomKenh"), hint: t("tinMoiONhomVa") },
  { key: "system", label: t("thongBaoHeThong"), hint: t("giaoViecBinhLuanLich") },
  { key: "sound", label: t("amBao"), hint: t("motTiengPingNheKhi") },
]);

interface SwitchRowProps {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  strong?: boolean;
  onChange: (checked: boolean) => void;
}

function SwitchRow({ id, label, hint, checked, disabled, strong, onChange }: SwitchRowProps) {
  return (
    <div className={cn("flex items-start justify-between gap-4 py-2.5", disabled && "opacity-50")}>
      <div className="min-w-0">
        <p id={`${id}-label`} className={cn("text-[13px] text-slate-800", strong ? "font-semibold" : "font-medium")}>{label}</p>
        <p id={`${id}-hint`} className="mt-0.5 text-[12px] text-slate-500">{hint}</p>
      </div>
      <Switch
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        className="mt-0.5"
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-hint`}
      />
    </div>
  );
}

/** Thẻ "Thông báo trên máy" của trang hồ sơ — quyền trình duyệt + tuỳ chọn riêng cho thiết bị này. */
export function DesktopNotifyCard({ userId }: { userId: string }) {
  const tUseDesktopNotify = useTranslations("hooks.useDesktopNotify");
  const t = useTranslations("components.profile.desktopNotifyCard");
  const id = useId();
  const permission = useDesktopPermission();
  const [settings, update] = useDesktopNotifySettings(userId);
  const enable = useEnableDesktopNotify(userId);
  const [asking, setAsking] = useState(false);
  const { appName } = useBranding();
  const status = statusOf(permission, settings.enabled);
  const badge = STATUS(t)[status];

  function save(patch: Partial<DesktopNotifySettings>) {
    if (!update(patch)) toast.error(t("khongLuuDuocTuyChon"));
  }

  async function onEnable() {
    setAsking(true);
    try {
      await enable();
    } finally {
      setAsking(false);
    }
  }

  return (
    <section id="thong-bao-tren-may" aria-labelledby={`${id}-title`} className="rounded-xl border border-slate-200/60 bg-white">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="text-[13px] font-semibold text-slate-800">{t("thongBaoTrenMay")}</h2>
          <p className="mt-0.5 text-[12px] text-slate-500">
            {t("hienThongBaoCuaHe", { appName })}
          </p>
        </div>
        <span
          data-testid="desktop-notify-status"
          className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold", badge.className)}
        >
          <span aria-hidden="true" className={cn("h-1.5 w-1.5 rounded-full", badge.dot)} />
          {badge.label}
        </span>
      </header>

      <div className="grid gap-x-8 gap-y-5 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="space-y-3">
          {permission === "default" && (
            <>
              <p className="text-[13px] text-slate-700">
                {t("trinhDuyetSeHoiBan", { appName })} <strong>{t("choPhep")}</strong>.
              </p>
              <button
                type="button"
                onClick={onEnable}
                disabled={asking}
                aria-busy={asking || undefined}
                className="h-9 rounded-lg bg-blue-600 px-4 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-1 disabled:opacity-60"
              >
                {asking ? t("dangHoiTrinhDuyet") : t("batThongBao")}
              </button>
            </>
          )}
          {permission === "granted" && (
            <>
              <p className="text-[13px] text-slate-700">
                {settings.enabled
                  ? t("trinhDuyetDaChoPhep")
                  : t("trinhDuyetDaChoPhep2")}
              </p>
              <button
                type="button"
                onClick={() => sendTestDesktopNotification(tUseDesktopNotify, settings, appName)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-4 text-[13px] font-medium text-slate-700 shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30"
              >
                {t("guiThu")}
              </button>
              <DesktopNotifyOsHelp />
            </>
          )}
          {permission === "denied" && <DesktopNotifyUnblockHelp />}
          {permission === "unsupported" && (
            <p className="text-[13px] text-slate-700">
              {t("trinhDuyetNayKhongHo", { appName })}
            </p>
          )}
        </div>

        <div className="divide-y divide-slate-100">
          <SwitchRow
            id={`${id}-enabled`}
            label={t("batThongBaoTrenMay")}
            hint={t("congTacChungChoMoi")}
            checked={settings.enabled}
            strong
            onChange={(enabled) => save({ enabled })}
          />
          {TOGGLES(t).map((toggle) => (
            <SwitchRow
              key={toggle.key}
              id={`${id}-${toggle.key}`}
              label={toggle.label}
              hint={toggle.hint}
              checked={settings[toggle.key]}
              disabled={!settings.enabled}
              onChange={(value) => save({ [toggle.key]: value })}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
