import type { ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import { OsTabs } from "@/components/os/os-ui";
import { HubError, HubForbidden, HubI18nProvider } from "@/components/company-hub/hub-ui";
import { InfoTab, MarketTab, TemplatesTab, TrainingTab } from "@/components/company-hub/hub-tabs";
import { hubViewerOf } from "@/lib/company-hub/hub-access";
import { getHubT } from "@/lib/company-hub/hub-locale";
import { HUB_TABS, hubTabHref, parseHubFilters, parseHubTab, type HubFilters, type HubSearchParams, type HubTab, type HubViewer } from "@/lib/company-hub/hub-model";
import { loadHubTab } from "@/lib/company-hub/hub-queries";
import { requireAuth } from "@/lib/require-auth";

// 08 · Company Hub (OGS-34 HUB-01..04): 4 tab trên URL (?tab=) — Company Info · Templates & SOP · Training & Reference · Market Update;
// ô tìm ghi ?q=; thanh lọc + chip nhóm (OGS-207) ghi dept, type, from, to, group (+ status, service ở Templates) — giá trị sai bỏ qua.
// Máy chủ kiểm companyHub.view TRƯỚC khi đọc gì, rồi chỉ trả bản ghi người xem được thấy (mức chia sẻ — bản Nội bộ cốt
// lõi chỉ người có companyHub.core.view). Nút Thêm / Sửa / Duyệt chỉ khi có companyHub.manage; Xoá chỉ khi có companyHub.delete (OGS-252 —
// CEO và People) (action kiểm lại). 5 trạng thái: tải (loading.tsx) · trống (1 dòng trong bảng) · lỗi (Thử lại) · có dữ liệu · không có
// quyền. Chữ VI / EN theo lựa chọn chung của người dùng (OGS-73).

type SearchParams = Promise<HubSearchParams>;

export default async function CompanyHubPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const tab = parseHubTab(sp.tab);
  const filters = parseHubFilters(tab, sp);
  const session = await requireAuth();
  const [{ locale, t }, viewer] = await Promise.all([getHubT(), hubViewerOf(session.user.id)]);
  if (!viewer.canView) {
    return (
      <HubI18nProvider locale={locale}>
        <HubForbidden />
      </HubI18nProvider>
    );
  }
  let body: ReactNode;
  try {
    body = await renderTab(viewer, tab, filters);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[company-hub] tải tab lỗi", err);
    body = <HubError />;
  }
  const tabs = HUB_TABS.map((k) => ({ key: k, label: t(`tabs.${k}`), href: hubTabHref(k) }));
  return (
    <HubI18nProvider locale={locale}>
      <div className="min-w-0">
        <OsTabs tabs={tabs} active={tab} ariaLabel={t("tabsAria")} className="min-w-0" />
        {body}
      </div>
    </HubI18nProvider>
  );
}

async function renderTab(viewer: HubViewer, tab: HubTab, filters: HubFilters) {
  const { data, options, counts, serviceGroups } = await loadHubTab(viewer, tab, filters);
  const common = { filters, counts, canManage: viewer.canManage, canDelete: viewer.canDelete, canViewCore: viewer.canViewCore };
  switch (data.tab) {
    case "info":
      return <InfoTab rows={data.rows} options={options} {...common} />;
    case "templates":
      return <TemplatesTab rows={data.rows} options={options} serviceGroups={serviceGroups} {...common} />;
    case "training":
      return <TrainingTab rows={data.rows} options={options} {...common} />;
    case "market":
      return <MarketTab rows={data.rows} {...common} />;
  }
}
