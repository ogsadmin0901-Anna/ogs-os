import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getSpace } from "@/actions/spaces";
import { withoutSystemUsers } from "@/lib/system-users-server";
import { WorkReports } from "@/components/charts/work-reports";
import { ReportErrorBoundary } from "@/components/sales/reports/report-error-boundary";
import { parseReportView, toQueryString } from "@/components/sales/reports/report-filters";
import { WorkReportsSkeleton } from "@/components/sales/reports/report-skeleton";
import { ReportsFrame } from "@/components/sales/reports/reports-frame";
import { vnToday } from "@/lib/calendar-time";
import { LeadReportSection } from "@/components/crm/lead-report/lead-report-section";
import { LeadReportSkeleton } from "@/components/crm/lead-report/lead-report-skeleton";
import { parseLeadReportFilters } from "@/lib/crm/lead-report";
import { getTranslations } from "next-intl/server";

// Dashboard của space CRM: "Khai thác KH" (mặc định — dashboard lead, mọi thành viên; docs/specs/CRM-lead-dashboard.md) |
// "Công việc" (biểu đồ sprint), chọn bằng ?view=lead|work. Space khác không có Dashboard.

type SearchParams = Record<string, string | string[] | undefined>;

export default async function DashboardPage({ params, searchParams }: { params: Promise<{ spaceId: string }>; searchParams: Promise<SearchParams> }) {
  const t = await getTranslations("app.dashboard.spaces.spaceId.dashboard.page");
  const [{ spaceId }, sp] = await Promise.all([params, searchParams]);
  const space = await getSpace(spaceId);
  if (space?.type !== "CRM") notFound();

  // Bộ lọc người (PIC / người mang lead): không gồm tài khoản hệ thống (admin) — dữ liệu của họ vẫn hiện trong báo cáo.
  const members = await withoutSystemUsers(
    space.members
      .map((m) => ({ id: m.user.id, name: m.user.name, avatarUrl: m.user.avatarUrl }))
      .sort((a, b) => a.name.localeCompare(b.name, "vi")),
  );
  const today = vnToday();
  const query = toQueryString(sp);
  const view = parseReportView(sp);

  return (
    <ReportsFrame spaceId={spaceId} spaceName={space.name} query={query} members={members}>
      <ReportErrorBoundary resetKey={query} fallbackMessage={t("coLoiKhiTaiDu")}>
        {view === "lead" ? (
          <Suspense fallback={<LeadReportSkeleton />}>
            <LeadReportSection spaceId={spaceId} filters={parseLeadReportFilters(sp, today)} members={members} />
          </Suspense>
        ) : (
          <Suspense fallback={<WorkReportsSkeleton />}>
            <WorkReports spaceId={spaceId} spaceName={space.name} heading={false} />
          </Suspense>
        )}
      </ReportErrorBoundary>
    </ReportsFrame>
  );
}
