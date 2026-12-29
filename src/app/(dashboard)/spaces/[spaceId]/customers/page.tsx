import { Suspense } from "react";
import Link from "next/link";
import { forbidden, redirect, unstable_rethrow } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { loadCustomerPolicy } from "@/lib/crm/customer-access";
import { canDeleteClients } from "@/lib/crm/client-delete-server";
import { loadClientListRows, loadClientRows, loadClientsFormLookups, loadClientsViewer, loadPortfolioFinance } from "@/lib/crm/clients-screen-server";
import { canSeePortfolioMoney } from "@/lib/crm/clients-list-model";
import {
  CLIENTS_TABS,
  ALL_SERVICES,
  canonicalClientsSearch,
  clientsBase,
  clientsMainAction,
  clientsTabHref,
  parseClientParam,
  parseClientSection,
  parseClientsListView,
  parseWorkService,
  parseWorkStatusParam,
  resolveClientsTab,
  selectedInScope,
  type ClientRow,
  type ClientSection,
  type ClientsListView,
  type ClientsTab,
  type ClientsViewer,
  type WorkServiceView,
} from "@/lib/crm/clients-screen-model";
import { loadClientInfo } from "@/lib/crm/clients-info-server";
import { loadClient360 } from "@/lib/crm/client-360-server";
import type { WorkStatus } from "@/lib/work-item-status";
import { loadWorkingLinkStudio } from "@/lib/crm/customer-working-link-server";
import { DEFAULT_STUDIO_QUERY, STUDIO_PAGE_SIZE, type WorkingLinkStudioData } from "@/lib/crm/customer-working-link-studio-model";
import { loadClientsWorkTree } from "@/lib/crm/clients-work-tree-server";
import { monthRange } from "@/lib/crm/clients-work-tree-model";
import { vnToday } from "@/lib/calendar-time";
import { ClientsScopeBar, ClientsStudioHeader, ClientsStudioTabs, ClientsTabBody, ClientsTabsBar } from "@/components/clients/clients-nav";
import { ClientsListTab } from "@/components/clients/clients-list-tab";
import { Client360Tab } from "@/components/clients/clients-overview-tab";
import { ClientsLinksTab } from "@/components/clients/clients-links-tab";
import { ClientsCatalogTab } from "@/components/clients/clients-catalog-tab";
import { ClientsCommerceTab } from "@/components/clients/clients-commerce-tab";
import { ScreenEmpty, ScreenErrorRefresh, ScreenForbidden, ScreenLoading } from "@/components/screen-state";
import { isCreateStudioOn } from "@/lib/create-studio/create-studio-flag";
import { canCreateCustomerIn } from "@/lib/crm/clients-space-server";

// OGS-356 — Client Studio V3 (khung US0): màn "Khách hàng" còn 4 tab — Danh sách (?tab=list, Kanban: &view=kanban) · Client 360 (?tab=client,
// khối Thông tin: &section=info) · Working link (?tab=links) · Công việc (?tab=work; Vận hành thương mại: &service=all|<nguồn>). Phần đầu màn,
// ô "Phạm vi khách hàng" (?customer= dùng chung 4 tab) và thanh tab: clients-nav.tsx. Thân tab tạm dùng nội dung tab cũ tới US1–US4.
// Máy chủ, mỗi lượt:
//  1. Vai không vào được (Nhân sự / không nhóm) → 403 (forbidden). API của màn: clients-route.ts cùng luật.
//  2. Link cũ (7 tab OGS-247: status / overview / info / catalog / commerce&source=, tab lạ) → chuyển hướng sang tab mới, giữ tham số khác.
//  3. Ô chọn khách chỉ gồm khách trong phạm vi (loadClientRows — customerViewWhere); ?customer= ngoài phạm vi / không tồn tại → ô về "Tất cả",
//     Client 360 / Working link / Công việc hiện "Không có quyền" (không lộ tên / số). Không tự chọn khách đầu tiên.
//  4. Nút chính theo tab + vai (clientsMainAction); tab Công việc chỉ đọc việc thuộc khối việc của vai (viewer.workAreas).
// Không breadcrumb, không thanh tab cũ của space (isClientsScreenPath); khung không in tiêu đề trang (isClientsStudioPath — trang tự in theo mockup).
// OGS-322: nút Xoá khách / nhãn chỉ CEO V6.3 (canDeleteClients). Link cũ hồ sơ khách /customers/<id> chuyển về đây ([customerId]/page.tsx).
// OGS-358: Client 360 dựng theo mockup Tab 2 (loadClient360 — số tiền chỉ nạp khi có quyền tiền); tab Công việc nhận ?status= (lọc sẵn
// Trạng thái) từ dòng trạng thái ở Tiến độ công việc.
// OGS-367: cờ createStudio.client bật → nút chính "＋ Tạo khách" (và nút Tạo ở Danh sách trống) mở drawer Create Studio; ?create=1 (từ
// /customers/new) mở sẵn drawer ở tab Danh sách. Tắt cờ → link trang /customers/new cũ như trước.
// OGS-383: nút Tạo khách (đầu màn + Danh sách trống) chỉ hiện ở space Clients khi người xem có quyền tạo khách ở đó (canCreateCustomerIn).

