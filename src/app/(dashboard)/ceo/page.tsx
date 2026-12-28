import { Suspense } from "react";
import { cookies } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { vnToday } from "@/lib/calendar-time";
import { requireAuth } from "@/lib/require-auth";
import { canUseCeoRadar } from "@/lib/ceo/ceo-access-server";
import { CEO_TABS_UNDER_CONSTRUCTION } from "@/lib/ceo/goal-business-model";
import { bizMessages } from "@/lib/ceo/goal-business-i18n";
import { getBizLocale } from "@/lib/ceo/goal-business-server";
import { CEO_PERIOD_COOKIE, CEO_PERIOD_PARAM, ceoPeriodParam, resolveCeoPeriod } from "@/lib/ceo/ceo-period-model";
import { CeoRadarSkeleton, CeoRadarTab } from "@/components/ceo/radar/ceo-radar-tab";
import { CeoPlanTab } from "@/components/ceo/radar/ceo-plan-tab";
import { CeoTasksTab } from "@/components/ceo/ceo-tasks-tab";
import { CeoAiTab } from "@/components/ceo/ceo-ai-tab";
import { ceoLegacyRedirect, resolveCeoTab, type RawParams } from "@/lib/ceo/ceo-overview-model";
import { buildOpsSummary, opsRows, parseOpsQuery } from "@/lib/ceo/ceo-ops-model";
import { loadCeoApprovals, loadOpsFacts } from "@/lib/ceo/ceo-ops-server";
import { loadClientOverview } from "@/lib/ceo/ceo-clients-server";
import { financeViewerOf } from "@/lib/finance/finance-access";
import { V63_HREF } from "@/lib/app-shell/v63-nav-model";
import { CeoHeader, CeoTabSoon, type CeoShellData } from "@/components/ceo/ceo-ui";
import { CeoOpsFilter } from "@/components/ceo/ceo-ops-filter";
import { CeoOpsView, type OpsViewData } from "@/components/ceo/ceo-ops-view";
import { CeoClientsView } from "@/components/ceo/ceo-clients-view";
import { OtReportPanel } from "@/components/attendance/ot-report-panel";
import { currentVnMonth, monthKey } from "@/lib/attendance/attendance-model";
import { canLockOtPeriod } from "@/lib/attendance/ot-model";
import { loadOtDepartmentOptions, otActorOf } from "@/lib/attendance/ot-server";

// CEO Command Center (/ceo — OGS-337, đợt 2 của TASK-0382) = mục menu "Tổng quan CEO". 7 tab đúng thứ tự spec:
//   Mục tiêu kinh doanh (mặc định, /ceo hoặc ?tab=goals — OGS-338: 5 khối gập A–E + Mô phỏng 01–03; OGS-339: + Cài đặt Radar ở cuối) ·
//   CEO Radar (?tab=radar — OGS-339: chỉ xem — thẻ KPI, 3 biểu đồ, Việc cần CEO xử lý; số = số tab 1 cùng kỳ) ·
//   Dòng tiền & Công nợ (?tab=cash — nội dung tab Điều hành cũ OGS-190: 5 thẻ tiền, ô Tháng riêng) · Danh mục khách hàng (?tab=clients —
//   OGS-190) · Hiệu suất công việc (?tab=tasks — OGS-191, ô Tháng riêng) · Nhân sự & Năng lực (?tab=people — báo cáo Chấm công & OT
//   OGS-193, dùng chung OtReportPanel của /attendance) · Quản trị bằng AI (?tab=ai — OGS-192).
// Link cũ: ?tab=ops → cash, ?tab=attendance → people, link chỉ có bộ lọc tháng (không có tab) → cash (đổi URL — ceoLegacyRedirect);
// /ceo/list → ?tab=cash. ?tab= lạ → Mục tiêu kinh doanh.
// Quyền (Anna chốt 28/12): máy chủ kiểm TRƯỚC khi đọc tab / nạp gì — CHỈ CEO V6.3 có khoá ceo.radar (luật CEO Radar, canUseCeoRadar);
// Admin, vai khác, người được cấp tay ceo.view / ceo.overview → HTTP 403 thật. Số tiền của tab Dòng tiền / Danh mục khách hàng vẫn cần
// thêm finance.view như cũ. API báo cáo OT (/api/v1/attendance/ot/report) dùng chung với trang Chấm công & OT → giữ quyền cũ.
// Dùng chung mọi tab: bộ chọn kỳ (?ky= + cookie — ceo-period-model.ts; hiện Mục tiêu kinh doanh + Radar theo kỳ chung) + hộp "Chờ CEO
// duyệt".
// Đang tải: loading.tsx · Lỗi + Thử lại: error.tsx.

