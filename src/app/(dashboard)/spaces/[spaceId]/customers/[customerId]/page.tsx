import { Suspense } from "react";
import { notFound, unstable_rethrow } from "next/navigation";
import { getPipelineStages } from "@/actions/crm";
import { getLeadOptions } from "@/actions/crm-leads";
import { getCustomerProfile } from "@/actions/crm-customer-profile";
import { getCustomerCampaigns } from "@/actions/crm-campaign";
import { getCustomerStageName } from "@/actions/crm-customer-stages";
import { getSpaceAccess } from "@/lib/authz";
import { requireAuth } from "@/lib/require-auth";
import { actionErrorMessage } from "@/lib/action-error";
import { getCustomerCustomFields, getCustomerFieldValues } from "@/actions/custom-fields";
import { getCustomerChangeLogs, getCustomerFollowUps } from "@/actions/crm-customer-activities";
import { getCustomer360, getCustomerDeals } from "@/actions/crm-customer-360";
import { getCustomerTimeline } from "@/actions/crm-customer-timeline";
import { getCustomerWork } from "@/actions/crm-customer-work";
import { getWorkItemTypes } from "@/actions/spaces";
import { CommentsSection } from "@/components/comments-section";
import { CrmAccessError } from "@/components/crm/crm-access-error";
import { loadCrmPeople } from "@/components/crm/crm-people";
import { CustomerActivities } from "@/components/sales/customer/customer-activities";
import { CustomerDealsTable } from "@/components/sales/customer/customer-deals-table";
import { CustomerCardHeader } from "@/components/sales/customer/customer-card-header";
import { CustomerChangeLog } from "@/components/sales/customer/customer-change-log";
import { CustomerSidebar } from "@/components/sales/customer/customer-sidebar";
import { CustomerTabSkeleton } from "@/components/sales/customer/customer-skeletons";
import { CARD } from "@/components/sales/customer/customer-styles";
import { CustomerTabBar } from "@/components/sales/customer/customer-tab-bar";
import {
  CUSTOMER_TABPANEL_ID,
  customerTabId,
  parseComposerMode,
  parseCustomerTab,
  type ComposerMode,
  type CustomerTab,
} from "@/components/sales/customer/customer-tabs";
import { CustomerTimelinePanel } from "@/components/sales/customer/customer-timeline-panel";
import { CustomerLinkedWorkPanel } from "@/components/sales/customer/customer-linked-work-panel";
import { vnDateOnly } from "@/lib/vn-time";

// Thẻ khách hàng kiểu Bitrix24 — "khách hàng là trung tâm" (docs/crm-sales/DESIGN.md):
// đầu thẻ (tên, liên hệ, thao tác) · cột trái dính (chỉ số, thông tin sửa tại chỗ, trường tuỳ chỉnh, lịch sử) ·
// cột phải nhiều tab (URL ?tab=): Dòng thời gian (khung soạn + việc cần làm + lịch sử) · Deal · Hoạt động · Bình luận ·
// Lịch sử thay đổi. Quyền: THÀNH VIÊN space CRM (server kiểm lại từng action).

type Params = Promise<{ spaceId: string; customerId: string }>;
type SearchParams = Promise<{ tab?: string; new?: string; compose?: string }>;

