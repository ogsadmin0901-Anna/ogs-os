import { Suspense } from "react";
import { notFound, unstable_rethrow } from "next/navigation";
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
import { getCustomerLastInteraction } from "@/actions/crm-customer-overview";
import { getCustomerBrief } from "@/actions/crm-customer-brief";
import { getCustomerTimeline } from "@/actions/crm-customer-timeline";
import { getCustomerWork } from "@/actions/crm-customer-work";
import { getCustomerDealTab } from "@/actions/crm-deals";
import { CommentsSection } from "@/components/comments-section";
import { CrmAccessError } from "@/components/crm/crm-access-error";
import { loadCrmPeople } from "@/components/crm/crm-people";
import { CustomerActivities } from "@/components/sales/customer/customer-activities";
import { CustomerDealsTab } from "@/components/crm/deals/customer-deals-tab";
import { CustomerActivitySections } from "@/components/sales/customer/customer-activity-sections";
import { CustomerCardHeader } from "@/components/sales/customer/customer-card-header";
import { CustomerStickyTitle } from "@/components/sales/customer/customer-sticky-title";
import { CustomerChangeLog } from "@/components/sales/customer/customer-change-log";
import { CustomerOverviewPanel, type Loaded } from "@/components/sales/customer/customer-overview-panel";
import { CustomerSidebar } from "@/components/sales/customer/customer-sidebar";
import { CustomerInfoPanel } from "@/components/sales/customer/customer-info-panel";
import { CustomerContactsPanel } from "@/components/sales/customer/customer-contacts-panel";
import { getCustomerContacts, getCustomerInfo } from "@/actions/crm-customer-info";
import { listCrmPartners } from "@/actions/crm-partners";
import { CustomerTabSkeleton } from "@/components/sales/customer/customer-skeletons";
import { CARD } from "@/components/sales/customer/customer-styles";
import { CustomerTabBar } from "@/components/sales/customer/customer-tab-bar";
import { TabError, TabForbidden } from "@/components/sales/customer/customer-tab-states";
import { CUSTOMER_CARD_HEADER_ID, CUSTOMER_TABPANEL_ID, customerTabId, parseComposerMode, type ComposerMode } from "@/components/sales/customer/customer-tabs";
import { CustomerTimelinePanel } from "@/components/sales/customer/customer-timeline-panel";
import { CustomerLinkedWorkPanel } from "@/components/sales/customer/customer-linked-work-panel";
import {
  parseCustomerProfileView,
  parseOpenDealId,
  pickProfileStatus,
  visibleCustomerProfileTabs,
  type CustomerProfileTab,
  type CustomerProfileView,
} from "@/lib/crm/customer-profile-model";
import { vnDateOnly } from "@/lib/vn-time";
import { CustomerFinanceTab } from "@/components/finance/customer-finance-tab";
import { loadCustomerFinance } from "@/lib/finance/customer-finance";
import { loadCustomerOverview } from "@/lib/crm/customer-overview";
import { getTranslations } from "next-intl/server";
import type { Translate } from "@/i18n/translate";

// Hồ sơ khách (OGS-58): đầu thẻ (tên, mã, PIC, trạng thái, liên hệ, thao tác — hiện ở mọi tab) + 5 tab cố định trên URL
// (?tab=): Tổng quan (khối Brief khách hàng OGS-134 trên cùng + thẻ số liệu dẫn tới danh sách đã lọc) · Thông tin & Đầu mối (OGS-59: phần Thông tin + Đầu mối)
// · Deal (?dealStatus=) · Dự án & Việc (OGS-61 — dự án / task gắn khách; bộ lọc ?due= đọc ở trình duyệt) · Hoạt động (?section= — Dòng thời gian, Hoạt động, Bình luận, Lịch sử
// thay đổi). Tab 6 Hợp đồng & Thanh toán: chỉ quyền "customer.finance.view" — kiểm Ở SERVER khi render (mở thẳng
// ?tab=finance không có quyền → "Không có quyền", HTML không có nội dung tab). Nội dung tab: OGS-69 (customer-finance-tab.tsx). Tab / bộ lọc lạ → Tổng quan / bỏ qua.
// Quyền xem: THÀNH VIÊN space CRM (server kiểm lại từng action).

type Params = Promise<{ spaceId: string; customerId: string }>;
type SearchParams = Promise<{ tab?: string; section?: string; dealStatus?: string; new?: string; compose?: string; deal?: string }>;