export default async function CeoOverviewPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  const session = await requireAuth();
  if (!(await canUseCeoRadar(session))) forbidden();

  const params = await searchParams;
  const legacy = ceoLegacyRedirect(params);
  if (legacy) redirect(legacy);

  const tab = resolveCeoTab(params);
  const today = vnToday();
  const period = resolveCeoPeriod(params[CEO_PERIOD_PARAM], (await cookies()).get(CEO_PERIOD_COOKIE)?.value, today);
  const [locale, approvals] = await Promise.all([getBizLocale(), loadCeoApprovals(session)]);
  const bt = bizMessages(locale);
  const shell: CeoShellData = {
    period: ceoPeriodParam(period),
    today,
    periodLinked: tab === "radar" || tab === "goals" || CEO_TABS_UNDER_CONSTRUCTION.has(tab),
    approvals,
    approvalsOpen: params.approvals === "open",
  };

  // Tab chưa có nội dung (hiện không còn tab nào — OGS-338 làm xong Mục tiêu kinh doanh): tên tab + "Tab này đang được làm".
  if (CEO_TABS_UNDER_CONSTRUCTION.has(tab)) {
    return (
      <div className="space-y-5 animate-fade-in">
        <CeoHeader subtitle={bt.header.soonSubtitle} active={tab} locale={locale} shell={shell} />
        <CeoTabSoon tab={tab} locale={locale} />
      </div>
    );
  }

  // Tab "Mục tiêu kinh doanh" (OGS-338): thanh tab hiện ngay, 5 khối gập A–E tải trong Suspense theo kỳ của bộ chọn chung.
  if (tab === "goals") {
    return (
      <div className="space-y-5 animate-fade-in">
        <CeoHeader subtitle={bt.header.planSubtitle} active="goals" locale={locale} shell={shell} />
        <Suspense key={shell.period} fallback={<CeoRadarSkeleton label={bt.radarLoading} />}>
          <CeoPlanTab session={session} period={period} />
        </Suspense>
      </div>
    );
  }

  // Tab "CEO Radar" (OGS-303 / OGS-339): thanh tab hiện ngay, phần số tải trong Suspense theo kỳ của bộ chọn chung.
  if (tab === "radar") {
    return (
      <div className="space-y-5 animate-fade-in">
        <CeoHeader subtitle={bt.header.radarSubtitle} active="radar" locale={locale} shell={shell} />
        <Suspense key={shell.period} fallback={<CeoRadarSkeleton label={bt.radarLoading} />}>
          <CeoRadarTab session={session} period={period} approvals={approvals} />
        </Suspense>
      </div>
    );
  }

  // Tab "Quản trị bằng AI" (OGS-192): cảnh báo Project / Finance / Commerce tính mới mỗi lần mở tab — nội dung trong component riêng.
  if (tab === "ai") return <CeoAiTab session={session} locale={locale} shell={shell} />;

  // Tab "Nhân sự & Năng lực" (tạm = báo cáo Chấm công & OT — OGS-193): đúng màn Báo cáo của trang Chấm công & OT (không làm màn thứ hai).
  // Số liệu tải qua /api/v1/attendance/ot/report (quyền OGS-195: vai People / CEO + khoá ot.report — dùng chung, giữ quyền cũ).
  if (tab === "people") {
    const now = new Date();
    const [departments, actor] = await Promise.all([loadOtDepartmentOptions(), otActorOf(session.user.id)]);
    return (
      <div className="space-y-5 animate-fade-in">
        <CeoHeader subtitle={bt.header.attendanceSubtitle} active="people" locale={locale} shell={shell} />
        <OtReportPanel currentPeriod={monthKey(currentVnMonth(now))} departments={departments} canLock={canLockOtPeriod(actor)} />
      </div>
    );
  }

  // Tab "Hiệu suất công việc" (OGS-191) — toàn bộ nội dung trong component riêng (ô Tháng riêng).
  if (tab === "tasks") return <CeoTasksTab session={session} params={params} today={today} locale={locale} shell={shell} />;

  const finance = await financeViewerOf(session.user.id);

  // Tab "Danh mục khách hàng" (OGS-190): khách theo 5 trạng thái + doanh thu từ đầu năm đến nay.
  if (tab === "clients") {
    const t = await getTranslations("components.ceo.clientsTab");
    const data = await loadClientOverview(session, today, finance.canView);
    return (
      <div className="space-y-5 animate-fade-in">
        <CeoHeader subtitle={t("phuDeTab")} active="clients" locale={locale} shell={shell} />
        <CeoClientsView data={data} locale={locale} clientsHref={V63_HREF.clients} />
      </div>
    );
  }

  // Tab "Dòng tiền & Công nợ" (nội dung tab Điều hành cũ — OGS-190): Tháng + Trạng thái HĐ trên URL; 5 thẻ tiền + danh sách của thẻ đang
  // mở + ghi chú công nợ.
  const t = await getTranslations("components.ceo.ops");
  const q = parseOpsQuery(params, today);
  const facts = finance.canView ? await loadOpsFacts(q) : null;
  const data: OpsViewData = {
    q,
    money: facts ? { summary: buildOpsSummary(facts, q, today), list: q.card ? opsRows(q.card, facts, q, today) : null } : null,
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <CeoHeader subtitle={t("phuDeTab")} active="cash" locale={locale} shell={shell} />
      <CeoOpsFilter month={q.month} status={q.status} card={q.card} today={today} />
      <CeoOpsView data={data} locale={locale} />
    </div>
  );
}
