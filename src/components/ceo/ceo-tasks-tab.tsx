import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import type { AuthSession } from "@/lib/require-auth";
import type { BizLocale } from "@/lib/ceo/goal-business-i18n";
import { ceoPeriodRange, type CeoPeriod } from "@/lib/ceo/ceo-period-model";
import type { CeoTasksData } from "@/lib/ceo/ceo-tasks-model";
import { loadCeoTasksData } from "@/lib/ceo/ceo-tasks-server";
import { ScreenErrorRefresh } from "@/components/screen-state";
import { CeoHeader, type CeoShellData } from "@/components/ceo/ceo-ui";
import { CeoTasksHero } from "@/components/ceo/ceo-tasks-hero";
import { CeoTasksView } from "@/components/ceo/ceo-tasks-view";

// Tab «Hiệu suất công việc» của Tổng quan CEO (/ceo?tab=tasks — OGS-191 → OGS-342 dựng lại theo mockup Anna 28/12). Trang /ceo chỉ gắn 1
// nhánh render; toàn bộ nội dung tab ở đây. Server component — trang đã qua cổng quyền CEO (luật CEO Radar) trước.
// Khung đầu: thanh 7 tab (CeoHeader toolbar={false} — như Tab 2 / Tab 3), rồi khung `.ceo-dp` (CSS Tab 5): đầu tab (Kỳ báo cáo + Làm mới)
// hiện ngay; banner → 4 thẻ KPI → Delivery + Điểm nghẽn → bảng Hiệu suất theo PIC → Mở chi tiết → Việc của Agent tải trong Suspense theo kỳ
// chung (?ky=). Trạng thái: Đang tải → khung xương · Kỳ không có việc → thẻ 0, biểu đồ / bảng ghi câu trống · Lỗi → câu báo + Thử lại
// trong khung (tab khác không ảnh hưởng).

export function CeoTasksTab({
  session,
  period,
  today,
  locale,
  shell,
}: {
  session: AuthSession;
  period: CeoPeriod;
  today: string;
  locale: BizLocale;
  shell: CeoShellData;
}) {
  return (
    <div className="space-y-5 animate-fade-in">
      <CeoTasksHeader locale={locale} shell={shell} />
      <div className="ceo-dp" data-ceo-tasks>
        <CeoTasksHero period={shell.period} today={today} />
        <Suspense key={shell.period} fallback={<CeoTasksSkeleton />}>
          <CeoTasksBody session={session} period={period} />
        </Suspense>
      </div>
    </div>
  );
}

async function CeoTasksHeader({ locale, shell }: { locale: BizLocale; shell: CeoShellData }) {
  const t = await getTranslations("components.ceo.ceoTasks");
  return <CeoHeader subtitle={t("subtitle")} active="tasks" locale={locale} toolbar={false} shell={shell} />;
}

async function CeoTasksSkeleton() {
  const t = await getTranslations("components.ceo.ceoTasks");
  return (
    <div role="status" aria-live="polite" aria-busy="true" data-ceo-tasks-loading>
      <span className="sr-only">{t("dangTai")}</span>
      <div className="dp-skeleton mb-[18px] animate-pulse motion-reduce:animate-none" style={{ minHeight: 120 }} aria-hidden />
      <div className="dp-kpis" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="dp-skeleton animate-pulse motion-reduce:animate-none" />
        ))}
      </div>
      <div className="dp-grid" aria-hidden>
        <div className="dp-skeleton animate-pulse motion-reduce:animate-none" style={{ minHeight: 300 }} />
        <div className="dp-skeleton animate-pulse motion-reduce:animate-none" style={{ minHeight: 300 }} />
      </div>
      <div className="dp-skeleton animate-pulse motion-reduce:animate-none" style={{ minHeight: 220 }} aria-hidden />
    </div>
  );
}

async function CeoTasksBody({ session, period }: { session: AuthSession; period: CeoPeriod }) {
  const t = await getTranslations("components.ceo.ceoTasks");
  const range = ceoPeriodRange(period);
  let data: CeoTasksData;
  try {
    data = await loadCeoTasksData(session, { from: range.from, to: range.to }, new Date());
  } catch (err) {
    console.error("[ceo-tasks] tải số liệu thất bại", err);
    return <ScreenErrorRefresh title={t("error.title")} message={t("error.message")} />;
  }
  return <CeoTasksView data={data} />;
}
