import { Suspense, type ReactNode } from "react";
import { notFound, unstable_rethrow } from "next/navigation";
import { getLocale } from "next-intl/server";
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
import { getCustomerWorkCatalog } from "@/actions/crm-customer-work-catalog";
import { getCustomerCommerceOps } from "@/actions/crm-customer-commerce";
import { CommentsSection } from "@/components/comments-section";
import { CrmAccessError } from "@/components/crm/crm-access-error";
import { loadCrmPeople } from "@/components/crm/crm-people";
import { CustomerActivities } from "@/components/sales/customer/customer-activities";
import { CustomerCardHeader } from "@/components/sales/customer/customer-card-header";
import { CustomerStickyTitle } from "@/components/sales/customer/customer-sticky-title";
import { CustomerChangeLog } from "@/components/sales/customer/customer-change-log";
import { CustomerOverviewPanel, type Loaded } from "@/components/sales/customer/customer-overview-panel";
import { CustomerSidebar } from "@/components/sales/customer/customer-sidebar";
import { CustomerInfoPanel } from "@/components/sales/customer/customer-info-panel";
import { CustomerContactsPanel } from "@/components/sales/customer/customer-contacts-panel";
import { getCustomerContacts, getCustomerInfo } from "@/actions/crm-customer-info";
import { listCrmPartners } from "@/actions/crm-partners";
import { CustomerFeedSkeleton, CustomerTabSkeleton } from "@/components/sales/customer/customer-skeletons";
import { CARD } from "@/components/sales/customer/customer-styles";
import { CustomerTabBar } from "@/components/sales/customer/customer-tab-bar";
import { TabError, TabForbidden } from "@/components/sales/customer/customer-tab-states";
import { CUSTOMER_CARD_HEADER_ID, CUSTOMER_TABPANEL_ID, customerTabId, parseComposerMode, type ComposerMode } from "@/components/sales/customer/customer-tabs";
import { CustomerTimelinePanel } from "@/components/sales/customer/customer-timeline-panel";
import { CustomerWorkCatalogPanel } from "@/components/sales/customer/customer-work-catalog-panel";
import { CustomerCommerceTab } from "@/components/sales/customer/customer-commerce-tab";
import {
  ACTIVITY_SECTIONS,
  activitySectionAnchor,
  canSeeCommerceTab,
  parseCustomerProfileView,
  pickProfileStatus,
  resolveCustomerProfileView,
  visibleCustomerProfileTabs,
  type ActivitySection,
  type CustomerProfileTab,
  type CustomerProfileView,
} from "@/lib/crm/customer-profile-model";
import { commerceViewerOf } from "@/lib/commerce/commerce-access";
import { parseCommerceLocale } from "@/lib/commerce/commerce-locale";
import { vnDateOnly } from "@/lib/vn-time";
import { loadCustomerOverview } from "@/lib/crm/customer-overview";
import { getTranslations } from "next-intl/server";
import type { Translate } from "@/i18n/translate";

// Hồ sơ khách (OGS-58, sắp lại theo Mockup V6.3 — OGS-210): đầu thẻ (tên, mã, PIC, trạng thái, liên hệ, thao tác — hiện ở mọi tab) + thanh
// "Danh sách" (link về danh sách khách, giữ bộ lọc) · Tổng quan · Thông tin & Đầu mối (OGS-59 + 4 khối Hoạt động cũ xếp dưới phần Đầu mối)
// · Danh mục việc (cây Nhãn → Dự án → Việc → Việc con; ?due= đọc ở trình duyệt) · Vận hành thương mại (3 hồ sơ vận hành của khách —
// CHỈ CEO / Manager / Staff có commerce.view: kiểm Ở SERVER khi vẽ tab, mở thẳng ?tab=commerce không đủ quyền → Tổng quan, HTML không có
// nội dung tab; action getCustomerCommerceOps kiểm lại). Tab Deal và Hợp đồng & Thanh toán đã bỏ; link cũ ?tab= → tab mới gần nhất
// (customer-profile-model.ts — ?tab=finance hiện dòng báo đã chuyển). Quyền xem: THÀNH VIÊN space CRM + phạm vi khách OGS-174.

