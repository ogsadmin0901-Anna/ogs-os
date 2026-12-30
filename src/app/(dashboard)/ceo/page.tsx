import { Suspense } from "react";
import { cookies } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { vnToday } from "@/lib/calendar-time";
import { requireAuth } from "@/lib/require-auth";
import { canUseCeoRadar } from "@/lib/ceo/ceo-access-server";
import { CEO_TABS_UNDER_CONSTRUCTION, type CeoTab } from "@/lib/ceo/goal-business-model";
import { bizMessages } from "@/lib/ceo/goal-business-i18n";
import { getBizLocale } from "@/lib/ceo/goal-business-server";
import { CEO_PERIOD_COOKIE, CEO_PERIOD_PARAM, ceoPeriodParam, ceoPeriodRange, resolveCeoPeriod } from "@/lib/ceo/ceo-period-model";
import { CeoRadarSkeleton, CeoRadarTab } from "@/components/ceo/radar/ceo-radar-tab";
import { CeoPlanTab } from "@/components/ceo/radar/ceo-plan-tab";
import { PlanSkeleton } from "@/components/ceo/radar/plan-ui";
import { CeoTasksTab } from "@/components/ceo/ceo-tasks-tab";
import { legacyTasksKy } from "@/lib/ceo/ceo-tasks-model";
import { CeoAiTab } from "@/components/ceo/ceo-ai-tab";
import { ceoLegacyRedirect, resolveCeoTab, type RawParams } from "@/lib/ceo/ceo-overview-model";
import { contractStatusFromCode, isOpsCard, legacyOpsKy, opsHref, parseOpsQuery } from "@/lib/ceo/ceo-ops-model";
import { financeViewerOf } from "@/lib/finance/finance-access";
import { V63_HREF } from "@/lib/app-shell/v63-nav-model";
import { CeoHeader, CeoTabSoon, type CeoShellData } from "@/components/ceo/ceo-ui";
import { CeoCashTab } from "@/components/ceo/ceo-cash-tab";
import { CeoCashSkeleton } from "@/components/ceo/ceo-cash-view";
import { CeoTabHero } from "@/components/ceo/ceo-tab-hero";
import { CeoClientsSkeleton } from "@/components/ceo/ceo-clients-view";
import { CeoClientsTab } from "@/components/ceo/ceo-clients-tab";
import { CeoPeopleSkeleton, CeoPeopleTab } from "@/components/ceo/people/ceo-people-tab";

// CEO Command Center (/ceo — OGS-337, đợt 2 của TASK-0382) = mục menu "Tổng quan CEO". 7 tab đúng thứ tự spec:
//   Mục tiêu kinh doanh (mặc định, /ceo hoặc ?tab=goals — OGS-338: 5 khối gập A–E + Mô phỏng 01–03; OGS-339: + Cài đặt Radar ở cuối) ·
//   CEO Radar (?tab=radar — OGS-339: chỉ xem — thẻ KPI, 3 biểu đồ, Việc cần CEO xử lý; số = số tab 1 cùng kỳ) ·
//   Dòng tiền & Công nợ (?tab=cash — OGS-340 số + OGS-361 giao diện theo mockup: banner, 4 thẻ số, Cashflow / AR Aging,
//   Ngân sách & dự báo / Chờ xử lý, Công nợ theo khách; dưới: lọc Trạng thái HĐ, 5 thẻ, Top 5 cần chi) ·
//   Danh mục khách hàng (?tab=clients — OGS-190 / OGS-341: KPI, biểu đồ đóng góp doanh thu + Pipeline, bảng 5 trạng thái, bảng khách có
//   lọc; theo kỳ chung, doanh thu = Tab 1) · Hiệu suất công việc (?tab=tasks — OGS-191 → OGS-342 theo mockup: KPI, Delivery, Điểm nghẽn,
//   bảng theo PIC, khối Agent; theo kỳ chung, mỗi số mở trang Công việc đúng danh sách) · Nhân sự & Năng lực (?tab=people —
//   OGS-343: theo kỳ chung — số người theo vai so với kịch bản Base, chuyên cần, giờ OT; dưới cùng khối Báo cáo OT dùng chung OtReportPanel
//   của /attendance) · Quản trị bằng AI (?tab=ai — OGS-192 → OGS-344 theo mockup: KPI Agent, biểu đồ Thành công/Lỗi, Risk alerts,
//   bảng Agent registry theo kỳ chung; khối cảnh báo cũ giữ bên dưới).
// OGS-380: cả 7 tab cùng 1 phần đầu (CeoTabHero — khung của tab Dòng tiền & Công nợ): thanh tab → «TỔNG QUAN CEO · <tab>» + tiêu đề + dòng
// phụ | Kỳ báo cáo + Làm mới, vẽ ngay ngoài Suspense; phần số tải sau. Hộp «Chờ CEO duyệt» đã bỏ ở mọi tab (Anna 29/12) — việc chờ duyệt xem
// ở «Chờ tôi duyệt» (Hộp xử lý của trang Công việc). Link cũ có ?approvals=open / #ceo-approvals vẫn mở được tab, chỉ không cuộn tới đâu.
// Link cũ: ?tab=ops → cash, ?tab=attendance → people, link chỉ có bộ lọc tháng (không có tab) → cash (đổi URL — ceoLegacyRedirect);
// /ceo/list → ?tab=cash. ?tab= lạ → Mục tiêu kinh doanh.
// Quyền (Anna chốt 28/12): máy chủ kiểm TRƯỚC khi đọc tab / nạp gì — CHỈ CEO V6.3 có khoá ceo.radar (luật CEO Radar, canUseCeoRadar);
// Admin, vai khác, người được cấp tay ceo.view / ceo.overview → HTTP 403 thật. Số tiền của tab Dòng tiền / Danh mục khách hàng vẫn cần
// thêm finance.view như cũ. API báo cáo OT (/api/v1/attendance/ot/report) dùng chung với trang Chấm công & OT → giữ quyền cũ.
// Dùng chung mọi tab: bộ chọn kỳ (?ky= + cookie — ceo-period-model.ts) trong phần đầu chung CeoTabHero.
// Đang tải: loading.tsx · Lỗi + Thử lại: error.tsx.

