"use client";

import "@/components/ceo/radar/ceo-mockup.css";
import "./people-tab6.css";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { CeoPeriodBar } from "@/components/ceo/ceo-period-bar";
import { cn } from "@/lib/utils";

// Đầu trang Tab 6 «Nhân sự & Năng lực» (OGS-343, mockup Anna — .hero): eyebrow, tiêu đề, mô tả; bên phải (.period) = bộ chọn kỳ CHUNG
// («Kỳ báo cáo», cùng danh sách kỳ như Tab 1) + «Làm mới» (máy chủ nạp lại số của kỳ). Vẽ ngay ngoài Suspense (page.tsx, khung
// `.ceo-mock .ceo-people`). CSS chung ceo-mockup.css + riêng Tab 6 people-tab6.css nạp ở đây.

export function PeopleHero({ period, today }: { period: string; today: string }) {
  const t = useTranslations("components.ceo.people.hero");
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <section className="cp-hero" data-ceo-people-hero>
      <div className="min-w-0">
        <span className="cp-eyebrow">{t("eyebrow")}</span>
        <h2 className="cp-title">{t("title")}</h2>
        <p>{t("desc")}</p>
      </div>
      <div className="cp-period">
        <CeoPeriodBar value={period} today={today} linked label={t("period")} />
        <button
          type="button"
          className="cp-btn"
          onClick={() => start(() => router.refresh())}
          disabled={pending}
          aria-busy={pending || undefined}
          data-ceo-people-refresh
        >
          <RefreshCw size={14} aria-hidden className={cn(pending && "animate-spin motion-reduce:animate-none")} />
          {t("refresh")}
        </button>
      </div>
    </section>
  );
}