type Params = Promise<{ spaceId: string; customerId: string }>;
type SearchParams = Promise<{ tab?: string; new?: string; compose?: string }>;

export default async function CustomerDetailPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const tr = await getTranslations("app.dashboard.spaces.spaceId.customers.customerId.page");
  const [{ spaceId, customerId }, sp] = await Promise.all([params, searchParams]);
  const parsed = parseCustomerProfileView(sp);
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
  // OGS-210 mục 8: tab Vận hành thương mại theo vai (CEO / Manager / Staff) + commerce.view — tính ở server mỗi lượt.
  const canSeeCommerce = canSeeCommerceTab(shell.workScope, shell.commerceView);
  const tabs = visibleCustomerProfileTabs(canSeeCommerce);
  const view = resolveCustomerProfileView(parsed, tabs);
  const counts: Partial<Record<CustomerProfileTab, number>> = {};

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
        <CustomerTabBar base={base} spaceId={spaceId} active={view.tab} tabs={tabs} counts={counts} alerts={{ info: summary.counts.overdueFollowUps }} />
        {view.notice === "financeMoved" && (
          <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
            {tr("hopDongDaChuyen")}
          </p>
        )}
        {/* relative + overflow-x-clip: phần tử absolute ẩn (sr-only trong bảng cuộn ngang của tab) không làm tràn ngang cả trang. */}
        <div
          id={CUSTOMER_TABPANEL_ID}
          role="tabpanel"
          aria-labelledby={customerTabId(view.tab)}
          className="relative min-w-0 overflow-x-clip [overflow-clip-margin:6px]"
        >
          <Suspense key={`${customerId}:${view.tab}`} fallback={<CustomerTabSkeleton tab={view.tab} />}>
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
              canSeeCommerce={canSeeCommerce}
              refNames={shell.leadOptions.sources.map((x) => ({ id: x.id, name: x.name }))}
              openNew={sp.new === "1"}
              composeMode={parseComposerMode(sp.compose)}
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
  const session = await requireAuth();
  const [fields, values, changes, leadOptions, profile, access, campaigns, customerStage, commerce] = await Promise.all([
    getCustomerCustomFields(spaceId),
    getCustomerFieldValues(customerId),
    getCustomerChangeLogs({ customerId }),
    getLeadOptions(spaceId),
    getCustomerProfile(spaceId, customerId).catch(() => null),
    getSpaceAccess(session, spaceId).catch(() => null),
    // Chiến dịch có khách này (QMSDEV-20).
    getCustomerCampaigns(spaceId, customerId).catch(() => []),
    // Stage khách hàng (EXC-1953) — chỉ đọc.
    getCustomerStageName(spaceId, customerId).catch(() => null),
    // OGS-210: quyền commerce.view (cùng luật /commerce) — cùng vai trò quyết tab Vận hành thương mại.
    commerceViewerOf(session.user.id).catch(() => null),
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
    workScope: session.user.workScope,
    commerceView: commerce?.canView ?? false,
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
  /** Thấy tab Vận hành thương mại (vai + commerce.view) — kiểm ở server. */
  canSeeCommerce: boolean;
  /** Nguồn khách: id → tên cho mục Lịch sử thay đổi. */
  refNames: { id: string; name: string }[];
  openNew: boolean;
  composeMode: ComposerMode | null;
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

async function renderTab(tr: Translate, props: TabBodyProps) {
  const { view, base, spaceId, customerId, members, summary, shell, canSeeCommerce } = props;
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
      // OGS-210: dưới phần Đầu mối là phần Hoạt động cũ — 4 khối có tiêu đề, mỗi khối tải / lỗi riêng.
      const [info, contacts, partners] = await Promise.all([
        getCustomerInfo(spaceId, customerId),
        getCustomerContacts(spaceId, customerId),
        listCrmPartners(spaceId),
      ]);
      return (
        <div className="space-y-4">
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
                customFields={props.customFields}
                fieldValues={shell.fieldValues}
                recentChanges={shell.recentChanges}
                leadOptions={shell.leadOptions}
                profile={shell.profile}
                campaigns={shell.campaigns}
              />
            </div>
            <CustomerContactsPanel key={customerId} customerId={customerId} initial={contacts} canEdit={summary.customerPermissions.edit} />
          </div>
          <ActivityBlocks {...props} />
        </div>
      );
    }
    case "catalog":
      // OGS-210: cây Nhãn → Dự án → Việc → Việc con (thay tab Dự án & Việc). Lỗi tải → TabBody hiện "Không tải được dữ liệu" + Thử lại.
      return (
        <CustomerWorkCatalogPanel
          spaceId={spaceId}
          customerId={customerId}
          customerName={summary.customer.name}
          data={await getCustomerWorkCatalog(spaceId, customerId)}
          nowIso={nowIso}
        />
      );
    case "commerce": {
      // Không đủ quyền: không render gì của tab (view đã được đưa về Tổng quan — chặn thêm 1 lớp). Action kiểm lại ở server.
      if (!canSeeCommerce) return <TabForbidden />;
      const [ops, locale] = await Promise.all([getCustomerCommerceOps(spaceId, customerId), getLocale()]);
      return <CustomerCommerceTab customerId={customerId} rows={ops.rows} canManage={ops.canManage} locale={parseCommerceLocale(locale)} />;
    }
  }
  return null;
}

