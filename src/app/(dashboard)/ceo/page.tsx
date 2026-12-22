import { Suspense } from "react";
import { vnToday } from "@/lib/calendar-time";
import { CEO_TABS_UNDER_CONSTRUCTION, parseCeoTab } from "@/lib/ceo/goal-business-model";
import { bizMessages, fillTemplate } from "@/lib/ceo/goal-business-i18n";
import { getBizLocale } from "@/lib/ceo/goal-business-server";
import { CEO_GOALS_YEAR } from "@/lib/ceo/ceo-goal-cards-model";
import { CeoGoalsTab, CeoGoalsTabSkeleton } from "@/components/ceo/ceo-goals-tab";
import { requirePermissionOrForbidden } from "@/lib/rbac/forbidden";
import { CEO_PAGE_PERMISSIONS, parseCeoQuery, periodLabel, vnClock, type RawParams } from "@/lib/ceo/ceo-overview-model";
import { loadFilterOptions, loadOverview, resolveFilters } from "@/lib/ceo/ceo-queries";
import { CeoBreadcrumb, CeoFilterError, CeoHeader, CeoTabSoon } from "@/components/ceo/ceo-ui";
import { CeoFilterBar } from "@/components/ceo/ceo-filter-bar";
import { CeoCards } from "@/components/ceo/ceo-cards";
import { localizeServerError } from "@/i18n/server-errors.server";
import { getTranslations } from "next-intl/server";

// Tổng quan CEO = mục menu "CEO Overview" của V6.3 (OGS-188): 6 tab theo Mockup V6.3 — Mục tiêu kinh doanh (mặc định, /ceo hoặc
// ?tab=goals) · Điều hành (?tab=ops — OGS-36) · Client Overview · Tasks Performance · AI-Powered Management · Chấm công & OT (4 tab sau
// "Đang xây dựng" — V6.3 CEO 02–05). ?tab= lạ → Mục tiêu kinh doanh.
// Quyền: máy chủ kiểm TRƯỚC khi đọc tab / nạp gì — cần ceo.overview hoặc ceo.view (Admin qua bypass); thiếu → HTTP 403 thật.
// Đang tải: loading.tsx · Lỗi + Thử lại: error.tsx.

export default async function CeoOverviewPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  const session = await requirePermissionOrForbidden(...CEO_PAGE_PERMISSIONS);

  const params = await searchParams;
  // Link cũ của Điều hành (/ceo?from=…&to=…&team=…, không có tab) → tab ops.
  const tab = parseCeoTab(params.tab, params);
  const locale = await getBizLocale();
  const bt = bizMessages(locale);

  // Tab "Mục tiêu kinh doanh" (OGS-188): thanh tab hiện ngay; phần số tải trong Suspense (khung chờ không có số).
  if (tab === "goals") {
    return (
      <div className="space-y-5 animate-fade-in">
        <CeoBreadcrumb items={[{ label: bt.header.title, href: "/ceo" }, { label: bt.tabs.goals }]} />
        <CeoHeader
          subtitle={fillTemplate(bt.header.goalsSubtitle, { year: CEO_GOALS_YEAR, prior: CEO_GOALS_YEAR - 1 })}
          active="goals"
          locale={locale}
        />
        <Suspense fallback={<CeoGoalsTabSkeleton label={bt.loading} />}>
          <CeoGoalsTab session={session} locale={locale} />
        </Suspense>
      </div>
    );
  }

  if (CEO_TABS_UNDER_CONSTRUCTION.has(tab)) {
    return (
      <div className="space-y-5 animate-fade-in">
        <CeoBreadcrumb items={[{ label: bt.header.title, href: "/ceo" }, { label: bt.tabs[tab] }]} />
        <CeoHeader subtitle={bt.header.soonSubtitle} active={tab} locale={locale} />
        <CeoTabSoon locale={locale} />
      </div>
    );
  }

  // Tab "Điều hành" (OGS-36): kỳ + Team + Khách đọc từ URL.
  const t = await getTranslations("app.dashboard.ceo.page");
  const today = vnToday();
  const q = parseCeoQuery(params, today);
  // Câu lỗi kỳ theo ngôn ngữ người dùng (OGS-130).
  const qError = await localizeServerError(q.error);
  const [options, overview] = await Promise.all([
    loadFilterOptions(session),
    q.error ? null : resolveFilters(q).then((f) => loadOverview(session, f, today, vnClock(new Date()))),
  ]);
  const allZero =
    overview !== null && Object.values(overview.cards).every((c) => !c.available || c.count === 0);

  return (
    <div className="space-y-5 animate-fade-in">
      <CeoBreadcrumb items={[{ label: bt.header.title, href: "/ceo" }, { label: bt.tabs.ops }]} />
      <CeoHeader subtitle={t("tinhHinhDieuHanhTheo")} active="ops" locale={locale} />
      <CeoFilterBar
        key={`${q.from}|${q.to}`}
        from={q.from}
        to={q.to}
        team={q.team}
        customer={q.customer}
        error={qError}
        today={today}
        options={options}
      />
      {q.error || !overview ? (
        <CeoFilterError message={qError ?? t("kyKhongHopLe")} />
      ) : (
        <>
          <CeoCards overview={overview} q={q} />
          {allZero && (
            <p className="rounded-lg bg-slate-50 px-4 py-3 text-[13px] text-slate-500">
              {t("kyChuaCoDealDu", { value: periodLabel(q) })}
            </p>
          )}
        </>
      )}
    </div>
  );
}
