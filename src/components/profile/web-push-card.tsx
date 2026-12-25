"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { actionErrorMessage } from "@/lib/action-error";
import { InstallGuideDialog } from "@/components/pwa/pwa-client";
import { useBranding } from "@/components/branding/branding-provider";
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
import { webPushDeviceStatus, type WebPushDeviceStatus } from "@/lib/push/web-push-model";
import type { Translate } from "@/i18n/translate";

const BADGE: Record<WebPushDeviceStatus, { key: string; className: string; dot: string }> = {
  on: { key: "trangThai.on", className: "border-emerald-200 bg-emerald-50 text-emerald-700", dot: "bg-emerald-500" },
  off: { key: "trangThai.off", className: "border-slate-200 bg-slate-50 text-slate-600", dot: "bg-slate-400" },
  blocked: { key: "trangThai.blocked", className: "border-red-200 bg-red-50 text-red-700", dot: "bg-red-500" },
  needInstall: { key: "trangThai.needInstall", className: "border-amber-200 bg-amber-50 text-amber-700", dot: "bg-amber-500" },
  unsupported: { key: "trangThai.unsupported", className: "border-slate-200 bg-slate-50 text-slate-600", dot: "bg-slate-400" },
  notConfigured: { key: "trangThai.notConfigured", className: "border-slate-200 bg-slate-50 text-slate-600", dot: "bg-slate-400" },
};

const BTN_PRIMARY =
  "h-9 rounded-lg bg-blue-600 px-4 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-1 disabled:opacity-60";
const BTN_SECONDARY =
  "h-9 rounded-lg border border-slate-200 bg-white px-4 text-[13px] font-medium text-slate-700 shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30 disabled:opacity-60";

/** Cách mở lại quyền thông báo khi đã chặn (điện thoại). */
function UnblockHelp({ t, ios, appName }: { t: Translate; ios: boolean; appName: string }) {
  const steps = ios ? ["moLai.ios1", "moLai.ios2"] : ["moLai.android1", "moLai.android2", "moLai.androidApp"];
  return (
    <div className="rounded-lg border border-red-100 bg-red-50/50 p-3">
      <p className="text-[12px] font-medium text-red-700">{t("moLai.tieuDe")}</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-[12px] text-slate-700">
        {steps.map((key) => (
          <li key={key}>{t(key, { appName })}</li>
        ))}
        <li>{t("moLai.taiLai")}</li>
      </ol>
    </div>
  );
}

interface Props {
  initialQuiet: { start: string | null; end: string | null } | null;
}

/**
 * Thẻ "Thông báo trên điện thoại" (OGS-266) — bật / tắt Web Push cho máy đang dùng, trạng thái máy (đã bật / bị chặn / iPhone chưa
 * thêm vào màn hình chính / máy chủ chưa bật), giờ yên lặng. Loại thông báo dùng chung công tắc của thẻ "Cài đặt thông báo".
 * Khoá công khai VAPID hỏi qua API lúc chạy (fetchWebPushPublicKey) — không gói vào bản build.
 */
