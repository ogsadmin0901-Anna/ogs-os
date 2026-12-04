import { getLeadReport } from "@/actions/crm-lead-report";
import { getLeadOptions } from "@/actions/crm-leads";
import type { LeadReportFilters } from "@/lib/crm/lead-report";
import type { ReportPerson } from "@/components/sales/reports/reports-frame";
import { LeadReportView } from "@/components/crm/lead-report/lead-report-view";

// Server component: tải dashboard Khai thác KH theo bộ lọc trên URL (nằm trong <Suspense> + ReportErrorBoundary).

export async function LeadReportSection({ spaceId, filters, members }: { spaceId: string; filters: LeadReportFilters; members: ReportPerson[] }) {
  const [report, options] = await Promise.all([getLeadReport(spaceId, filters), getLeadOptions(spaceId)]);
  return <LeadReportView spaceId={spaceId} report={report} filters={filters} options={options} members={members} />;
}
