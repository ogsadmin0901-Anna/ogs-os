"use client";

import "./ceo-tasks-tab5.css";
import "./ceo-ai-tab7.css";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { CeoPeriodBar } from "@/components/ceo/ceo-period-bar";
import { cn } from "@/lib/utils";

// Tab 7 «Quản trị bằng AI» (OGS-344) — đầu tab theo mockup (.hero): eyebrow, tiêu đề, mô tả; bên phải bộ chọn kỳ chung («Kỳ báo cáo», ?ky=)
// + nút Làm mới (router.refresh — máy chủ tính lại số + cảnh báo). Vẽ ngay ngoài Suspense, trong khung `.ceo-dp.ceo-ai7`. Nạp CSS chung
// (ceo-tasks-tab5.css — dùng chung Tab 5 / Tab 7) + CSS riêng Tab 7 (ceo-ai-tab7.css).

export function CeoAiHero({ period, today }: { period: string; today: string }) {
  const t = useTranslations("components.ceo.aiTab.hero");
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <section className="dp-hero" data-ceo-ai-hero>
      <div className="min-w-0">
        <span className="dp-eyebrow">{t("eyebrow")}</span>
        <h2>{t("title")}</h2>
        <p>{t("desc")}</p>
      </div>
      <div className="dp-period">
        <CeoPeriodBar value={period} today={today} linked label={t("period")} />
        <button
          type="button"
          className="dp-btn"
          onClick={() => start(() => router.refresh())}
          disabled={pending}
          aria-busy={pending || undefined}
          data-ceo-ai-refresh
        >
          <RefreshCw size={14} aria-hidden className={cn(pending && "animate-spin motion-reduce:animate-none")} />
          {t("refresh")}
        </button>
      </div>
    </section>
  );
}