export default async function CustomerDetailPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ spaceId, customerId }, sp] = await Promise.all([params, searchParams]);
  const tab = parseCustomerTab(sp.tab);
  let shell: Awaited<ReturnType<typeof loadShell>>;
  try {
    shell = await loadShell(spaceId, customerId);
  } catch (err) {
    unstable_rethrow(err);
    return <CrmAccessError title="Không mở được khách hàng" message={actionErrorMessage(err)} />;
  }
  if (!shell) notFound();
  const { summary, people, dealTypeId, stages, customFields, fieldValues, recentChanges } = shell;

  const base = `/spaces/${spaceId}/customers/${customerId}`;
  const members = people.members.some((m) => m.id === people.me.id) ? people.members : [people.me, ...people.members];
  const counts: Partial<Record<CustomerTab, number>> = {
    deals: summary.metrics.deals.OPEN + summary.metrics.deals.WON + summary.metrics.deals.LOST,
    activities: summary.counts.activities,
    comments: summary.counts.comments,
    history: summary.counts.changes,
  };

  return (
    <div className="space-y-4">
      <CustomerCardHeader spaceId={spaceId} data={summary} dealTypeId={dealTypeId} stages={stages} members={members} />
      <div className="grid items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)]">
        <aside
          aria-label="Tổng quan và thông tin khách hàng"
          className="min-w-0 lg:sticky lg:top-4 lg:-m-1 lg:max-h-[calc(100dvh-5.5rem)] lg:overflow-y-auto lg:overscroll-contain lg:p-1 lg:[scrollbar-width:thin]"
        >
          <CustomerSidebar
            key={customerId}
            base={base}
            data={summary}
            members={members}
            customFields={customFields}
            fieldValues={fieldValues}
            recentChanges={recentChanges}
            leadOptions={shell.leadOptions}
            profile={shell.profile}
            campaigns={shell.campaigns}
            customerStage={shell.customerStage}
            forceInfoOpen={sp.tab === "info"}
          />
        </aside>
        <section aria-label="Tương tác với khách hàng" className="min-w-0 space-y-3">
          <CustomerTabBar base={base} active={tab} counts={counts} alerts={{ overview: summary.counts.overdueFollowUps }} />
          {/* relative + overflow-x-clip: phần tử absolute ẩn (sr-only trong bảng cuộn ngang của tab) không làm tràn ngang cả trang. */}
          <div id={CUSTOMER_TABPANEL_ID} role="tabpanel" aria-labelledby={customerTabId(tab)} className="relative min-w-0 overflow-x-clip [overflow-clip-margin:6px]">
            <Suspense key={`${customerId}:${tab}`} fallback={<CustomerTabSkeleton tab={tab} />}>
              <TabBody
                tab={tab}
                spaceId={spaceId}
                customerId={customerId}
                meId={people.me.id}
                members={members}
                summary={summary}
                dealTypeId={dealTypeId}
                stages={stages}
                customFields={customFields}
                refNames={shell.leadOptions.sources.map((x) => ({ id: x.id, name: x.name }))}
                openNew={sp.new === "1"}
                composeMode={parseComposerMode(sp.compose)}
              />
            </Suspense>
          </div>
        </section>
      </div>
    </div>
  );
}

async function loadShell(spaceId: string, customerId: string) {
  // Bước 1: kiểm quyền (getCustomer360 — thành viên space CRM) + khách thuộc space.
  const [summary, people, types, stagesRaw] = await Promise.all([
    getCustomer360(spaceId, customerId),
    loadCrmPeople(spaceId),
    getWorkItemTypes(spaceId),
    getPipelineStages(spaceId),
  ]);
  if (!summary) return null;
  // Bước 2 (đã qua kiểm quyền): trường tuỳ chỉnh + lịch sử thay đổi + hồ sơ cho cột trái.
  const [fields, values, changes, leadOptions, profile, access, campaigns, customerStage] = await Promise.all([
    getCustomerCustomFields(spaceId),
    getCustomerFieldValues(customerId),
    getCustomerChangeLogs({ customerId }),
    getLeadOptions(spaceId),
    getCustomerProfile(spaceId, customerId).catch(() => null),
    requireAuth().then((session) => getSpaceAccess(session, spaceId)).catch(() => null),
    // Chiến dịch có khách này (QMSDEV-20).
    getCustomerCampaigns(spaceId, customerId).catch(() => []),
    // Stage khách hàng (EXC-1953) — chỉ đọc.
    getCustomerStageName(spaceId, customerId).catch(() => null),
  ]);
  return {
    summary,
    people,
    dealTypeId: types.find((t) => t.name.toLowerCase() === "deal")?.id ?? null,
    stages: stagesRaw.map((s) => ({ id: s.id, name: s.name })),
    customFields: fields.map((f) => ({ id: f.id, name: f.name, type: f.type, options: f.options })),
    fieldValues: Object.fromEntries(values.map((v) => [v.customField.id, v.value])),
    recentChanges: changes.items.slice(0, 5),
    leadOptions,
    profile: profile ? { spaceId, profile, canManageCatalog: access?.permissions.includes("pipeline.manage") ?? false } : null,
    campaigns,
    customerStage,
  };
}

