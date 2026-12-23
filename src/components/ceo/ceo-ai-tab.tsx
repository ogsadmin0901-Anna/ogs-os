import { Suspense } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import type { AuthSession } from "@/lib/require-auth";
import { pickLocale } from "@/i18n/locale";
import type { Translate } from "@/i18n/translate";
import { bizMessages, type BizLocale } from "@/lib/ceo/goal-business-i18n";
import { loadCeoAlertsView, type CeoAlertsView } from "@/lib/ceo/ceo-alerts-server";
import { ScreenErrorRefresh, ScreenLoading } from "@/components/screen-state";
import { CeoBreadcrumb, CeoHeader } from "@/components/ceo/ceo-ui";
import { CeoAiAlertsView } from "@/components/ceo/ceo-ai-alerts-view";

// Tab "AI-Powered Management" của Tổng quan CEO (OGS-192, /ceo?tab=ai). Server component — trang /ceo đã qua cổng quyền "Xem Tổng quan
// CEO" trước; loadCeoAlertsView kiểm lại. Cảnh báo tính mới mỗi lần mở tab (không lưu, không cache). Trạng thái: Đang tải → khung xương
// (Suspense) · Không có cảnh báo → "Không có cảnh báo" · Lỗi → thông báo + Thử lại. Không gọi AI, không gửi thông báo.

export function CeoAiTab({ session, locale }: { session: AuthSession; locale: BizLocale }) {
  const biz = bizMessages(locale);
  return (
    <div className="space-y-5 animate-fade-in">
      <CeoBreadcrumb items={[{ label: biz.header.title, href: "/ceo" }, { label: biz.tabs.ai }]} />
      <CeoAiHeader locale={locale} />
      <Suspense fallback={<CeoAiSkeleton />}>
        <CeoAiBody session={session} />
      </Suspense>
    </div>
  );
}

async function CeoAiHeader({ locale }: { locale: BizLocale }) {
  const t = await getTranslations("components.ceo.aiAlerts");
  return <CeoHeader subtitle={t("subtitle")} active="ai" locale={locale} />;
}

async function CeoAiSkeleton() {
  const t = await getTranslations("components.ceo.aiAlerts");
  return (
    <div className="space-y-4">
      <ScreenLoading variant="cards" rows={4} label={t("dangTai")} />
      <ScreenLoading variant="list" rows={3} label={t("dangTai")} />
    </div>
  );
}

async function CeoAiBody({ session }: { session: AuthSession }) {
  const [tr, locale] = await Promise.all([getTranslations("components.ceo.aiAlerts"), getLocale()]);
  const t: Translate = (key, values) => (tr as unknown as Translate)(key, values);
  let data: CeoAlertsView;
  try {
    data = await loadCeoAlertsView(session, new Date(), { t, locale: pickLocale(locale, null) });
  } catch (err) {
    console.error("[ceo-ai] tính cảnh báo thất bại", err);
    return <ScreenErrorRefresh title={tr("error.title")} message={tr("error.message")} />;
  }
  return <CeoAiAlertsView data={data} />;
}