export default async function CustomerDetailPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const tr = await getTranslations("app.dashboard.spaces.spaceId.customers.customerId.page");
  const [{ spaceId, customerId }, sp] = await Promise.all([params, searchParams]);
  const view = parseCustomerProfileView(sp);
  let shell: Awaited<ReturnType<typeof loadShell>>;
  try {
    shell = await loadShell(spaceId, customerId);
  } catch (err) {
    unstable_rethrow(err);
    return <CrmAccessError title={tr("khongMoDuocKhachHang")} message={actionErrorMessage(err)} />;
  }
  if (!shell) notFound();
  const { summary, people, customFields } = shell;

  const base = `/spaces/${spaceId}/customers/${customerId}`;
  const members = people.members.some((m) => m.id === people.me.id) ? people.members : [people.me, ...people.members];
  const canViewFinance = summary.customerPermissions.financeView;
  const tabs = visibleCustomerProfileTabs(canViewFinance);
  const tabVisible = tabs.some((t) => t.key === view.tab);
  const counts: Partial<Record<CustomerProfileTab, number>> = {
    deals: summary.metrics.deals.OPEN + summary.metrics.deals.WON + summary.metrics.deals.LOST,
    activity: summary.counts.activities,
  };

  return (
    <div className="space-y-4">
      {/* OGS-142: cuộn xuống vẫn thấy tên khách (đầu thẻ trôi khỏi màn → dải tên dính trên cùng). */}
      <CustomerStickyTitle targetId={CUSTOMER_CARD_HEADER_ID} name={summary.customer.name} code={summary.customer.code ?? null} />
      <CustomerCardHeader
        spaceId={spaceId}
        data={summary}
        members={members}
        status={pickProfileStatus(summary.customer)}
        statusColor={summary.customer.profileStatus?.color ?? null}
      />
      <section aria-label={tr("hoSoKhachHang")} className="min-w-0 space-y-3">
        <CustomerTabBar base={base} active={view.tab} tabs={tabs} counts={counts} alerts={{ activity: summary.counts.overdueFollowUps }} />
        {/* relative + overflow-x-clip: phần tử absolute ẩn (sr-only trong bảng cuộn ngang của tab) không làm tràn ngang cả trang. */}
        <div
          id={CUSTOMER_TABPANEL_ID}
          role="tabpanel"
          {...(tabVisible ? { "aria-labelledby": customerTabId(view.tab) } : { "aria-label": tr("noiDung") })}
          className="relative min-w-0 overflow-x-clip [overflow-clip-margin:6px]"
        >
          <Suspense key={`${customerId}:${view.tab}:${view.section}`} fallback={<CustomerTabSkeleton tab={view.tab} />}>
            <TabBody
              view={view}
              base={base}
              spaceId={spaceId}
              customerId={customerId}
              meId={people.me.id}
              members={members}
              summary={summary}
              shell={shell}
              customFields={customFields}
              canViewFinance={canViewFinance}
              refNames={shell.leadOptions.sources.map((x) => ({ id: x.id, name: x.name }))}
              openNew={sp.new === "1"}
              composeMode={parseComposerMode(sp.compose)}
              openDealId={view.tab === "deals" ? parseOpenDealId(sp.deal) : null}
            />
          </Suspense>
        </div>
      </section>
    </div>
  );
}

async function loadShell(spaceId: string, customerId: string) {
  // Bước 1: kiểm quyền (getCustomer360 — thành viên space CRM) + khách thuộc space.
  const [summary, people] = await Promise.all([getCustomer360(spaceId, customerId), loadCrmPeople(spaceId)]);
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
  view: CustomerProfileView;
  base: string;
  spaceId: string;
  customerId: string;
  meId: string;
  members: { id: string; name: string; avatarUrl?: string | null }[];
  summary: Shell["summary"];
  shell: Shell;
  customFields: Shell["customFields"];
  /** Quyền "Xem hợp đồng & thanh toán khách" — kiểm ở server (getCustomer360). */
  canViewFinance: boolean;
  /** Nguồn khách: id → tên cho mục Lịch sử thay đổi. */
  refNames: { id: string; name: string }[];
  openNew: boolean;
  composeMode: ComposerMode | null;
  /** Deal mở sẵn ở tab Deal (?deal= — OGS-62). */
  openDealId?: string | null;
}

const dealOptions = (deals: Awaited<ReturnType<typeof getCustomerDeals>>) => deals.map((d) => ({ id: d.id, label: d.key ? `${d.key} ${d.title}` : d.title }));

/** Promise → Loaded: lỗi chỉ làm khối dùng nguồn đó hiện "Không tải được dữ liệu". */
async function settle<T>(p: Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, value: await p };
  } catch (err) {
    unstable_rethrow(err);
    console.error("[customer-profile] nguồn số liệu lỗi", err);
    return { ok: false };
  }
}

async function TabBody(props: TabBodyProps) {
  const tr = await getTranslations("app.dashboard.spaces.spaceId.customers.customerId.page");
  try {
    return await renderTab(tr, props);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[customer-profile] tab lỗi", err);
    return <TabError />;
  }
}