type Params = Promise<{ spaceId: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function CustomersPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ spaceId }, sp, session] = await Promise.all([params, searchParams, requireAuth()]);
  const viewer = await loadClientsViewer(session);
  if (!viewer.canEnter) forbidden();
  const canonical = canonicalClientsSearch(sp);
  if (canonical !== null) redirect(`${clientsBase(spaceId)}${canonical}`);

  const tab = resolveClientsTab(sp.tab);
  const requested = parseClientParam(sp.customer);
  let rows: ClientRow[];
  try {
    rows = await loadClientRows(session, spaceId);
  } catch (err) {
    unstable_rethrow(err);
    // Không phải thành viên space Clients → Không có quyền; lỗi khác → khung lỗi có nút Thử lại.
    if (err instanceof ActionError) forbidden();
    return <ScreenErrorRefresh />;
  }
  const selected = selectedInScope(rows, requested);
  const selectedId = selected?.id ?? null;
  const listView = parseClientsListView(sp.view);
  const section = parseClientSection(sp.section);
  const work = parseWorkService(sp.service);
  const workStatus = tab === "work" && work.kind === "catalog" ? parseWorkStatusParam(sp.status) : null;
  const tabs = CLIENTS_TABS.map((key) => ({ key, href: clientsTabHref(spaceId, key, selectedId) }));
  // OGS-383: nút Tạo khách chỉ ở space Clients + quyền "Tạo khách hàng" ở chính space đó (vai CEO / Quản lý như cũ).
  const canAddClient = viewer.can.createClient && (await canCreateCustomerIn(session, spaceId));
  const createStudio = canAddClient && isCreateStudioOn("client", process.env);
  const autoCreate = createStudio && tab === "list" && sp.create === "1";
  // OGS-357: List / Kanban đổi tại chỗ trong thân tab Danh sách (giữ bộ lọc) → không đưa listView vào khoá dựng lại.
  const bodyKey = [tab, requested ?? "", section, work.kind === "commerce" ? (work.source ?? ALL_SERVICES) : "", workStatus ?? ""].join(":");

  return (
    <div className="min-w-0 max-[600px]:pb-4">
      <ClientsStudioHeader
        spaceId={spaceId}
        action={clientsMainAction(tab, { can: { ...viewer.can, createClient: canAddClient } }, selected !== null)}
        customerId={selectedId}
        source={tab === "work" && work.kind === "commerce" ? work.source : null}
        createStudio={createStudio}
        autoCreate={autoCreate}
      />
      <ClientsScopeBar spaceId={spaceId} customers={rows} selected={selected ? { id: selected.id, name: selected.name } : null} />
      <ClientsStudioTabs tabs={tabs} active={tab} />
      <ClientsTabBody>
        <Suspense key={bodyKey} fallback={<ScreenLoading variant="table" rows={6} />}>
          <TabBody
            tab={tab}
            spaceId={spaceId}
            session={session}
            viewer={viewer}
            rows={rows}
            requested={requested}
            selected={selected}
            listView={listView}
            section={section}
            work={work}
            workStatus={workStatus}
            createStudio={createStudio}
            canAddClient={canAddClient}
          />
        </Suspense>
      </ClientsTabBody>
    </div>
  );
}

