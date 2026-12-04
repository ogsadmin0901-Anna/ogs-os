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

type Status = "off" | "on" | "blocked" | "unsupported";

const STATUS: Record<Status, { label: string; className: string; dot: string }> = {
  off: { label: "Chưa bật", className: "border-slate-200 bg-slate-50 text-slate-600", dot: "bg-slate-400" },
  on: { label: "Đã bật", className: "border-emerald-200 bg-emerald-50 text-emerald-700", dot: "bg-emerald-500" },
  blocked: { label: "Bị chặn", className: "border-red-200 bg-red-50 text-red-700", dot: "bg-red-500" },
  unsupported: { label: "Không hỗ trợ", className: "border-slate-200 bg-slate-50 text-slate-600", dot: "bg-slate-400" },
};

function statusOf(permission: DesktopPermission, enabled: boolean): Status {
  if (permission === "unsupported") return "unsupported";
  if (permission === "denied") return "blocked";
  return permission === "granted" && enabled ? "on" : "off";
}

type ToggleKey = Exclude<keyof DesktopNotifySettings, "enabled">;

const TOGGLES: readonly { key: ToggleKey; label: string; hint: string }[] = [
  { key: "dm", label: "Tin nhắn riêng", hint: "Mọi tin nhắn 1-1 gửi cho bạn" },
  { key: "mention", label: "Nhắc đến bạn", hint: "Khi ai đó @tên bạn, hoặc trả lời chủ đề bạn đã tham gia" },
  { key: "group", label: "Tin trong nhóm/kênh", hint: "Tin mới ở nhóm và kênh bạn là thành viên" },
  { key: "system", label: "Thông báo hệ thống", hint: "Giao việc, bình luận, lịch… như chuông thông báo" },
  { key: "sound", label: "Âm báo", hint: "Một tiếng “ping” nhẹ khi thông báo hiện lên" },
];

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
  const id = useId();
  const permission = useDesktopPermission();
  const [settings, update] = useDesktopNotifySettings(userId);
  const enable = useEnableDesktopNotify(userId);
  const [asking, setAsking] = useState(false);
  const { appName } = useBranding();
  const status = statusOf(permission, settings.enabled);
  const badge = STATUS[status];

  function save(patch: Partial<DesktopNotifySettings>) {
    if (!update(patch)) toast.error("Không lưu được tuỳ chọn trên trình duyệt này");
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
          <h2 id={`${id}-title`} className="text-[13px] font-semibold text-slate-800">Thông báo trên máy</h2>
          <p className="mt-0.5 text-[12px] text-slate-500">
            Hiện thông báo của hệ điều hành khi có tin nhắn hoặc thông báo mới, kể cả khi {appName} đang ở tab nền.
            Tuỳ chọn chỉ áp dụng cho trình duyệt trên thiết bị này.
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
                Trình duyệt sẽ hỏi bạn có cho phép {appName} gửi thông báo hay không. Chọn <strong>Cho phép</strong>.
              </p>
              <button
                type="button"
                onClick={onEnable}
                disabled={asking}
                aria-busy={asking || undefined}
                className="h-9 rounded-lg bg-blue-600 px-4 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-1 disabled:opacity-60"
              >
                {asking ? "Đang hỏi trình duyệt…" : "Bật thông báo"}
              </button>
            </>
          )}
          {permission === "granted" && (
            <>
              <p className="text-[13px] text-slate-700">
                {settings.enabled
                  ? "Trình duyệt đã cho phép. Bấm “Gửi thử” để xem thông báo trông như thế nào."
                  : "Trình duyệt đã cho phép nhưng bạn đang tắt thông báo trên máy này."}
              </p>
              <button
                type="button"
                onClick={() => sendTestDesktopNotification(settings, appName)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-4 text-[13px] font-medium text-slate-700 shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30"
              >
                Gửi thử
              </button>
              <DesktopNotifyOsHelp />
            </>
          )}
          {permission === "denied" && <DesktopNotifyUnblockHelp />}
          {permission === "unsupported" && (
            <p className="text-[13px] text-slate-700">
              Trình duyệt này không hỗ trợ thông báo trên máy (ví dụ Safari trên iPhone/iPad khi chưa thêm {appName} vào
              Màn hình chính). Hãy dùng Chrome, Edge, Safari hoặc Firefox trên máy tính.
            </p>
          )}
        </div>

        <div className="divide-y divide-slate-100">
          <SwitchRow
            id={`${id}-enabled`}
            label="Bật thông báo trên máy này"
            hint="Công tắc chung cho mọi loại bên dưới"
            checked={settings.enabled}
            strong
            onChange={(enabled) => save({ enabled })}
          />
          {TOGGLES.map((toggle) => (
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
