import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { vnToday } from "@/lib/calendar-time";
import { CEO_TABS_UNDER_CONSTRUCTION } from "@/lib/ceo/goal-business-model";
import { bizMessages, fillTemplate } from "@/lib/ceo/goal-business-i18n";
import { getBizLocale } from "@/lib/ceo/goal-business-server";
import { CEO_GOALS_YEAR } from "@/lib/ceo/ceo-goal-cards-model";
import { CeoGoalsTab, CeoGoalsTabSkeleton } from "@/components/ceo/ceo-goals-tab";
import { CeoTasksTab } from "@/components/ceo/ceo-tasks-tab";
import { CeoAiTab } from "@/components/ceo/ceo-ai-tab";
import { requirePermissionOrForbidden } from "@/lib/rbac/forbidden";
import { CEO_PAGE_PERMISSIONS, resolveCeoTab, type RawParams } from "@/lib/ceo/ceo-overview-model";
import { buildOpsSummary, opsHref, opsRows, parseOpsQuery } from "@/lib/ceo/ceo-ops-model";
import { loadCeoApprovals, loadOpsFacts } from "@/lib/ceo/ceo-ops-server";
import { loadClientOverview } from "@/lib/ceo/ceo-clients-server";
import { financeViewerOf } from "@/lib/finance/finance-access";
import { V63_HREF } from "@/lib/app-shell/v63-nav-model";
import { CeoBreadcrumb, CeoHeader, CeoTabSoon } from "@/components/ceo/ceo-ui";
import { CeoOpsFilter } from "@/components/ceo/ceo-ops-filter";
import { CeoOpsView, type OpsViewData } from "@/components/ceo/ceo-ops-view";
import { CeoClientsView } from "@/components/ceo/ceo-clients-view";
import { OtReportPanel } from "@/components/attendance/ot-report-panel";
import { currentVnMonth, monthKey } from "@/lib/attendance/attendance-model";
import { canLockOtPeriod } from "@/lib/attendance/ot-model";
import { loadOtDepartmentOptions, otActorOf } from "@/lib/attendance/ot-server";

// Tổng quan CEO = mục menu "CEO Overview" của V6.3 (OGS-188): 6 tab theo Mockup V6.3 — Mục tiêu kinh doanh (mặc định, /ceo hoặc
// ?tab=goals) · Điều hành (?tab=ops — OGS-190) · Client Overview (?tab=clients — OGS-190) · Tasks Performance (?tab=tasks — OGS-191) ·
// AI-Powered Management (?tab=ai — OGS-192) · Chấm công & OT (?tab=attendance — OGS-193: dùng chung màn Báo cáo OtReportPanel của
// /attendance; API báo cáo / xuất tự kiểm quyền OGS-195, nút Khoá kỳ chỉ People). ?tab= lạ → Mục tiêu kinh doanh; link cũ không có tab mà mang bộ lọc của tab
// Điều hành (?from=…, ?month=…) → Điều hành (resolveCeoTab).
// Quyền: máy chủ kiểm TRƯỚC khi đọc tab / nạp gì — cần ceo.overview hoặc ceo.view (Admin qua bypass); thiếu → HTTP 403 thật. Số tiền
// (5 thẻ, danh sách, tổng quá hạn, cột Doanh thu) cần thêm finance.view — thiếu thì không đọc số tiền nào.
// Đang tải: loading.tsx · Lỗi + Thử lại: error.tsx.

export default async function CeoOverviewPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  const session = await requirePermissionOrForbidden(...CEO_PAGE_PERMISSIONS);

  const params = await searchParams;
  const tab = resolveCeoTab(params);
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

  // Tab "AI-Powered Management" (OGS-192): cảnh báo Project / Finance / Commerce tính mới mỗi lần mở tab — nội dung trong component riêng.
  if (tab === "ai") return <CeoAiTab session={session} locale={locale} />;

  // Tab "Chấm công & OT" (OGS-193): đúng màn Báo cáo của trang Chấm công & OT (không làm màn thứ hai). Số liệu tải qua
  // /api/v1/attendance/ot/report (quyền OGS-195: vai People / CEO + khoá ot.report) — không dùng cache.
  if (tab === "attendance") {
    const now = new Date();
    const [departments, actor] = await Promise.all([loadOtDepartmentOptions(), otActorOf(session.user.id)]);
    return (
      <div className="space-y-5 animate-fade-in">
        <CeoBreadcrumb items={[{ label: bt.header.title, href: "/ceo" }, { label: bt.tabs.attendance }]} />
        <CeoHeader subtitle={bt.header.attendanceSubtitle} active="attendance" locale={locale} />
        <OtReportPanel currentPeriod={monthKey(currentVnMonth(now))} departments={departments} canLock={canLockOtPeriod(actor)} />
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

  const today = vnToday();

  // Tab "Tasks Performance" (OGS-191) — toàn bộ nội dung trong component riêng.
  if (tab === "tasks") return <CeoTasksTab session={session} params={params} today={today} locale={locale} />;

  const finance = await financeViewerOf(session.user.id);

  // Tab "Client Overview" (OGS-190): khách theo 5 trạng thái + doanh thu từ đầu năm đến nay.
  if (tab === "clients") {
    const t = await getTranslations("components.ceo.clientsTab");
    const data = await loadClientOverview(session, today, finance.canView);
    return (
      <div className="space-y-5 animate-fade-in">
        <CeoBreadcrumb items={[{ label: bt.header.title, href: "/ceo" }, { label: bt.tabs.clients }]} />
        <CeoHeader subtitle={t("phuDeTab")} active="clients" locale={locale} />
        <CeoClientsView data={data} locale={locale} clientsHref={V63_HREF.clients} />
      </div>
    );
  }

  // Tab "Điều hành" (OGS-190): Tháng + Trạng thái HĐ trên URL; 5 thẻ tiền + danh sách của thẻ đang mở + Chờ CEO duyệt + ghi chú công nợ.
  const t = await getTranslations("components.ceo.ops");
  const q = parseOpsQuery(params, today);
  const [facts, approvals] = await Promise.all([finance.canView ? loadOpsFacts(q) : Promise.resolve(null), loadCeoApprovals(session)]);
  const data: OpsViewData = {
    q,
    money: facts ? { summary: buildOpsSummary(facts, q, today), list: q.card ? opsRows(q.card, facts, q, today) : null } : null,
    approvals,
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <CeoBreadcrumb
        items={[
          { label: bt.header.title, href: "/ceo" },
          { label: bt.tabs.ops, href: opsHref({ month: q.month, status: q.status }) },
          ...(q.card ? [{ label: t(`cards.${q.card}`) }] : []),
        ]}
      />
      <CeoHeader subtitle={t("phuDeTab")} active="ops" locale={locale} />
      <CeoOpsFilter month={q.month} status={q.status} card={q.card} today={today} />
      <CeoOpsView data={data} locale={locale} />
    </div>
  );
}