export default async function CeoOverviewPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  const session = await requireAuth();
  if (!(await canUseCeoRadar(session))) forbidden();

  const params = await searchParams;
  const legacy = ceoLegacyRedirect(params);
  if (legacy) redirect(legacy);

  const tab = resolveCeoTab(params);
  // OGS-340: link cũ của tab Dòng tiền (?month=YYYY-MM / ?year=YYYY, ô Tháng riêng đã bỏ) → kỳ chung tương ứng (?ky=).
  const legacyKy = tab === "cash" && !params[CEO_PERIOD_PARAM] ? legacyOpsKy(params) : null;
  if (legacyKy) {
    const card = Array.isArray(params.card) ? params.card[0] : params.card;
    const status = Array.isArray(params.status) ? params.status[0] : params.status;
    redirect(opsHref({ ky: legacyKy, status: contractStatusFromCode(status ?? ""), card: isOpsCard(card) ? card : null }));
  }
  // OGS-342: link cũ của tab Hiệu suất công việc (?month=YYYY-MM / ?year=YYYY, ô Tháng riêng đã bỏ) → kỳ chung cùng tháng / năm (?ky=).
  const legacyTasks = tab === "tasks" && !params[CEO_PERIOD_PARAM] ? legacyTasksKy(params) : null;
  if (legacyTasks) redirect(`/ceo?tab=tasks&${CEO_PERIOD_PARAM}=${legacyTasks}`);
  const today = vnToday();
  const period = resolveCeoPeriod(params[CEO_PERIOD_PARAM], (await cookies()).get(CEO_PERIOD_COOKIE)?.value, today);
  const locale = await getBizLocale();
  const bt = bizMessages(locale);
  const shell: CeoShellData = { period: ceoPeriodParam(period), today };
  /** Phần đầu chung của tab (OGS-380) — tiêu đề / dòng phụ lấy từ chữ của từng tab. */
  const hero = (key: Exclude<CeoTab, "tasks" | "ai">, title: string, desc: string) => (
    <CeoTabHero tab={key} locale={locale} title={title} desc={desc} period={shell.period} today={today} />
  );

  // Tab chưa có nội dung (hiện không còn tab nào — OGS-338 làm xong Mục tiêu kinh doanh): tên tab + "Tab này đang được làm".
  if (CEO_TABS_UNDER_CONSTRUCTION.has(tab)) {
    return (
      <div className="space-y-5 animate-fade-in">
        <CeoHeader subtitle={bt.header.soonSubtitle} active={tab} locale={locale} shell={shell} />
        <CeoTabSoon tab={tab} locale={locale} />
      </div>
    );
  }

  // Tab "Mục tiêu kinh doanh" (OGS-338 → OGS-362 theo mockup, nền sáng): thanh tab + phần đầu chung hiện ngay; banner → 4 thẻ số → … →
  // Cài đặt Radar tải trong Suspense theo kỳ của bộ chọn chung.
  if (tab === "goals") {
    const t = await getTranslations("components.ceo.plan.hero");
    return (
      <div className="space-y-5 animate-fade-in">
        <CeoHeader subtitle={bt.header.planSubtitle} active="goals" locale={locale} shell={shell} />
        {hero("goals", t("title"), t("desc"))}
        <div className="ceo-plan">
          <Suspense key={shell.period} fallback={<PlanSkeleton label={bt.radarLoading} />}>
            <CeoPlanTab session={session} period={period} />
          </Suspense>
        </div>
      </div>
    );
  }

  // Tab "CEO Radar" (OGS-303 / OGS-339 → OGS-363 theo mockup, nền sáng): thanh tab + phần đầu chung hiện ngay; banner → 4 thẻ số → 2 hàng
  // thẻ → ô dẫn Tab 1 → khối OS giữ tải trong Suspense theo kỳ của bộ chọn chung.
  if (tab === "radar") {
    const t = await getTranslations("components.ceo.radar.tab2.hero");
    return (
      <div className="space-y-5 animate-fade-in">
        <CeoHeader subtitle={bt.header.radarSubtitle} active="radar" locale={locale} shell={shell} />
        {hero("radar", t("title"), t("desc"))}
        <div className="ceo-mock ceo-radar">
          <Suspense key={shell.period} fallback={<CeoRadarSkeleton label={bt.radarLoading} />}>
            <CeoRadarTab session={session} period={period} />
          </Suspense>
        </div>
      </div>
    );
  }

  // Tab "Quản trị bằng AI" (OGS-192 → OGS-344 theo mockup): phần đầu chung → số Agent theo kỳ chung + Risk alerts → khối cảnh báo cũ (Tất cả
  // cảnh báo) — nội dung trong component riêng.
  if (tab === "ai") return <CeoAiTab session={session} locale={locale} shell={shell} />;

  // Tab "Nhân sự & Năng lực" (OGS-343 theo mockup Tab 6, nền sáng, chỉ xem): thanh tab + phần đầu chung hiện ngay; banner →
  // 4 thẻ số → Workload theo role / Attendance & OT → bảng Capacity theo vai trò → khối Báo cáo OT (OtReportPanel dùng chung trang Chấm
  // công & OT, ô Tháng riêng) tải trong Suspense theo kỳ của bộ chọn chung. Không có số lương / tiền nào, không có nút sửa dữ liệu nhân sự.
  if (tab === "people") {
    const t = await getTranslations("components.ceo.people.hero");
    return (
      <div className="space-y-5 animate-fade-in">
        <CeoHeader subtitle={bt.header.attendanceSubtitle} active="people" locale={locale} shell={shell} />
        {hero("people", t("title"), t("desc"))}
        <div className="ceo-people" data-ceo-people>
          <Suspense key={shell.period} fallback={<CeoPeopleSkeleton label={bt.peopleLoading} />}>
            <CeoPeopleTab session={session} period={period} />
          </Suspense>
        </div>
      </div>
    );
  }

  // Tab "Hiệu suất công việc" (OGS-191 → OGS-342 theo mockup, nền sáng): thanh tab + phần đầu chung hiện ngay, phần số tải trong Suspense
  // theo kỳ chung — toàn bộ nội dung trong component riêng.
  if (tab === "tasks") return <CeoTasksTab session={session} period={period} today={today} locale={locale} shell={shell} />;

  const finance = await financeViewerOf(session.user.id);

  // Tab "Danh mục khách hàng" (OGS-190 → OGS-341; OGS-380: khung như tab Dòng tiền — thanh tab + phần đầu chung hiện ngay, Kỳ chỉ 1 lần):
  // phần số tải trong Suspense theo kỳ chung. Số tiền (doanh thu = đúng nguồn Tab 1) chỉ đọc khi có finance.view; không có → chỉ số khách.
  if (tab === "clients") {
    const t = await getTranslations("components.ceo.clientsTab");
    return (
      <div className="space-y-5 animate-fade-in">
        <CeoHeader subtitle={t("phuDeTab")} active="clients" locale={locale} shell={shell} />
        {hero("clients", t("hero.tieuDe"), t("hero.moTa"))}
        <Suspense key={shell.period} fallback={<CeoClientsSkeleton label={t("dangTai")} />}>
          <CeoClientsTab session={session} period={period} today={today} canViewMoney={finance.canView} locale={locale} clientsHref={V63_HREF.clients} />
        </Suspense>
      </div>
    );
  }

  // Tab "Dòng tiền & Công nợ" (OGS-340 → OGS-361 theo mockup): kỳ chung + Trạng thái HĐ (5 thẻ) trên URL. Phần đầu chung hiện ngay; phần số
  // (banner → 4 thẻ → biểu đồ → Chờ xử lý → Công nợ theo khách → phần giữ của OS) tải trong Suspense theo kỳ. Không có finance.view → câu
  // báo, không đọc / hiện số tiền nào.
  const t = await getTranslations("components.ceo.ops");
  const th = await getTranslations("components.ceo.cash.hero");
  const range = ceoPeriodRange(period);
  const q = parseOpsQuery(params, { from: range.from, to: range.to, months: range.months }, shell.period);

  return (
    <div className="space-y-5 animate-fade-in">
      <CeoHeader subtitle={t("phuDeTab")} active="cash" locale={locale} shell={shell} />
      {hero("cash", th("tieuDe"), th("moTa"))}
      {finance.canView ? (
        <Suspense key={`${shell.period}|${q.status ?? ""}`} fallback={<CeoCashSkeleton label={t("dangTaiSo")} />}>
          <CeoCashTab session={session} period={period} q={q} today={today} locale={locale} />
        </Suspense>
      ) : (
        <p role="note" className="rounded-xl border border-os-line bg-os-surface px-4 py-6 text-center text-[13px] text-os-muted" data-ceo-cash-no-money>
          {t("canQuyenFinance")}
        </p>
      )}
    </div>
  );
}
