import "./ceo-tasks-tab5.css";
import "./ceo-ai-tab7.css";
import { cache, Suspense } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import type { AuthSession } from "@/lib/require-auth";
import { pickLocale } from "@/i18n/locale";
import type { Translate } from "@/i18n/translate";
import type { BizLocale } from "@/lib/ceo/goal-business-i18n";
import { ceoPeriodRange, defaultCeoPeriod, parseCeoPeriodValue } from "@/lib/ceo/ceo-period-model";
import { loadCeoAlertsView, type CeoAlertsView } from "@/lib/ceo/ceo-alerts-server";
import { loadCeoAgentsData } from "@/lib/ceo/ceo-ai-server";
import { RISK_EVIDENCE_LINES, agentAlertsOf, topRiskAlerts, type CeoAgentsView, type CeoRiskRow } from "@/lib/ceo/ceo-ai-model";
import { ScreenErrorRefresh, ScreenLoading } from "@/components/screen-state";
import { CeoHeader, type CeoShellData } from "@/components/ceo/ceo-ui";
import { CeoAiAlertsView } from "@/components/ceo/ceo-ai-alerts-view";
import { CeoTabHero } from "@/components/ceo/ceo-tab-hero";
import { CeoAiView } from "@/components/ceo/ceo-ai-view";

// Tab «Quản trị bằng AI» của CEO Command Center (/ceo?tab=ai — OGS-192 → OGS-344 dựng lại theo mockup Anna 28/12). Server component — trang
// /ceo đã qua cổng quyền CEO (luật CEO Radar) trước; loader kiểm lại. Thứ tự:
//  1. Thanh 7 tab (CeoHeader) + phần đầu chung (CeoTabHero — OGS-380) hiện ngay; rồi khung `.ceo-dp.ceo-ai7` (CSS chung Tab 5 + CSS riêng
//     Tab 7, nạp ở đây): banner → 4 thẻ KPI → Agent throughput + Risk alerts → Agent registry tải trong Suspense theo kỳ chung (?ky=).
//  2. «Tất cả cảnh báo» (#ceo-ai-alerts): màn cảnh báo cũ OGS-192 / OGS-243 giữ nguyên (lọc nhóm, Tạo việc, Đã xem, Ngưỡng).
// OGS-380: hộp «Chờ CEO duyệt» đã bỏ — cảnh báo «Chờ duyệt» mở «Chờ tôi duyệt» (Hộp xử lý của trang Công việc — CEO_APPROVALS_LIST_HREF).
// Cảnh báo tính mới mỗi lần mở tab (không lưu, không cache); khung Risk alerts và khối cũ dùng CHUNG 1 lần tính (React cache theo request).
// Trạng thái: Đang tải → khung xương · Lỗi số Agent → câu báo + Thử lại trong khung · Lỗi cảnh báo → khung Risk alerts ghi lỗi, khối cũ có
// Thử lại. Không gọi AI, không gửi thông báo, không có nút nào cho agent duyệt / xoá / phát hành.

/** Neo của khối cảnh báo cũ (link «Xem tất cả cảnh báo»). */
const ALERTS_ANCHOR_ID = "ceo-ai-alerts";

/** 1 lần tính cảnh báo cho cả 2 khối của tab trong cùng request. */
const alertsOnce = cache(async (session: AuthSession): Promise<CeoAlertsView> => {
  const [tr, locale] = await Promise.all([getTranslations("components.ceo.aiAlerts"), getLocale()]);
  const t: Translate = (key, values) => (tr as unknown as Translate)(key, values);
  return loadCeoAlertsView(session, new Date(), { t, locale: pickLocale(locale, null) });
});

export function CeoAiTab({ session, locale, shell }: { session: AuthSession; locale: BizLocale; shell: CeoShellData }) {
  return (
    <div className="space-y-5 animate-fade-in">
      <CeoAiHeader locale={locale} shell={shell} />
      <div className="ceo-dp ceo-ai7" data-ceo-ai>
        <Suspense key={shell.period} fallback={<CeoAiSkeleton />}>
          <CeoAiBody session={session} shell={shell} />
        </Suspense>
      </div>
      <CeoAiAllAlerts session={session} />
    </div>
  );
}