interface BodyProps {
  tab: ClientsTab;
  spaceId: string;
  session: AuthSession;
  viewer: ClientsViewer;
  /** Khách trong phạm vi người xem. */
  rows: ClientRow[];
  /** ?customer= trên URL (có thể ngoài phạm vi). */
  requested: string | null;
  /** Khách đang chọn đã kiểm trong phạm vi; null = Tất cả. */
  selected: ClientRow | null;
  listView: ClientsListView;
  section: ClientSection;
  work: WorkServiceView;
  /** Tab Công việc · Danh mục việc: ?status= lọc sẵn Trạng thái. */
  workStatus: WorkStatus | null;
  /** OGS-367: cờ createStudio.client bật và người xem tạo được khách — nút Tạo mở drawer. */
  createStudio: boolean;
  /** OGS-383: hiện nút Tạo khách (space Clients + quyền tạo khách ở đó + vai CEO / Quản lý). */
  canAddClient: boolean;
}

async function TabBody(props: BodyProps) {
  const { tab, requested, selected } = props;
  try {
    // Mở thẳng URL khách ngoài phạm vi / đã xoá ở tab cần 1 khách: Không có quyền, không lộ tên hay số (spec mục 9).
    if (tab !== "list" && requested && !selected) return <ScreenForbidden />;
    if (tab === "list") return await ListBody(props);
    if (tab === "client") return await ClientBody(props);
    if (tab === "links") return await LinksBody(props);
    return await WorkBody(props);
  } catch (err) {
    unstable_rethrow(err);
    return <ScreenErrorRefresh />;
  }
}

/**
 * Danh sách (OGS-357, mockup Tab 1): 4 thẻ số + List / Kanban (&view=kanban — đổi tại chỗ trong thân tab) + khối Tổng quan danh mục. Đang chọn
 * 1 khách ở ô Phạm vi → chỉ khách đó. Tiền danh mục chỉ tính + gửi khi canSeePortfolioMoney (CEO / Tài chính) — vai khác không có số nào.
 */
async function ListBody({ spaceId, session, viewer, rows, selected, listView, createStudio, canAddClient }: BodyProps) {
  const scoped = selected ? [selected] : rows;
  const [space, policy, listRows, canDelete, finance] = await Promise.all([
    db.space.findUnique({ where: { id: spaceId }, select: { key: true } }),
    loadCustomerPolicy(session, spaceId),
    loadClientListRows(session, scoped),
    canDeleteClients(session),
    canSeePortfolioMoney(viewer) ? loadPortfolioFinance(session, scoped) : Promise.resolve(null),
  ]);
  return (
    <ClientsListTab
      spaceId={spaceId}
      spaceKey={space?.key ?? "CRM"}
      customerId={selected?.id ?? null}
      rows={listRows}
      view={listView}
      canCreate={canAddClient}
      createStudio={createStudio}
      canExport={policy?.has("customer.export") ?? false}
      canDelete={canDelete}
      canDrag={viewer.can.dragKanban}
      finance={finance}
    />
  );
}

/** Màn "Chọn khách hàng" của tab cần 1 khách cụ thể (không tự chọn khách đầu tiên). */
async function PickCustomer({ spaceId, hasCustomers }: { spaceId: string; hasCustomers: boolean }) {
  const t = await getTranslations("components.clients.studio");
  if (!hasCustomers) return <ScreenEmpty title={t("khongCoKhach")} />;
  return (
    <ScreenEmpty
      title={t("chonKhach")}
      hint={t("chonKhachGoiY")}
      action={
        <Link
          href={clientsTabHref(spaceId, "list")}
          className="inline-flex h-9 items-center rounded-lg border border-os-line bg-os-surface px-3 text-[13px] font-medium text-os-ink hover:bg-os-page"
        >
          {t("veDanhSach")}
        </Link>
      }
    />
  );
}