async function renderTab(tr: Translate, {
  view,
  base,
  spaceId,
  customerId,
  meId,
  members,
  summary,
  shell,
  customFields,
  canViewFinance,
  refNames,
  openNew,
  composeMode,
  openDealId = null,
}: TabBodyProps) {
  const today = vnDateOnly().toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();
  switch (view.tab) {
    case "overview": {
      // OGS-170: Overview (số tổng + bảng Nhãn hàng + bảng Dự án) — loader chung với GET /api/v1/clients/:id/overview, số tiền đã cắt theo quyền.
      const [overview, brief, work, last] = await Promise.all([
        settle(requireAuth().then((session) => loadCustomerOverview(session, customerId, spaceId))),
        settle(getCustomerBrief(customerId)),
        settle(getCustomerWork(spaceId, customerId)),
        settle(getCustomerLastInteraction(spaceId, customerId)),
      ]);
      return (
        <CustomerOverviewPanel
          base={base}
          customerId={customerId}
          brief={brief}
          overview={overview}
          work={work}
          lastInteraction={last}
          nowIso={nowIso}
        />
      );
    }
    case "info": {
      // OGS-59: trái = phần Thông tin (xem / Sửa theo nhóm) + các thẻ cũ (chiến dịch, insight, trường tuỳ chỉnh, lịch sử);
      // phải = phần Đầu mối. 3 trường hoá đơn: getCustomerInfo chỉ trả khi có quyền "Xem thông tin hoá đơn khách".
      const [info, contacts, partners] = await Promise.all([
        getCustomerInfo(spaceId, customerId),
        getCustomerContacts(spaceId, customerId),
        listCrmPartners(spaceId),
      ]);
      return (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <div className="min-w-0 space-y-3">
            <CustomerInfoPanel
              key={`${customerId}:${info.updatedAt}`}
              spaceId={spaceId}
              data={summary}
              info={info}
              profile={shell.profile?.profile ?? null}
              members={members}
              leadOptions={shell.leadOptions}
              partners={partners.map((p) => ({ id: p.id, name: p.name }))}
              customerStage={shell.customerStage}
              canManageCatalog={shell.profile?.canManageCatalog ?? false}
            />
            <CustomerSidebar
              key={customerId}
              base={base}
              data={summary}
              members={members}
              customFields={customFields}
              fieldValues={shell.fieldValues}
              recentChanges={shell.recentChanges}
              leadOptions={shell.leadOptions}
              profile={shell.profile}
              campaigns={shell.campaigns}
            />
          </div>
          <CustomerContactsPanel key={customerId} customerId={customerId} initial={contacts} canEdit={summary.customerPermissions.edit} />
        </div>
      );
    }
    case "deals":
      // OGS-60: bảng + kanban theo Pipeline Stage, form đủ trường, lý do mất, bàn giao dự án. Lọc ?dealStatus= (OGS-58).
      return (
        <CustomerDealsTab
          // Đổi ?deal= (vd bấm kết quả tìm khác khi đang ở tab Deal) → mở deal mới.
          key={openDealId ?? ""}
          openDealId={openDealId}
          spaceId={spaceId}
          base={base}
          dealStatus={view.dealStatus}
          customerId={customerId}
          customerName={summary.customer.name}
          data={await getCustomerDealTab(spaceId, customerId)}
          members={members}
          meId={meId}
          today={today}
        />
      );
    case "work":
      // OGS-61: dự án + task gắn khách (bảng nối, gắn được khác space). Lỗi tải → TabBody hiện "Không tải được dữ liệu" + Thử lại.
      return (
        <CustomerLinkedWorkPanel
          spaceId={spaceId}
          customerId={customerId}
          customerName={summary.customer.name}
          initial={await getCustomerWork(spaceId, customerId)}
          nowIso={nowIso}
        />
      );
    case "activity":
      return (
        <div className="space-y-3">
          <CustomerActivitySections
            base={base}
            active={view.section}
            counts={{ activities: summary.counts.activities, comments: summary.counts.comments, history: summary.counts.changes }}
          />
          {await renderActivitySection(tr, { section: view.section, spaceId, customerId, meId, members, summary, customFields, refNames, openNew, composeMode, today })}
        </div>
      );
    case "finance":
      // Không có quyền: không render gì của tab (kể cả tên) — chỉ báo không có quyền.
      if (!canViewFinance) return <TabForbidden />;
      // OGS-69 FIN-02: hợp đồng của mọi dự án gắn khách + hóa đơn + chặng thu, chỉ đọc. Loader kiểm lại quyền ở server.
      return <CustomerFinanceTab data={await loadCustomerFinance(spaceId, customerId)} />;
  }
}

/** Gọi trực tiếp (không qua JSX) để lỗi tải dữ liệu rơi vào try/catch của TabBody → "Không tải được dữ liệu". */
async function renderActivitySection(tr: Translate, {
  section,
  spaceId,
  customerId,
  meId,
  members,
  summary,
  customFields,
  refNames,
  openNew,
  composeMode,
  today,
}: Pick<TabBodyProps, "spaceId" | "customerId" | "meId" | "members" | "summary" | "customFields" | "refNames" | "openNew" | "composeMode"> & {
  section: CustomerProfileView["section"];
  today: string;
}) {
  switch (section) {
    case "timeline": {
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
    case "activities": {
      const deals = await getCustomerDeals(spaceId, customerId);
      return (
        <CustomerActivities
          spaceId={spaceId}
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
          <h2 className="mb-3 text-[13px] font-semibold text-slate-800">{tr("binhLuanVeKhachHang")}</h2>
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
