"use client";

import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import { actionErrorMessage } from "@/lib/action-error";
import { updateMyNotificationSettings } from "@/actions/notifications";
import type { MutableGroup, NotificationSettingsApi } from "@/lib/notifications/notification-model";

type Row = { key: MutableGroup | "approve" | "system"; locked: boolean };

/** Thứ tự hiện: Duyệt, Giao việc, Nhắc hạn, Chat, Hệ thống — Duyệt / Hệ thống bật sẵn, khoá. */
const ROWS: readonly Row[] = [
  { key: "approve", locked: true },
  { key: "assign", locked: false },
  { key: "due", locked: false },
  { key: "chat", locked: false },
  { key: "system", locked: true },
];

/**
 * Thẻ "Cài đặt thông báo" của trang Hồ sơ (OGS-180): bật / tắt thông báo trong app theo nhóm (lưu trên máy chủ, theo tài khoản — khác
 * thẻ "Thông báo trên máy" chỉ cho thiết bị này). Đổi công tắc là lưu ngay; lỗi → báo và trả công tắc về như cũ.
 */
export function NotificationSettingsCard({ initial }: { initial: NotificationSettingsApi | null }) {
  const t = useTranslations("components.profile.notificationSettingsCard");
  const id = useId();
  const [settings, setSettings] = useState(initial);
  const [saving, setSaving] = useState<MutableGroup | null>(null);
  const latest = useRef(initial);

  async function toggle(key: MutableGroup, value: boolean) {
    const prev = latest.current;
    if (!prev) return;
    const optimistic = { ...prev, [key]: value };
    latest.current = optimistic;
    setSettings(optimistic);
    setSaving(key);
    try {
      const saved = await updateMyNotificationSettings({ [key]: value });
      latest.current = saved;
      setSettings(saved);
    } catch (err) {
      latest.current = prev;
      setSettings(prev);
      toast.error(actionErrorMessage(err, t("khongLuuDuocCaiDat")));
    } finally {
      setSaving(null);
    }
  }

  return (
    <section id="cai-dat-thong-bao" aria-labelledby={`${id}-title`} className="rounded-xl border border-slate-200/60 bg-white">
      <header className="border-b border-slate-100 px-5 py-3.5">
        <h2 id={`${id}-title`} className="text-[13px] font-semibold text-slate-800">{t("caiDatThongBao")}</h2>
        <p className="mt-0.5 text-[12px] text-slate-500">{t("chonNhomThongBao")}</p>
      </header>
      {!settings ? (
        <p role="alert" className="px-5 py-4 text-[13px] text-rose-700">{t("khongTaiDuocCaiDat")}</p>
      ) : (
        <div className="divide-y divide-slate-100 px-5 py-2">
          {ROWS.map((row) => {
            const rowId = `${id}-${row.key}`;
            const checked = row.locked ? true : settings[row.key as MutableGroup];
            return (
              <div key={row.key} className="flex items-start justify-between gap-4 py-2.5" data-notification-setting={row.key}>
                <div className="min-w-0">
                  <p id={`${rowId}-label`} className="text-[13px] font-medium text-slate-800">{t(`nhom.${row.key}`)}</p>
                  <p id={`${rowId}-hint`} className="mt-0.5 text-[12px] text-slate-500">
                    {row.locked ? t("luonBat") : t(`goiY.${row.key}`)}
                  </p>
                </div>
                <Switch
                  checked={checked}
                  disabled={row.locked || saving === row.key}
                  onChange={(value) => void toggle(row.key as MutableGroup, value)}
                  className={cn("mt-0.5", row.locked && "opacity-60")}
                  aria-labelledby={`${rowId}-label`}
                  aria-describedby={`${rowId}-hint`}
                />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