async function CeoAiHeader({ locale, shell }: { locale: BizLocale; shell: CeoShellData }) {
  const t = await getTranslations("components.ceo.aiTab");
  return (
    <>
      <CeoHeader subtitle={t("subtitle")} active="ai" locale={locale} shell={shell} />
      <CeoTabHero tab="ai" locale={locale} title={t("hero.title")} desc={t("hero.desc")} period={shell.period} today={shell.today} />
    </>
  );
}

async function CeoAiSkeleton() {
  const t = await getTranslations("components.ceo.aiTab");
  return (
    <div role="status" aria-live="polite" aria-busy="true" data-ceo-ai-loading>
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

async function CeoAiBody({ session, shell }: { session: AuthSession; shell: CeoShellData }) {
  const t = await getTranslations("components.ceo.aiTab");
  const period = parseCeoPeriodValue(shell.period, shell.today) ?? defaultCeoPeriod(shell.today);
  const range = ceoPeriodRange(period);
  const [agents, alerts] = await Promise.allSettled([loadCeoAgentsData(session, { from: range.from, to: range.to }, new Date()), alertsOnce(session)]);
  if (agents.status === "rejected") {
    console.error("[ceo-ai] tải số Agent thất bại", agents.reason);
    return <ScreenErrorRefresh title={t("error.title")} message={t("error.message")} />;
  }
  if (alerts.status === "rejected") console.error("[ceo-ai] tính cảnh báo thất bại", alerts.reason);
  const tt: Translate = (key, values) => (t as unknown as Translate)(key, values);
  const risks = alerts.status === "fulfilled" ? riskRows(alerts.value, agents.value, tt) : null;
  return <CeoAiView data={agents.value} risks={risks} alertsAnchor={`#${ALERTS_ANCHOR_ID}`} />;
}

/** Khung Risk alerts: cảnh báo cũ đang hiện (chưa Đã xem) + cảnh báo agent → tối đa 5 dòng mức cao nhất. */
function riskRows(alerts: CeoAlertsView, agents: CeoAgentsView, t: Translate): CeoRiskRow[] {
  const old: CeoRiskRow[] = alerts.cards
    .filter((c) => !c.seen)
    .map((c) => ({ key: c.key, severity: c.severity, title: c.title, evidence: c.lines.slice(0, RISK_EVIDENCE_LINES).join(" · "), action: c.suggestion, href: c.href }));
  const agent: CeoRiskRow[] = agentAlertsOf(agents.rows).map((a) =>
    a.kind === "agentError"
      ? {
          key: a.key,
          severity: a.severity,
          title: t("risk.agentError.title", { name: a.name }),
          evidence: a.reason === "error" ? t("risk.agentError.evidenceError", { count: a.lanes }) : t("risk.agentError.evidenceOffline", { count: a.lanes }),
          action: t("risk.agentError.action"),
          href: a.href,
        }
      : {
          key: a.key,
          severity: a.severity,
          title: t("risk.agentReview.title", { name: a.name, count: a.count }),
          evidence: t("risk.agentReview.evidence", { count: a.count }),
          action: t("risk.agentReview.action"),
          href: a.href,
        },
  );
  return topRiskAlerts([...old, ...agent]);
}

async function CeoAiAllAlerts({ session }: { session: AuthSession }) {
  const t = await getTranslations("components.ceo.aiTab");
  return (
    <section id={ALERTS_ANCHOR_ID} className="scroll-mt-20 space-y-3" data-ceo-ai-alerts-all>
      <div>
        <h2 className="text-[17px] font-semibold text-os-ink">{t("allAlerts.title")}</h2>
        <p className="text-[13px] text-os-muted">{t("allAlerts.sub")}</p>
      </div>
      <Suspense fallback={<CeoAlertsSkeleton />}>
        <CeoAlertsBody session={session} />
      </Suspense>
    </section>
  );
}

async function CeoAlertsSkeleton() {
  const t = await getTranslations("components.ceo.aiAlerts");
  return (
    <div className="space-y-4">
      <ScreenLoading variant="cards" rows={4} label={t("dangTai")} />
      <ScreenLoading variant="list" rows={3} label={t("dangTai")} />
    </div>
  );
}

async function CeoAlertsBody({ session }: { session: AuthSession }) {
  const tr = await getTranslations("components.ceo.aiAlerts");
  let data: CeoAlertsView;
  try {
    data = await alertsOnce(session);
  } catch (err) {
    console.error("[ceo-ai] tính cảnh báo thất bại", err);
    return <ScreenErrorRefresh title={tr("error.title")} message={tr("error.message")} />;
  }
  return <CeoAiAlertsView data={data} />;
}