type Shell = NonNullable<Awaited<ReturnType<typeof loadShell>>>;

interface TabBodyProps {
  tab: CustomerTab;
  spaceId: string;
  customerId: string;
  meId: string;
  members: { id: string; name: string; avatarUrl?: string | null }[];
  summary: Shell["summary"];
  dealTypeId: string | null;
  stages: { id: string; name: string }[];
  customFields: Shell["customFields"];
  /** Nguồn khách: id → tên cho tab Lịch sử thay đổi. */
  refNames: { id: string; name: string }[];
  openNew: boolean;
  composeMode: ComposerMode | null;
}

const dealOptions = (deals: Awaited<ReturnType<typeof getCustomerDeals>>) => deals.map((d) => ({ id: d.id, label: d.key ? `${d.key} ${d.title}` : d.title }));

async function TabBody({ tab, spaceId, customerId, meId, members, summary, dealTypeId, stages, customFields, refNames, openNew, composeMode }: TabBodyProps) {
  const today = vnDateOnly().toISOString().slice(0, 10);
  switch (tab) {
    case "overview": {
      const [timeline, followUps, deals] = await Promise.all([
        getCustomerTimeline(spaceId, customerId, 30),
        getCustomerFollowUps({ customerId }),
        getCustomerDeals(spaceId, customerId),
      ]);
      return (
        <CustomerTimelinePanel
          spaceId={spaceId}
          customerId={customerId}
          today={today}
          meId={meId}
          members={members}
          deals={dealOptions(deals)}
          canWrite={summary.customerPermissions.edit}
          canComment={summary.customerPermissions.comment}
          initialTimeline={timeline}
          initialFollowUps={followUps}
          initialMode={composeMode}
        />
      );
    }
    case "deals":
      return (
        <CustomerDealsTable
          spaceId={spaceId}
          deals={await getCustomerDeals(spaceId, customerId)}
          createDeal={
            summary.customerPermissions.createDeal
              ? { customerId, customerName: summary.customer.name, dealTypeId, stages, members, meId }
              : undefined
          }
        />
      );
    case "work": {
      // OGS-61: lỗi tải (mất quyền, lỗi máy chủ) hiện ngay trong tab, không làm hỏng cả trang khách.
      let work: Awaited<ReturnType<typeof getCustomerWork>>;
      try {
        work = await getCustomerWork(spaceId, customerId);
      } catch (err) {
        unstable_rethrow(err);
        return (
          <p role="alert" className={`${CARD} px-4 py-6 text-[13px] text-red-700`}>
            Không tải được dự án / task của khách: {actionErrorMessage(err)}
          </p>
        );
      }
      return (
        <CustomerLinkedWorkPanel spaceId={spaceId} customerId={customerId} customerName={summary.customer.name} initial={work} nowIso={new Date().toISOString()} />
      );
    }
    case "activities": {
      const deals = await getCustomerDeals(spaceId, customerId);
      return (
        <CustomerActivities
          customerId={customerId}
          deals={dealOptions(deals)}
          members={members}
          meId={meId}
          today={today}
          openNew={openNew}
          canWrite={summary.customerPermissions.edit}
        />
      );
    }
    case "comments":
      return (
        <section className={`${CARD} p-4`}>
          <h2 className="mb-3 text-[13px] font-semibold text-slate-800">Bình luận về khách hàng</h2>
          <CommentsSection customerId={customerId} currentUserId={meId} />
        </section>
      );
    case "history":
      return (
        <CustomerChangeLog
          customerId={customerId}
          initial={await getCustomerChangeLogs({ customerId })}
          members={members}
          customFields={customFields}
          refs={refNames}
        />
      );
  }
}