/**
 * Client 360 (mockup Tab 2): phần đầu + 4 ô số + hàng trạng thái CRM, Tài chính (chỉ người có quyền tiền), cột trái Tiến độ / Việc cần chú ý /
 * Working link, cột phải Nhãn hàng & dự án / Đầu mối / Thông tin & pháp lý (?section=info mở sẵn và cuộn tới khối này).
 */
async function ClientBody({ spaceId, session, viewer, rows, selected, section }: BodyProps) {
  if (!selected) return <PickCustomer spaceId={spaceId} hasCustomers={rows.length > 0} />;
  const [data, info, lookups] = await Promise.all([
    loadClient360(session, spaceId, viewer, rows, selected.id),
    loadClientInfo(session, spaceId, rows, selected.id),
    viewer.can.editClient ? loadClientsFormLookups(session, spaceId) : Promise.resolve(null),
  ]);
  if (!data || !info) return <ScreenForbidden />;
  return (
    <Client360Tab
      spaceId={spaceId}
      data={data}
      info={info}
      canEdit={viewer.can.editClient}
      canAddContact={viewer.can.addContact}
      canCreateBrand={viewer.can.createClient}
      people={lookups?.people ?? []}
      focus={section === "info"}
    />
  );
}

/**
 * OGS-359 — Working link: khách đang chọn, hoặc Tất cả khách người xem thấy (chưa chọn khách). Trang đầu theo bộ lọc mặc định (Status =
 * Active); tìm / lọc / "Tải thêm" gọi listCustomerWorkingLinks. Dòng Internal cắt ở máy chủ theo PIC của từng khách.
 */
async function LinksBody({ spaceId, session, rows, selected }: BodyProps) {
  const page = await loadWorkingLinkStudio(session, spaceId, rows, {
    customerId: selected?.id ?? null,
    query: DEFAULT_STUDIO_QUERY,
    cursor: null,
    take: STUDIO_PAGE_SIZE,
  });
  if (!page) return <ScreenForbidden />;
  const data: WorkingLinkStudioData = {
    ...page,
    scope: selected ? { id: selected.id, name: selected.name } : null,
    // Hộp Thêm link ở Tất cả khách: chỉ khách người xem được thêm link — khách trong phạm vi, khi vai được thêm (canAddWorkingLink).
    customers: page.canAdd ? rows.map((r) => ({ id: r.id, name: r.name, code: r.code })) : [],
  };
  return <ClientsLinksTab spaceId={spaceId} hasCustomers={rows.length > 0} data={data} />;
}

/** Công việc: Danh mục việc (mặc định) hoặc Vận hành thương mại theo nguồn (?service=). Chỉ việc thuộc khối việc của vai. */
async function WorkBody({ spaceId, session, viewer, rows, selected, work, workStatus }: BodyProps) {
  const t = await getTranslations("components.clients.studio");
  const customerId = selected?.id ?? null;
  const views = [
    { key: "catalog" as const, href: clientsTabHref(spaceId, "work", customerId), label: t("workView.catalog") },
    { key: "commerce" as const, href: clientsTabHref(spaceId, "work", customerId, { service: ALL_SERVICES }), label: t("workView.commerce") },
  ];
  const bar = <ClientsTabsBar ariaLabel={t("cheDoXem")} active={work.kind} tabs={views} small />;
  const source = work.kind === "commerce" ? work.source : null;
  const data = await loadClientsWorkTree(session, rows, customerId ? [customerId] : rows.map((r) => r.id), {
    areas: viewer.workAreas,
    withLive: source === "livestream",
  });
  if (work.kind === "catalog") {
    return (
      <>
        {bar}
        <ClientsCatalogTab spaceId={spaceId} hasCustomers={rows.length > 0} data={data} today={vnToday()} initialStatus={workStatus} />
      </>
    );
  }
  return (
    <>
      {bar}
      <ClientsCommerceTab
        spaceId={spaceId}
        customerId={customerId}
        source={source}
        data={{ brands: data.brands, projects: data.projects, tasks: data.tasks, truncated: data.truncated }}
        liveShifts={data.liveShifts}
        monthDefaults={monthRange(vnToday())}
        today={vnToday()}
        canManage={viewer.can.applyTemplate}
        hasCustomers={rows.length > 0}
      />
    </>
  );
}
