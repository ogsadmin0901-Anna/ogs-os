"use client";

import "./ceo-mockup.css";
import "./radar-tab2.css";
import { useCallback, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pause, Play, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { CeoPeriodBar } from "@/components/ceo/ceo-period-bar";
import { RADAR_FX_OFF, RADAR_FX_ON, radarFxKey, radarFxOn } from "@/components/ceo/radar/radar-fx-model";
import { cn } from "@/lib/utils";

// Đầu trang + vòng radar của Tab 2 «CEO Radar». OGS-363 dựng lại theo mockup Anna: đầu trang (.hero — vẽ ngay ngoài Suspense, trang /ceo
// đặt trong khung `.ceo-mock .ceo-radar`) và vòng .signal trong banner xanh. CSS chung ceo-mockup.css + riêng Tab 2 radar-tab2.css nạp ở đây.
// OGS-339: hiệu ứng quét nhẹ + nút Tắt / Bật hiệu ứng — lựa chọn nhớ theo người xem (radar-fx-model.ts), tải lại trang vẫn giữ.
// Người bật "giảm chuyển động" ở máy → radar đứng yên.

/** Sự kiện báo đổi lựa chọn trong cùng tab ("storage" chỉ bắn ở tab khác). */
const FX_EVENT = "ogs:radar-fx";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(FX_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(FX_EVENT, onChange);
  };
}

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Hiệu ứng radar của người xem: [đang bật, đổi]. Máy chủ vẽ "bật"; trình duyệt đọc lựa chọn đã lưu ngay khi gắn. */
export function useRadarFx(userId: string): [boolean, (on: boolean) => void] {
  const key = radarFxKey(userId);
  const on = useSyncExternalStore(
    subscribe,
    () => radarFxOn(readStored(key)),
    () => true,
  );
  const set = useCallback(
    (next: boolean) => {
      try {
        window.localStorage.setItem(key, next ? RADAR_FX_ON : RADAR_FX_OFF);
      } catch {
        // Trình duyệt chặn lưu (chế độ riêng tư…): vẫn đổi trong lần xem này qua sự kiện dưới — không nhớ được sau khi tải lại.
      }
      window.dispatchEvent(new Event(FX_EVENT));
    },
    [key],
  );
  return [on, set];
}

/** Đầu trang Tab 2 (.hero, OGS-363): eyebrow, tiêu đề, mô tả; bên phải (.period) = bộ chọn kỳ chung của OS («Kỳ báo cáo») + nút Làm mới. */
export function RadarHero({ period, today }: { period: string; today: string }) {
  const t = useTranslations("components.ceo.radar.tab2.hero");
  return (
    <section className="cp-hero" data-ceo-radar-hero>
      <div className="min-w-0">
        <span className="cp-eyebrow">{t("eyebrow")}</span>
        <h2 className="cp-title">{t("title")}</h2>
        <p>{t("desc")}</p>
      </div>
      <div className="cp-period">
        <CeoPeriodBar value={period} today={today} linked label={t("period")} />
        <RadarRefresh />
      </div>
    </section>
  );
}

/** «Làm mới»: máy chủ nạp lại số của kỳ đang chọn (không đổi nguồn). */
function RadarRefresh() {
  const t = useTranslations("components.ceo.radar.tab2.hero");
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="cp-btn"
      onClick={() => start(() => router.refresh())}
      disabled={pending}
      aria-busy={pending || undefined}
      data-ceo-radar-refresh
    >
      <RefreshCw size={14} aria-hidden className={cn(pending && "animate-spin motion-reduce:animate-none")} />
      {t("refresh")}
    </button>
  );
}

/** Vòng radar của banner (.signal / .sweep) + nút Tắt / Bật hiệu ứng (nhớ theo người xem). Máy bật «giảm chuyển động» → đứng yên. */
export function RadarSignal({ userId }: { userId: string }) {
  const t = useTranslations("components.ceo.radar.header");
  const [fxOn, setFx] = useRadarFx(userId);
  return (
    <div className="cp-signal-wrap">
      <div className="cp-signal" aria-hidden data-radar-fx={fxOn ? RADAR_FX_ON : RADAR_FX_OFF}>
        <div className="cp-sweep" />
        <i />
        <i />
        <strong>OGS</strong>
      </div>
      <button
        type="button"
        onClick={() => setFx(!fxOn)}
        aria-pressed={!fxOn}
        aria-label={fxOn ? t("fxOff") : t("fxOn")}
        title={fxOn ? t("fxOff") : t("fxOn")}
        className="cp-fx"
      >
        {fxOn ? <Pause size={15} aria-hidden /> : <Play size={15} aria-hidden />}
      </button>
    </div>
  );
}
