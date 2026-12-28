import { Suspense } from "react";
import { forbidden, redirect, unstable_rethrow } from "next/navigation";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { loadCustomerPolicy } from "@/lib/crm/customer-access";
import { canDeleteClients } from "@/lib/crm/client-delete-server";
import { loadClientListRows, loadClientRows, loadClientsFormLookups, loadClientsOverview, loadClientsStatusBoard, loadClientsViewer } from "@/lib/crm/clients-screen-server";
import {
  clientsTabHref,
  hiddenTabRequested,
  parseClientParam,
  resolveClientsTab,
  visibleClientsTabs,
  type ClientsTab,
  type ClientsViewer,
} from "@/lib/crm/clients-screen-model";
import { loadClientInfo } from "@/lib/crm/clients-info-server";
import { loadCustomerWorkingLinks } from "@/lib/crm/customer-working-link-server";
import { pickInfoCustomer } from "@/lib/crm/clients-info-model";
import { loadClientsWorkTree } from "@/lib/crm/clients-work-tree-server";
import { monthRange } from "@/lib/crm/clients-work-tree-model";
import { parseGrowthSourceParam, type GrowthSource } from "@/lib/crm/growth-source-model";
import { vnToday } from "@/lib/calendar-time";
import { ClientsMainTabs } from "@/components/clients/clients-nav";
import { ClientsListTab } from "@/components/clients/clients-list-tab";
import { ClientsOverviewTab } from "@/components/clients/clients-overview-tab";
import { ClientsInfoTab } from "@/components/clients/clients-info-tab";
import { ClientsLinksTab } from "@/components/clients/clients-links-tab";
import { ClientsCatalogTab } from "@/components/clients/clients-catalog-tab";
import { ClientsCommerceTab } from "@/components/clients/clients-commerce-tab";
import { ClientsStatusTab } from "@/components/clients/clients-status-tab";
import { ScreenErrorRefresh, ScreenForbidden, ScreenLoading } from "@/components/screen-state";
import { isCreateStudioOn } from "@/lib/create-studio/create-studio-flag";
import { canIssueProjects } from "@/lib/annexes/annex-server";

// Màn "Khách hàng" theo Mockup V6.3 (OGS-247 — thay danh sách khách kiểu CRM cũ): menu Khách hàng mở thẳng đây (space Clients). Không breadcrumb,
// không thanh tab cũ của space (ẩn ở space-tab-nav / breadcrumb theo isClientsScreenPath). Tiêu đề "Khách hàng" do khung chung in (OGS-231).
// 6 tab trên URL (?tab=): Danh sách (mặc định) · Tình trạng (OGS-292: bảng khách theo Trạng thái hồ sơ, chỉ xem — trang /pipeline vẫn là
// bảng thương vụ) · Tổng quan · Thông tin & Đầu mối · Danh mục việc · Vận hành
// thương mại; OGS-271 thêm Working link cạnh Thông tin & Đầu mối. Khách đang chọn ?customer= dùng chung cho Tổng quan · Thông tin & Đầu mối ·
// Working link · Danh mục việc. Quyền theo vai (máy chủ, mỗi lượt):
// clients-screen-model.ts — Finance mở thẳng tab Vận hành thương mại → Tổng quan, HTML không có nội dung tab đó; People → Không có quyền.
// Tab Vận hành thương mại có tab con theo nguồn tăng trưởng (?source=). OGS-322: nút Xoá khách / nhãn chỉ CEO V6.3 (canDeleteClients). Link cũ hồ sơ khách /customers/<id> chuyển về đây ([customerId]/page.tsx).
// OGS-367: cờ createStudio.client bật → nút "+ Tạo khách hàng" của tab Danh sách mở drawer Create Studio; ?create=1 (từ /customers/new) mở sẵn.
// OGS-368: cờ createStudio.project bật + CEO / Finance (canIssueProjects) → nút "+ Tạo dự án" của tab Danh sách mở drawer Tạo dự án.

type Params = Promise<{ spaceId: string }>;
type SearchParams = Promise<{ tab?: string | string[]; customer?: string | string[]; source?: string | string[]; create?: string | string[] }>;

export default async function CustomersPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ spaceId }, sp, session] = await Promise.all([params, searchParams, requireAuth()]);
  const viewer = await loadClientsViewer(session);
  if (viewer.kind === "none") forbidden();
  const visible = visibleClientsTabs(viewer);
  const customerId = parseClientParam(sp.customer);
  // Finance mở thẳng tab Vận hành thương mại → về tab Tổng quan (đổi cả URL; HTML không có nội dung tab đó).
  if (hiddenTabRequested(sp.tab, visible)) redirect(clientsTabHref(spaceId, "overview", customerId));
  const tab = resolveClientsTab(sp.tab, visible);
  const source = tab === "commerce" ? parseGrowthSourceParam(sp.source) : null;
  const autoCreate = tab === "list" && sp.create === "1";
  const tabs = visible.map((key) => ({ key, href: clientsTabHref(spaceId, key, customerId) }));

  return (
    <div className="min-w-0">
      {/* OGS-256: bỏ dòng tên vai lẻ ("CEO") dưới tiêu đề; OGS-299: bỏ luôn dòng mô tả dưới tiêu đề — mọi khổ màn. */}
      <ClientsMainTabs tabs={tabs} active={tab} />
      <Suspense key={`${tab}:${customerId ?? ""}:${source ?? ""}`} fallback={<ScreenLoading variant="table" rows={6} />}>
        <TabBody tab={tab} spaceId={spaceId} session={session} viewer={viewer} customerId={customerId} source={source} autoCreate={autoCreate} />
      </Suspense>
    </div>
  );
}

