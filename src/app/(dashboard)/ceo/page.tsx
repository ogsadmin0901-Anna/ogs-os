import { Suspense } from "react";
import { forbidden } from "next/navigation";
import { vnToday } from "@/lib/calendar-time";
import { parseCeoTab } from "@/lib/ceo/goal-business-model";
import { bizMessages } from "@/lib/ceo/goal-business-i18n";
import { getBizLocale } from "@/lib/ceo/goal-business-server";
import { CeoGoalsTab, CeoGoalsTabSkeleton } from "@/components/ceo/ceo-goals-tab";
import { CeoTasksTab } from "@/components/ceo/ceo-tasks-tab";
import { ceoPageAccess } from "@/lib/ceo/ceo-access";
import { parseCeoQuery, periodLabel, vnClock, type RawParams } from "@/lib/ceo/ceo-overview-model";
import { loadFilterOptions, loadOverview, resolveFilters } from "@/lib/ceo/ceo-queries";
import { CeoBreadcrumb, CeoFilterError, CeoHeader, CeoNoAccess } from "@/components/ceo/ceo-ui";
import { CeoFilterBar } from "@/components/ceo/ceo-filter-bar";
import { CeoCards } from "@/components/ceo/ceo-cards";
import { localizeServerError } from "@/i18n/server-errors.server";
import { getTranslations } from "next-intl/server";

// Tổng quan CEO – tab Điều hành (OGS-36, spec 03.1) + tab Mục tiêu kinh doanh (?tab=goals — OGS-78, spec 03.2) + tab Tasks Performance
// (?tab=tasks — OGS-191). Mục menu riêng theo quyền "Xem Tổng quan CEO" (trang chủ nhân viên giữ nguyên).
// Kỳ + Team + Khách đọc từ URL. Máy chủ kiểm quyền TRƯỚC khi nạp gì; không có quyền → màn "Không có quyền", không có dữ liệu.
// Đang tải: loading.tsx · Lỗi + Thử lại: error.tsx.

export default async function CeoOverviewPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  const t = await getTranslations("app.dashboard.ceo.page");
  const { session, allowed } = await ceoPageAccess();
  const params = await searchParams;
  // Cổng quyền chạy TRƯỚC khi đọc dữ liệu → gõ thẳng ?tab=goals mà không có quyền cũng chỉ thấy màn "Không có quyền" (OGS-78 AC4).
  // Tab Tasks Performance (OGS-191 AC5): trả 403 thật (forbidden()).
  if (!allowed && parseCeoTab(params.tab) === "tasks") forbidden();
  if (!allowed) return <CeoNoAccess />;

  const today = vnToday();
  const locale = await getBizLocale();

  // Tab "Tasks Performance" (OGS-191) — toàn bộ nội dung trong component riêng.
  if (parseCeoTab(params.tab) === "tasks") return <CeoTasksTab session={session} params={params} today={today} locale={locale} />;

  // Tab "Mục tiêu kinh doanh" (OGS-78, spec 03.2). Thanh tab hiện ngay; phần số tải trong Suspense (khung chờ không có số).
  if (parseCeoTab(params.tab) === "goals") {
    const t = bizMessages(locale);
    return (
      <div className="space-y-5 animate-fade-in">
        <CeoBreadcrumb items={[{ label: t.header.title, href: "/ceo" }, { label: t.tabs.goals }]} />
        <CeoHeader subtitle={t.header.goalsSubtitle} active="goals" locale={locale} />
        <Suspense fallback={<CeoGoalsTabSkeleton label={t.loading} />}>
          <CeoGoalsTab session={session} today={today} locale={locale} />
        </Suspense>
      </div>
    );
  }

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
      <CeoBreadcrumb items={[{ label: t("tongQuanCEO") }]} />
      <CeoHeader subtitle={t("tinhHinhDieuHanhTheo")} locale={locale} />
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
