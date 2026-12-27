"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { actionErrorMessage } from "@/lib/action-error";
import { Switch } from "@/components/ui/switch";
import { InstallGuideDialog } from "@/components/pwa/pwa-client";
import { useBranding } from "@/components/branding/branding-provider";
import { DesktopNotifyUnblockHelp } from "@/components/profile/desktop-notify-help";
import {
  sendTestDesktopNotification,
  useDesktopNotifySettings,
  useDesktopPermission,
  useEnableDesktopNotify,
} from "@/hooks/use-desktop-notify";
import { updateMyNotificationSettings } from "@/actions/notifications";
import {
  isMyWebPushDevice,
  registerWebPushDevice,
  sendTestWebPush,
  unregisterWebPushDevice,
  updateMyQuietHours,
} from "@/actions/web-push";
import {
  currentWebPushSubscription,
  fetchWebPushPublicKey,
  readWebPushEnv,
  subscribeThisDevice,
  unsubscribeThisDevice,
} from "@/lib/push/web-push-client";
import {
  canEnableDevice,
  notificationCardView,
  notificationDeviceStatus,
  type NotificationDeviceStatus,
} from "@/lib/push/notification-device-model";
import type { DesktopNotifySettings } from "@/lib/desktop-notify-rules";
import type { MutableGroup, NotificationSettingsApi } from "@/lib/notifications/notification-model";
import type { Translate } from "@/i18n/translate";

// Thẻ "Thông báo" của trang Hồ sơ (OGS-289): gộp 3 thẻ cũ "Thông báo trên máy", "Thông báo trên điện thoại" và "Cài đặt thông báo".
// - 1 dòng trạng thái máy (notification-device-model.ts) + nút bật / gửi thử / tắt trên máy này.
// - 1 danh sách công tắc. Mỗi công tắc lưu ĐÚNG chỗ cũ: nhóm Giao việc / Nhắc hạn / Bình luận lưu theo tài khoản (updateMyNotificationSettings);
//   Tin nhắn riêng / Nhắc đến bạn / Tin trong nhóm / Âm báo lưu trên trình duyệt (desktop-notify-settings, chữ nhỏ "máy này").
// - Giờ yên lặng lưu theo tài khoản như cũ. Khoá VAPID vẫn hỏi qua fetchWebPushPublicKey (không gói vào bản build).
// OGS-298: khối máy này (dòng trạng thái + công tắc "máy này") và Giờ yên lặng chỉ hiện khi máy chủ có khoá VAPID và trình duyệt
// nhận được thông báo (notificationCardView). Ẩn chỉ là ẩn — không đổi dữ liệu đã lưu.

type AccountRow = { kind: "account"; key: MutableGroup | "approve" | "system"; locked: boolean };
type DeviceRow = { kind: "device"; key: Exclude<keyof DesktopNotifySettings, "enabled" | "system"> };
type Row = AccountRow | DeviceRow;

/** Thứ tự spec: Duyệt, Giao việc, Nhắc hạn, Bình luận và nhắc tên, Tin nhắn riêng, Nhắc đến bạn, Tin trong nhóm, Hệ thống, Âm báo. */
const ROWS: readonly Row[] = [
  { kind: "account", key: "approve", locked: true },
  { kind: "account", key: "assign", locked: false },
  { kind: "account", key: "due", locked: false },
  { kind: "account", key: "chat", locked: false },
  { kind: "device", key: "dm" },
  { kind: "device", key: "mention" },
  { kind: "device", key: "group" },
  { kind: "account", key: "system", locked: true },
  { kind: "device", key: "sound" },
];

const DOT: Record<NotificationDeviceStatus, string> = {
  loading: "bg-slate-300",
  on: "bg-emerald-500",
  off: "bg-slate-400",
  needInstall: "bg-amber-500",
  blocked: "bg-red-500",
  unsupported: "bg-slate-400",
  notConfigured: "bg-amber-500",
};

const BTN_PRIMARY =
  "h-9 shrink-0 rounded-lg bg-blue-600 px-4 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-1 disabled:opacity-60";
const BTN_SECONDARY =
  "h-9 shrink-0 rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30 disabled:opacity-60";

type DeviceEnv = ReturnType<typeof readWebPushEnv> & { mobile: boolean };

/** Cách mở lại quyền thông báo trên điện thoại (iPhone / Android). */
function MobileUnblockHelp({ t, ios, appName }: { t: Translate; ios: boolean; appName: string }) {
  const steps = ios ? ["moLai.ios1", "moLai.ios2"] : ["moLai.android1", "moLai.android2", "moLai.androidApp"];
  return (
    <div className="rounded-lg border border-red-100 bg-red-50/50 p-3">
      <p className="text-[12px] font-medium text-red-700">{t("moLai.tieuDe")}</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-[12px] text-slate-700">
        {steps.map((key) => (
          <li key={key}>{t(key, { appName })}</li>
        ))}
        <li>{t("moLai.taiLai", { appName })}</li>
      </ol>
    </div>
  );
}