async function TabBody({
  tab,
  spaceId,
  session,
  viewer,
  customerId,
  source,
  autoCreate,
}: {
  tab: ClientsTab;
  spaceId: string;
  session: AuthSession;
  viewer: ClientsViewer;
  customerId: string | null;
  source: GrowthSource | null;
  autoCreate: boolean;
}) {
  try {
    if (tab === "status") return <ClientsStatusTab spaceId={spaceId} board={await loadClientsStatusBoard(session, spaceId)} />;
    const rows = await loadClientRows(session, spaceId);
    if (tab === "list") {
      const projectStudio = isCreateStudioOn("project", process.env);
      const [space, policy, listRows, canDelete, canProject] = await Promise.all([
        db.space.findUnique({ where: { id: spaceId }, select: { key: true } }),
        loadCustomerPolicy(session, spaceId),
        loadClientListRows(session, rows),
        canDeleteClients(session),
        projectStudio ? canIssueProjects(session) : Promise.resolve(false),
      ]);
      return (
        <ClientsListTab
          spaceId={spaceId}
          spaceKey={space?.key ?? "CRM"}
          rows={listRows}
          viewerKind={viewer.kind}
          meName={session.user.name ?? ""}
          canCreate={viewer.canCreate}
          createStudio={isCreateStudioOn("client", process.env)}
          autoCreate={autoCreate}
          canExport={policy?.has("customer.export") ?? false}
          canDelete={canDelete}
          canCreateProject={canProject}
        />
      );
    }
    if (tab === "overview") {
      const [result, canDelete] = await Promise.all([loadClientsOverview(session, rows, customerId, viewer.canSeeMoney), canDeleteClients(session)]);
      if (result.kind === "forbidden") return <ScreenForbidden />;
      return (
        <ClientsOverviewTab
          spaceId={spaceId}
          customers={rows}
          selected={result.selected}
          overview={result.overview}
          canCreate={viewer.canCreate}
          canDelete={canDelete}
        />
      );
    }
    if (tab === "info") {
      // Không có "Tất cả": đang chọn Tất cả → khách đầu tiên trong phạm vi; khách ngoài phạm vi → Không có quyền.
      const picked = pickInfoCustomer(rows, customerId);
      if (picked === "forbidden") return <ScreenForbidden />;
      const [info, lookups] = await Promise.all([
        picked ? loadClientInfo(session, spaceId, rows, picked) : Promise.resolve(null),
        viewer.canManage ? loadClientsFormLookups(session, spaceId) : Promise.resolve(null),
      ]);
      return <ClientsInfoTab spaceId={spaceId} customers={rows} info={info} canManage={viewer.canManage} people={lookups?.people ?? []} />;
    }
    if (tab === "links") {
      // OGS-271: phải chọn 1 khách mới hiện bảng (không có "Tất cả"); khách ngoài phạm vi / đã xoá → Không có quyền. Dòng Internal cắt ở máy chủ.
      if (customerId && !rows.some((r) => r.id === customerId)) return <ScreenForbidden />;
      const data = customerId ? await loadCustomerWorkingLinks(session, spaceId, rows, customerId) : null;
      if (customerId && !data) return <ScreenForbidden />;
      return <ClientsLinksTab spaceId={spaceId} customers={rows} data={data} />;
    }
    if (tab === "catalog") {
      if (customerId && !rows.some((r) => r.id === customerId)) return <ScreenForbidden />;
      const data = await loadClientsWorkTree(session, rows, customerId ? [customerId] : rows.map((r) => r.id));
      return (
        <ClientsCatalogTab
          spaceId={spaceId}
          customers={rows}
          customerId={customerId}
          data={data}
          today={vnToday()}
          canCreateTask={viewer.kind !== "finance"}
        />
      );
    }
    // Vận hành thương mại: chỉ CEO / Manager / Staff (resolveClientsTab đã đưa Finance về Tổng quan) — chặn thêm 1 lớp.
    if (!viewer.canSeeCommerce) return <ScreenForbidden />;
    const data = await loadClientsWorkTree(session, rows, rows.map((r) => r.id), { withLive: source === "livestream" });
    return (
      <ClientsCommerceTab
        spaceId={spaceId}
        source={source}
        data={{ brands: data.brands, projects: data.projects, tasks: data.tasks, truncated: data.truncated }}
        liveShifts={data.liveShifts}
        monthDefaults={monthRange(vnToday())}
        today={vnToday()}
        canManage={viewer.canManage}
        hasCustomers={rows.length > 0}
      />
    );
  } catch (err) {
    unstable_rethrow(err);
    return <ScreenErrorRefresh />;
  }
}
