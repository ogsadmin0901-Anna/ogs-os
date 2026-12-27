"use client";

import { useState } from "react";
import { Pause, Play } from "lucide-react";
import { useTranslations } from "next-intl";

// Đầu màn CEO Radar (OGS-303 — mockup Anna): nhãn nhỏ "KẾ HOẠCH KINH DOANH <năm>", tiêu đề lớn, phụ đề; góc phải radar tròn quét 360° có
// nút tạm dừng. Người bật "giảm chuyển động" ở máy → radar đứng yên.

export function RadarHeader({ year }: { year: number }) {
  const t = useTranslations("components.ceo.radar.header");
  const [paused, setPaused] = useState(false);
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#c5f27a]">{t("kicker", { year })}</p>
        <h2 className="mt-1 text-[26px] font-bold leading-tight text-[#f1f8ec] sm:text-[32px]">{t("title")}</h2>
        <p className="mt-1 text-[14px] text-[#b9cdb9]">{t("subtitle")}</p>
      </div>
      <div className="relative h-20 w-20 shrink-0 sm:h-24 sm:w-24">
        <div aria-hidden className="absolute inset-0 overflow-hidden rounded-full border border-[#c5f27a]/40 bg-[#12200f]">
          <div className="absolute inset-[18%] rounded-full border border-[#c5f27a]/25" />
          <div className="absolute inset-[36%] rounded-full border border-[#c5f27a]/20" />
          <div className="absolute left-1/2 top-0 h-full w-px bg-[#c5f27a]/15" />
          <div className="absolute left-0 top-1/2 h-px w-full bg-[#c5f27a]/15" />
          <div
            className="absolute inset-0 animate-spin rounded-full motion-reduce:animate-none"
            style={{
              animationDuration: "4s",
              animationPlayState: paused ? "paused" : "running",
              background: "conic-gradient(from 0deg, rgba(197,242,122,0.55), rgba(197,242,122,0.08) 22%, transparent 30%)",
            }}
          />
          <div className="absolute left-[62%] top-[30%] h-1.5 w-1.5 rounded-full bg-[#c5f27a] shadow-[0_0_6px_#c5f27a]" />
        </div>
        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          aria-pressed={paused}
          aria-label={paused ? t("resume") : t("pause")}
          title={paused ? t("resume") : t("pause")}
          className="absolute -bottom-1 -right-1 flex h-9 w-9 items-center justify-center rounded-full border border-[#3d5a44] bg-[#1f3024] text-[#c5f27a] hover:bg-[#2a4030] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c5f27a]"
        >
          {paused ? <Play size={15} aria-hidden /> : <Pause size={15} aria-hidden />}
        </button>
      </div>
    </div>
  );
}
