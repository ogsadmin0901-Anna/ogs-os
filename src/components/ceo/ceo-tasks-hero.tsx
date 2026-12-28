"use client";

import "./ceo-tasks-tab5.css";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { CeoPeriodBar } from "@/components/ceo/ceo-period-bar";
import { cn } from "@/lib/utils";

// Tab 5 «Hiệu suất công việc» (OGS-342) — đầu tab theo mockup (.hero): eyebrow, tiêu đề, mô tả; bên phải bộ chọn kỳ chung («Kỳ báo cáo»,
// ?ky=) + nút Làm mới (router.refresh — máy chủ nạp lại số của kỳ đang chọn). Vẽ ngay ngoài Suspense; trang /ceo đặt trong khung `.ceo-dp`.
// CSS của Tab 5 (ceo-tasks-tab5.css — khoá trong `.ceo-dp`) nạp ở đây.

export function CeoTasksHero({ period, today }: { period: string; today: string }) {
  const t = useTranslations("components.ceo.ceoTasks.hero");
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <section className="dp-hero" data-ceo-tasks-hero>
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
          data-ceo-tasks-refresh
        >
          <RefreshCw size={14} aria-hidden className={cn(pending && "animate-spin motion-reduce:animate-none")} />
          {t("refresh")}
        </button>
      </div>
    </section>
  );
}