interface Props {
  userId: string;
  initialSettings: NotificationSettingsApi | null;
  initialQuiet: { start: string | null; end: string | null } | null;
  /** CEO thấy dòng nhắc đặt khoá VAPID khi máy chủ chưa có khoá. */
  isCeo: boolean;
}

export function NotificationsCard({ userId, initialSettings, initialQuiet, isCeo }: Props) {
  const t = useTranslations("components.profile.notificationsCard");
  const tUseDesktopNotify = useTranslations("hooks.useDesktopNotify");
  const id = useId();
  const { appName } = useBranding();

  // ---- Máy này: popup trình duyệt + Web Push ----
  const permission = useDesktopPermission();
  const [device, updateDevice] = useDesktopNotifySettings(userId);
  const enableDesktop = useEnableDesktopNotify(userId);
  /** undefined = đang hỏi máy chủ; null = máy chủ chưa đặt khoá VAPID. */
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null | undefined>(undefined);
  const [env, setEnv] = useState<DeviceEnv | null>(null);
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [guide, setGuide] = useState(false);
  const [unblockHelp, setUnblockHelp] = useState(false);

  const refresh = useCallback(async () => {
    // Hỏi lại mỗi lần quay về trang: bên kỹ thuật vừa đặt khoá → dòng trạng thái đổi, không cần tải lại. Lỗi mạng → giữ giá trị cũ.
    fetchWebPushPublicKey()
      .then((key) => setVapidPublicKey(key))
      .catch(() => setVapidPublicKey((prev) => (prev === undefined ? null : prev)));
    const next = readWebPushEnv();
    setEnv({ ...next, mobile: next.ios || /Android/i.test(navigator.userAgent) });
    if (!next.hasPush) return setSubscribed(false);
    try {
      const sub = await currentWebPushSubscription();
      setSubscribed(sub ? await isMyWebPushDevice(sub.endpoint) : false);
    } catch {
      setSubscribed(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  // Quyền trình duyệt lấy từ useDesktopPermission (đổi ngay khi người dùng cho phép / chặn), môi trường máy từ readWebPushEnv.
  const facts = {
    ready: env !== null && vapidPublicKey !== undefined,
    configured: !!vapidPublicKey,
    ios: env?.ios ?? false,
    standalone: env?.standalone ?? false,
    hasPush: env?.hasPush ?? false,
    permission: env ? (permission === "unsupported" ? env.permission : permission) : permission,
    subscribed,
    desktopEnabled: device.enabled,
  };
  const status = notificationDeviceStatus(facts);
  const showEnable = canEnableDevice(status, facts);
  const view = notificationCardView({
    ready: facts.ready,
    configured: facts.configured,
    mobile: env?.mobile ?? false,
    ios: facts.ios,
    standalone: facts.standalone,
    hasPush: facts.hasPush,
    permission: facts.permission,
    isCeo,
  });
  const full = view === "full";
  const rows = full ? ROWS : ROWS.filter((row) => row.kind === "account");

  async function enable() {
    setBusy(true);
    try {
      if (vapidPublicKey && env?.hasPush) {
        // Xin quyền phải là lệnh đầu tiên trong lượt bấm (iPhone đòi) — subscribeThisDevice làm việc đó.
        const result = await subscribeThisDevice(vapidPublicKey);
        if (!result.ok) {
          if (result.reason === "denied") toast.error(t("biChanQuyen"));
          else if (result.reason === "default") toast.message(t("chuaChoPhep"));
          else if (result.reason === "noWorker") toast.error(t("chuaSanSang"));
          else toast.error(t("khongBatDuoc"));
          return;
        }
        await registerWebPushDevice({ subscription: result.subscription, userAgent: navigator.userAgent });
        if (!updateDevice({ enabled: true })) toast.error(t("khongLuuDuocTuyChon"));
        toast.success(t("daBatTrenMayNay"));
      } else {
        // Máy chủ chưa có khoá / trình duyệt không có Web Push: chỉ bật popup trình duyệt (hook tự báo kết quả).
        await enableDesktop();
      }
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongBatDuoc")));
    } finally {
      setBusy(false);
      void refresh();
    }
  }

  async function disable() {
    setBusy(true);
    try {
      if (!updateDevice({ enabled: false })) toast.error(t("khongLuuDuocTuyChon"));
      if (subscribed) {
        const endpoint = await unsubscribeThisDevice();
        if (endpoint) await unregisterWebPushDevice(endpoint);
      }
      toast.success(t("daTatTrenMayNay"));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongTatDuoc")));
    } finally {
      setBusy(false);
      void refresh();
    }
  }

  async function sendTest() {
    if (!subscribed) {
      sendTestDesktopNotification(tUseDesktopNotify, device, appName);
      return;
    }
    setBusy(true);
    try {
      const { sent } = await sendTestWebPush();
      if (sent > 0) toast.success(t("daGuiThu", { count: sent }));
      else toast.error(t("guiThuKhongDuoc"));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("guiThuKhongDuoc")));
    } finally {
      setBusy(false);
    }
  }

  // ---- Công tắc theo tài khoản ----
  const [account, setAccount] = useState(initialSettings);
  const [savingGroup, setSavingGroup] = useState<MutableGroup | null>(null);
  const latestAccount = useRef(initialSettings);

  async function toggleAccount(key: MutableGroup, value: boolean) {
    const prev = latestAccount.current;
    if (!prev) return;
    const optimistic = { ...prev, [key]: value };
    latestAccount.current = optimistic;
    setAccount(optimistic);
    setSavingGroup(key);
    try {
      const saved = await updateMyNotificationSettings({ [key]: value });
      latestAccount.current = saved;
      setAccount(saved);
    } catch (err) {
      latestAccount.current = prev;
      setAccount(prev);
      toast.error(actionErrorMessage(err, t("khongLuuDuocCaiDat")));
    } finally {
      setSavingGroup(null);
    }
  }

  function toggleDevice(patch: Partial<DesktopNotifySettings>) {
    if (!updateDevice(patch)) toast.error(t("khongLuuDuocTuyChon"));
  }

  // ---- Giờ yên lặng (theo tài khoản) ----
  const [quietStart, setQuietStart] = useState(initialQuiet?.start ?? "");
  const [quietEnd, setQuietEnd] = useState(initialQuiet?.end ?? "");
  const [savedQuiet, setSavedQuiet] = useState({ start: initialQuiet?.start ?? "", end: initialQuiet?.end ?? "" });
  const [savingQuiet, setSavingQuiet] = useState(false);
  const quietDirty = quietStart !== savedQuiet.start || quietEnd !== savedQuiet.end;

  async function saveQuiet(start: string, end: string) {
    setSavingQuiet(true);
    try {
      const saved = await updateMyQuietHours({ start, end });
      const next = { start: saved.start ?? "", end: saved.end ?? "" };
      setSavedQuiet(next);
      setQuietStart(next.start);
      setQuietEnd(next.end);
      toast.success(saved.start ? t("daLuuGioYenLang", { start: next.start, end: next.end }) : t("daTatGioYenLang"));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongLuuDuocGioYenLang")));
    } finally {
      setSavingQuiet(false);
    }
  }

  return (
    <section id="thong-bao" aria-labelledby={`${id}-title`} className="scroll-mt-20 rounded-xl border border-slate-200/60 bg-white">
      {/* Neo cũ: link trong hộp chuông, thông báo thử đã gửi, email cũ trỏ tới các thẻ trước OGS-289. */}
      <span id="thong-bao-tren-may" aria-hidden="true" />
      <span id="thong-bao-tren-dien-thoai" aria-hidden="true" />
      <span id="cai-dat-thong-bao" aria-hidden="true" />
      <header className="border-b border-slate-100 px-5 py-3.5">
        <h2 id={`${id}-title`} className="text-[13px] font-semibold text-slate-800">{t("tieuDe")}</h2>
        <p className="mt-0.5 text-[12px] text-slate-500">{t("moTa")}</p>
      </header>

      <div data-testid="notification-card" data-view={view} className="px-5 pt-4 empty:hidden">
        {view === "installHint" && (
          <div
            data-testid="notification-install-hint"
            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border border-slate-200/70 bg-slate-50/70 px-3 py-2"
          >
            <p className="min-w-0 text-[13px] text-slate-700">{t("caiLenManHinhChinh", { appName })}</p>
            <button type="button" onClick={() => setGuide(true)} className={BTN_PRIMARY}>
              {t("cachCai")}
            </button>
          </div>
        )}
        {view === "vapidHint" && (
          <p data-testid="notification-vapid-hint" className="rounded-lg border border-amber-200/70 bg-amber-50/60 px-3 py-2 text-[12px] text-amber-800">
            {t("nhacDatVapid")}
          </p>
        )}
        {full && (
          <div
            data-testid="notification-device-status"
            data-status={status}
            aria-live="polite"
            aria-busy={status === "loading" || undefined}
            className="flex min-h-[52px] flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border border-slate-200/70 bg-slate-50/70 px-3 py-2"
          >
            <p className="flex min-w-0 items-center gap-2 text-[13px] text-slate-700">
              <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", DOT[status], status === "loading" && "animate-pulse")} />
              <span className="min-w-0">{t(`trangThai.${status}`, { appName })}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              {status === "blocked" && (
                <button type="button" onClick={() => setUnblockHelp((v) => !v)} aria-expanded={unblockHelp} className={BTN_SECONDARY}>
                  {unblockHelp ? t("anHuongDan") : t("cachMoLai")}
                </button>
              )}
              {showEnable && (
                <button type="button" onClick={enable} disabled={busy} aria-busy={busy || undefined} className={BTN_PRIMARY}>
                  {busy ? t("dangBat") : t("batTrenMayNay")}
                </button>
              )}
              {status === "on" && (
                <>
                  <button type="button" onClick={sendTest} disabled={busy} className={BTN_SECONDARY}>
                    {t("guiThu")}
                  </button>
                  <button type="button" onClick={disable} disabled={busy} className={BTN_SECONDARY}>
                    {t("tatTrenMayNay")}
                  </button>
                </>
              )}
            </div>
          </div>
        )}
        {full && status === "blocked" && unblockHelp && env && (
          <div className="mt-2">
            {env.mobile ? <MobileUnblockHelp t={t} ios={env.ios} appName={appName} /> : <DesktopNotifyUnblockHelp />}
          </div>
        )}
        {!account && (
          <p role="alert" className="mt-2 text-[12px] text-rose-700">{t("khongTaiDuocCaiDat")}</p>
        )}
      </div>

      <div className="divide-y divide-slate-100 px-5 py-2">
        {rows.map((row) => {
          const rowId = `${id}-${row.key}`;
          let checked: boolean;
          let disabled: boolean;
          let locked = false;
          let onChange: (value: boolean) => void;
          if (row.kind === "account") {
            locked = row.locked;
            checked = row.locked ? true : (account?.[row.key as MutableGroup] ?? true);
            disabled = row.locked || !account || savingGroup === row.key;
            onChange = (value) => void toggleAccount(row.key as MutableGroup, value);
          } else {
            checked = device[row.key];
            disabled = !device.enabled;
            onChange = (value) => toggleDevice({ [row.key]: value });
          }
          return (
            <div
              key={row.key}
              data-notification-setting={row.key}
              data-saved-on={row.kind}
              className={cn("flex items-start justify-between gap-4 py-2.5", row.kind === "device" && disabled && "opacity-60")}
            >
              <div className="min-w-0">
                <p id={`${rowId}-label`} className="text-[13px] font-medium text-slate-800">
                  {t(`nhom.${row.key}`)}
                  {row.kind === "device" && (
                    <span className="ml-1.5 align-middle text-[11px] font-normal text-slate-500">{t("mayNay")}</span>
                  )}
                </p>
                <p id={`${rowId}-hint`} className="mt-0.5 text-[12px] text-slate-500">
                  {locked ? t("luonBat") : t(`goiY.${row.key}`)}
                </p>
              </div>
              <Switch
                checked={checked}
                disabled={disabled}
                onChange={onChange}
                className={cn("mt-0.5", locked && "opacity-60")}
                aria-labelledby={`${rowId}-label`}
                aria-describedby={`${rowId}-hint`}
              />
            </div>
          );
        })}

        {full && (
          <div
            role="group"
            aria-labelledby={`${id}-quiet`}
            aria-describedby={`${id}-quiet-hint`}
            className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 py-3"
          >
            <div className="min-w-0">
              <p id={`${id}-quiet`} className="text-[13px] font-medium text-slate-800">{t("gioYenLang")}</p>
              <p id={`${id}-quiet-hint`} className="mt-0.5 text-[12px] text-slate-500">{t("gioYenLangGoiY")}</p>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-[12px] text-slate-600">
                {t("tuLuc")}
                <input
                  type="time"
                  value={quietStart}
                  onChange={(e) => setQuietStart(e.target.value)}
                  className="h-9 rounded-lg border border-slate-200 px-2 text-[16px] text-slate-800 sm:text-[13px]"
                />
              </label>
              <label className="flex flex-col gap-1 text-[12px] text-slate-600">
                {t("denLuc")}
                <input
                  type="time"
                  value={quietEnd}
                  onChange={(e) => setQuietEnd(e.target.value)}
                  className="h-9 rounded-lg border border-slate-200 px-2 text-[16px] text-slate-800 sm:text-[13px]"
                />
              </label>
              <button
                type="button"
                onClick={() => void saveQuiet(quietStart, quietEnd)}
                disabled={savingQuiet || !quietDirty}
                className={BTN_PRIMARY}
              >
                {t("luu")}
              </button>
              {(savedQuiet.start || savedQuiet.end) && (
                <button type="button" onClick={() => void saveQuiet("", "")} disabled={savingQuiet} className={BTN_SECONDARY}>
                  {t("khongDung")}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      {guide && <InstallGuideDialog onClose={() => setGuide(false)} />}
    </section>
  );
}