/** Phần Hoạt động (tab Thông tin & Đầu mối): 4 khối có tiêu đề — Dòng thời gian · Hoạt động · Bình luận · Lịch sử thay đổi. */
async function ActivityBlocks(props: TabBodyProps) {
  const tr = await getTranslations("app.dashboard.spaces.spaceId.customers.customerId.page");
  const tSection = await getTranslations("common.customerActivitySection");
  const counts: Partial<Record<ActivitySection, number>> = {
    activities: props.summary.counts.activities,
    comments: props.summary.counts.comments,
    history: props.summary.counts.changes,
  };
  return (
    <section aria-label={tr("hoatDong")} className="space-y-4">
      {ACTIVITY_SECTIONS.map((s) => (
        <ActivityBlock key={s.key} id={activitySectionAnchor(s.key)} title={tSection(s.key)} count={counts[s.key]}>
          <Suspense fallback={<CustomerFeedSkeleton />}>
            <ActivitySectionBody section={s.key} {...props} />
          </Suspense>
        </ActivityBlock>
      ))}
    </section>
  );
}

function ActivityBlock({ id, title, count, children }: { id: string; title: string; count?: number; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="min-w-0 scroll-mt-20 space-y-2">
      <h2 id={`${id}-title`} className="flex items-center gap-2 text-[14px] font-semibold text-slate-900">
        {title}
        {count != null && count > 0 && <span className="text-[12px] font-normal tabular-nums text-slate-500">{count}</span>}
      </h2>
      {children}
    </section>
  );
}

async function ActivitySectionBody({ section, ...props }: TabBodyProps & { section: ActivitySection }) {
  const tr = await getTranslations("app.dashboard.spaces.spaceId.customers.customerId.page");
  try {
    return await renderActivitySection(tr, { section, ...props, today: vnDateOnly().toISOString().slice(0, 10) });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[customer-profile] khối hoạt động lỗi", section, err);
    return <TabError compact />;
  }
}

/** Gọi trực tiếp (không qua JSX) để lỗi tải dữ liệu rơi vào try/catch của ActivitySectionBody → "Không tải được dữ liệu". */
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
  section: ActivitySection;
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
