"use client";

import { useCallback, useSyncExternalStore } from "react";
import { Pause, Play } from "lucide-react";
import { useTranslations } from "next-intl";
import { RADAR_FX_OFF, RADAR_FX_ON, radarFxKey, radarFxOn } from "@/components/ceo/radar/radar-fx-model";

// Đầu màn CEO Radar (OGS-303 — mockup Anna): nhãn nhỏ "KẾ HOẠCH KINH DOANH <năm>", tiêu đề lớn, phụ đề; góc phải radar tròn quét 360°.
// OGS-339: hiệu ứng nhẹ (quét chậm, mờ) + nút Tắt / Bật hiệu ứng — lựa chọn nhớ theo người xem (radar-fx-model.ts), tải lại trang vẫn giữ.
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

export function RadarHeader({ year, userId }: { year: number; userId: string }) {
  const t = useTranslations("components.ceo.radar.header");
  const [fxOn, setFx] = useRadarFx(userId);
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#c5f27a]">{t("kicker", { year })}</p>
        <h2 className="mt-1 text-[26px] font-bold leading-tight text-[#f1f8ec] sm:text-[32px]">{t("title")}</h2>
        <p className="mt-1 text-[14px] text-[#b9cdb9]">{t("subtitle")}</p>
      </div>
      <div className="relative h-20 w-20 shrink-0 sm:h-24 sm:w-24" data-radar-fx={fxOn ? RADAR_FX_ON : RADAR_FX_OFF}>
        <div aria-hidden className="absolute inset-0 overflow-hidden rounded-full border border-[#c5f27a]/40 bg-[#12200f]">
          <div className="absolute inset-[18%] rounded-full border border-[#c5f27a]/25" />
          <div className="absolute inset-[36%] rounded-full border border-[#c5f27a]/20" />
          <div className="absolute left-1/2 top-0 h-full w-px bg-[#c5f27a]/15" />
          <div className="absolute left-0 top-1/2 h-px w-full bg-[#c5f27a]/15" />
          {fxOn && (
            <div
              className="absolute inset-0 animate-spin rounded-full motion-reduce:animate-none"
              style={{
                animationDuration: "6s",
                background: "conic-gradient(from 0deg, rgba(197,242,122,0.35), rgba(197,242,122,0.06) 22%, transparent 30%)",
              }}
            />
          )}
          <div className="absolute left-[62%] top-[30%] h-1.5 w-1.5 rounded-full bg-[#c5f27a] shadow-[0_0_6px_#c5f27a]" />
        </div>
        <button
          type="button"
          onClick={() => setFx(!fxOn)}
          aria-pressed={!fxOn}
          aria-label={fxOn ? t("fxOff") : t("fxOn")}
          title={fxOn ? t("fxOff") : t("fxOn")}
          className="absolute -bottom-1 -right-1 flex h-9 w-9 items-center justify-center rounded-full border border-[#3d5a44] bg-[#1f3024] text-[#c5f27a] hover:bg-[#2a4030] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c5f27a]"
        >
          {fxOn ? <Pause size={15} aria-hidden /> : <Play size={15} aria-hidden />}
        </button>
      </div>
    </div>
  );
}
