import { Suspense } from "react";
import Link from "next/link";
import { forbidden, redirect, unstable_rethrow } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { loadCustomerPolicy } from "@/lib/crm/customer-access";
import { canDeleteClients } from "@/lib/crm/client-delete-server";
import { loadClientListRows, loadClientRows, loadClientsFormLookups, loadClientsStatusBoard, loadClientsViewer } from "@/lib/crm/clients-screen-server";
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
import { ClientsStatusTab } from "@/components/clients/clients-status-tab";
import { ScreenEmpty, ScreenErrorRefresh, ScreenForbidden, ScreenLoading } from "@/components/screen-state";
import { isCreateStudioOn } from "@/lib/create-studio/create-studio-flag";
import { canIssueProjects } from "@/lib/annexes/annex-server";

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
// OGS-368: cờ createStudio.project bật + CEO / Finance (canIssueProjects) → nút "+ Tạo dự án" của tab Danh sách mở drawer Tạo dự án.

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
  const createStudio = viewer.can.createClient && isCreateStudioOn("client", process.env);
  const autoCreate = createStudio && tab === "list" && sp.create === "1";
  const bodyKey = [tab, requested ?? "", listView, section, work.kind === "commerce" ? (work.source ?? ALL_SERVICES) : "", workStatus ?? ""].join(":");

  return (
    <div className="min-w-0 max-[600px]:pb-4">
      <ClientsStudioHeader
        spaceId={spaceId}
        action={clientsMainAction(tab, viewer, selected !== null)}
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

/** Danh sách: bảng (mặc định) hoặc Kanban theo trạng thái (link cũ ?tab=status). Đang chọn 1 khách → chỉ khách đó. */
async function ListBody({ spaceId, session, viewer, rows, selected, listView, createStudio }: BodyProps) {
  const t = await getTranslations("components.clients.studio");
  const views = (["table", "kanban"] as const).map((key) => ({
    key,
    href: clientsTabHref(spaceId, "list", selected?.id ?? null, { view: key }),
    label: t(`listView.${key}`),
  }));
  const bar = <ClientsTabsBar ariaLabel={t("cheDoXem")} active={listView} tabs={views} small />;
  if (listView === "kanban") {
    const board = await loadClientsStatusBoard(session, spaceId, selected?.id ?? null);
    return (
      <>
        {bar}
        <ClientsStatusTab spaceId={spaceId} board={board} />
      </>
    );
  }
  const scoped = selected ? [selected] : rows;
  const projectStudio = isCreateStudioOn("project", process.env);
  const [space, policy, listRows, canDelete, canProject] = await Promise.all([
    db.space.findUnique({ where: { id: spaceId }, select: { key: true } }),
    loadCustomerPolicy(session, spaceId),
    loadClientListRows(session, scoped),
    canDeleteClients(session),
    projectStudio ? canIssueProjects(session) : Promise.resolve(false),
  ]);
  return (
    <>
      {bar}
      <ClientsListTab
        spaceId={spaceId}
        spaceKey={space?.key ?? "CRM"}
        rows={listRows}
        viewerKind={viewer.kind}
        meName={session.user.name ?? ""}
        scopeName={selected?.name ?? null}
        canCreate={viewer.can.createClient}
        createStudio={createStudio}
        canExport={policy?.has("customer.export") ?? false}
        canDelete={canDelete}
        canCreateProject={canProject}
      />
    </>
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
