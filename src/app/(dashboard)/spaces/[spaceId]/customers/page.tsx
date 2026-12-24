import { Suspense } from "react";
import Link from "next/link";
import { forbidden, unstable_rethrow } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { loadCustomerPolicy } from "@/lib/crm/customer-access";
import { loadClientRows, loadClientsOverview, loadClientsViewer } from "@/lib/crm/clients-screen-server";
import {
  clientsTabHref,
  parseClientParam,
  resolveClientsTab,
  visibleClientsTabs,
  type ClientsTab,
  type ClientsViewer,
} from "@/lib/crm/clients-screen-model";
import { ClientsBackButton, ClientsTabsBar } from "@/components/clients/clients-nav";
import { ClientsListTab } from "@/components/clients/clients-list-tab";
import { ClientsOverviewTab } from "@/components/clients/clients-overview-tab";
import { CustomerPicker } from "@/components/clients/customer-picker";
import { PipelineSection } from "@/components/spaces/pipeline-section";
import { ScreenErrorRefresh, ScreenForbidden, ScreenLoading } from "@/components/screen-state";
import { UnderConstruction } from "@/components/os/under-construction";

// Màn "Khách hàng" theo Mockup V6.3 (OGS-247 — thay danh sách khách kiểu CRM cũ): menu Khách hàng mở thẳng đây (space Clients). Không breadcrumb,
// không thanh tab cũ của space (ẩn ở space-tab-nav / breadcrumb theo isClientsScreenPath). Tiêu đề "Khách hàng" do khung chung in (OGS-231).
// 6 tab trên URL (?tab=): Danh sách (mặc định) · Tình trạng (Phễu bán hàng cũ) · Tổng quan · Thông tin & Đầu mối · Danh mục việc · Vận hành
// thương mại. Khách đang chọn ?customer= dùng chung cho Tổng quan · Thông tin & Đầu mối · Danh mục việc. Quyền theo vai (máy chủ, mỗi lượt):
// clients-screen-model.ts — Finance mở thẳng tab Vận hành thương mại → Tổng quan, HTML không có nội dung tab đó; People → Không có quyền.
// US làm theo 5 đợt: đợt 1–2 xong Danh sách, Tình trạng, Tổng quan (+ màn Tạo khách hàng, Tạo Nhãn hàng); 3 tab còn lại đang làm.

type Params = Promise<{ spaceId: string }>;
type SearchParams = Promise<{ tab?: string | string[]; customer?: string | string[] }>;

export default async function CustomersPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ spaceId }, sp, session, t, tRole] = await Promise.all([
    params,
    searchParams,
    requireAuth(),
    getTranslations("components.clients.screen"),
    getTranslations("common.v63Nav.role"),
  ]);
  const viewer = await loadClientsViewer(session);
  if (viewer.kind === "none") forbidden();
  const visible = visibleClientsTabs(viewer);
  const tab = resolveClientsTab(sp.tab, visible);
  const customerId = parseClientParam(sp.customer);
  const tabs = visible.map((key) => ({ key, href: clientsTabHref(spaceId, key, customerId) }));

  return (
    <div className="min-w-0">
      <p className="text-[12px] font-medium text-os-muted">{tRole(viewer.roleKey)}</p>
      <p data-page-subtitle className="mb-3 text-[13px] text-os-muted">
        {t("moTa")}
      </p>
      <ClientsTabsBar tabs={tabs} active={tab} />
      <Suspense key={`${tab}:${customerId ?? ""}`} fallback={<ScreenLoading variant="table" rows={6} />}>
        <TabBody tab={tab} spaceId={spaceId} session={session} viewer={viewer} customerId={customerId} />
      </Suspense>
      <div className="mt-[var(--os-block-gap)]">
        <ClientsBackButton />
      </div>
    </div>
  );
}

async function TabBody({
  tab,
  spaceId,
  session,
  viewer,
  customerId,
}: {
  tab: ClientsTab;
  spaceId: string;
  session: AuthSession;
  viewer: ClientsViewer;
  customerId: string | null;
}) {
  const t = await getTranslations("components.clients.screen");
  if (tab === "status") return <PipelineSection spaceId={spaceId} readOnly={viewer.kind === "finance"} />;
  try {
    const rows = await loadClientRows(session, spaceId);
    if (tab === "list") {
      const [space, policy] = await Promise.all([
        db.space.findUnique({ where: { id: spaceId }, select: { key: true } }),
        loadCustomerPolicy(session, spaceId),
      ]);
      return (
        <ClientsListTab
          spaceId={spaceId}
          spaceKey={space?.key ?? "CRM"}
          rows={rows}
          viewerKind={viewer.kind}
          meName={session.user.name ?? ""}
          canCreate={viewer.canCreate}
          canExport={policy?.has("customer.export") ?? false}
        />
      );
    }
    if (tab === "overview") {
      const result = await loadClientsOverview(session, rows, customerId, viewer.canSeeMoney);
      if (result.kind === "forbidden") return <ScreenForbidden />;
      return <ClientsOverviewTab spaceId={spaceId} customers={rows} selected={result.selected} overview={result.overview} canCreate={viewer.canCreate} />;
    }
    // Đợt 3–5: Thông tin & Đầu mối · Danh mục việc · Vận hành thương mại — trong lúc làm, ô chọn khách vẫn giữ (dùng chung 3 tab) và có lối
    // mở phần tương ứng ở hồ sơ khách cũ (không mất chức năng đang có).
    const scoped = tab === "info" || tab === "catalog";
    const pickedId = tab === "info" ? (customerId ?? rows[0]?.id ?? null) : customerId;
    if (customerId && !rows.some((r) => r.id === customerId)) return <ScreenForbidden />;
    const legacyTab = tab === "info" ? "info" : tab === "catalog" ? "catalog" : "commerce";
    return (
      <div className="space-y-[var(--os-block-gap)]">
        {scoped && rows.length > 0 && <CustomerPicker spaceId={spaceId} tab={tab} customers={rows} value={pickedId} allowAll={tab !== "info"} />}
        <UnderConstruction tab title={t(`tab.${tab}`)} />
        {pickedId && (
          <p className="text-center text-[13px]">
            <Link href={`/spaces/${spaceId}/customers/${pickedId}?tab=${legacyTab}`} className="font-medium text-os-accent-ink underline-offset-2 hover:underline">
              {t("moHoSoCu")}
            </Link>
          </p>
        )}
      </div>
    );
  } catch (err) {
    unstable_rethrow(err);
    return <ScreenErrorRefresh />;
  }
}