export function WebPushCard({ initialQuiet }: Props) {
  const t = useTranslations("components.profile.webPushCard");
  const id = useId();
  const { appName } = useBranding();
  /** undefined = đang hỏi máy chủ; null = máy chủ chưa đặt khoá VAPID. */
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null | undefined>(undefined);
  const [env, setEnv] = useState<ReturnType<typeof readWebPushEnv> | null>(null);
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [guide, setGuide] = useState(false);
  const [quietStart, setQuietStart] = useState(initialQuiet?.start ?? "");
  const [quietEnd, setQuietEnd] = useState(initialQuiet?.end ?? "");
  const [savedQuiet, setSavedQuiet] = useState({ start: initialQuiet?.start ?? "", end: initialQuiet?.end ?? "" });
  const [savingQuiet, setSavingQuiet] = useState(false);

  const refresh = useCallback(async () => {
    // Hỏi lại mỗi lần quay về trang: bên kỹ thuật vừa đặt khoá → thẻ mở khoá nút Bật, không cần tải lại. Lỗi mạng → giữ giá trị cũ.
    fetchWebPushPublicKey()
      .then((key) => setVapidPublicKey(key))
      .catch(() => setVapidPublicKey((prev) => (prev === undefined ? null : prev)));
    const next = readWebPushEnv();
    setEnv(next);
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

  const status: WebPushDeviceStatus | null = env && vapidPublicKey !== undefined
    ? webPushDeviceStatus({ configured: !!vapidPublicKey, ...env, subscribed })
    : null;

  async function enable() {
    if (!vapidPublicKey) return;
    setBusy(true);
    try {
      const result = await subscribeThisDevice(vapidPublicKey);
      if (!result.ok) {
        if (result.reason === "denied") toast.error(t("biChanQuyen"));
        else if (result.reason === "default") toast.message(t("chuaChoPhep"));
        else if (result.reason === "noWorker") toast.error(t("chuaSanSang"));
        else toast.error(t("khongBatDuoc"));
        return;
      }
      await registerWebPushDevice({ subscription: result.subscription, userAgent: navigator.userAgent });
      toast.success(t("daBatTrenMayNay"));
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
      const endpoint = await unsubscribeThisDevice();
      if (endpoint) await unregisterWebPushDevice(endpoint);
      toast.success(t("daTatTrenMayNay"));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongTatDuoc")));
    } finally {
      setBusy(false);
      void refresh();
    }
  }

  async function sendTest() {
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

  const quietDirty = quietStart !== savedQuiet.start || quietEnd !== savedQuiet.end;
  const badge = status ? BADGE[status] : null;

  return (
    <section id="thong-bao-tren-dien-thoai" aria-labelledby={`${id}-title`} className="rounded-xl border border-slate-200/60 bg-white">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="text-[13px] font-semibold text-slate-800">{t("tieuDe")}</h2>
          <p className="mt-0.5 text-[12px] text-slate-500">{t("moTa", { appName })}</p>
        </div>
        {badge && (
          <span
            data-testid="web-push-status"
            className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold", badge.className)}
          >
            <span aria-hidden="true" className={cn("h-1.5 w-1.5 rounded-full", badge.dot)} />
            {t(badge.key)}
          </span>
        )}
      </header>

      <div className="grid gap-x-8 gap-y-5 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="space-y-3" aria-live="polite">
          {status === "notConfigured" && <p className="text-[13px] text-slate-700">{t("mayChuChuaBat")}</p>}
          {status === "unsupported" && <p className="text-[13px] text-slate-700">{t("khongHoTro", { appName })}</p>}
          {status === "needInstall" && (
            <>
              <p className="text-[13px] text-slate-700">{t("iphoneCanCai", { appName })}</p>
              <button type="button" onClick={() => setGuide(true)} className={BTN_PRIMARY}>
                {t("xemCachCai")}
              </button>
              <p className="text-[12px] text-slate-500">{t("sauKhiCai", { appName })}</p>
            </>
          )}
          {status === "blocked" && env && <UnblockHelp t={t} ios={env.ios} appName={appName} />}
          {status === "off" && (
            <>
              <p className="text-[13px] text-slate-700">{t("chuaBatMoTa")}</p>
              <button type="button" onClick={enable} disabled={busy} aria-busy={busy || undefined} className={BTN_PRIMARY}>
                {busy ? t("dangBat") : t("batThongBao")}
              </button>
            </>
          )}
          {status === "on" && (
            <>
              <p className="text-[13px] text-slate-700">{t("daBatMoTa")}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={sendTest} disabled={busy} className={BTN_SECONDARY}>
                  {t("guiThu")}
                </button>
                <button type="button" onClick={disable} disabled={busy} className={BTN_SECONDARY}>
                  {t("tatTrenMayNay")}
                </button>
              </div>
            </>
          )}
        </div>

        <div className="space-y-4">
          <fieldset>
            <legend id={`${id}-quiet`} className="text-[13px] font-semibold text-slate-800">{t("gioYenLang")}</legend>
            <p className="mt-0.5 text-[12px] text-slate-500">{t("gioYenLangGoiY")}</p>
            <div className="mt-2 flex flex-wrap items-end gap-3">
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
          </fieldset>
          <p className="text-[12px] text-slate-600">
            {t.rich("loaiThongBao", {
              a: (chunks) => (
                <a href="#cai-dat-thong-bao" className="font-medium text-blue-700 underline-offset-2 hover:underline">
                  {chunks}
                </a>
              ),
            })}
          </p>
        </div>
      </div>
      {guide && <InstallGuideDialog onClose={() => setGuide(false)} />}
    </section>
  );
}
