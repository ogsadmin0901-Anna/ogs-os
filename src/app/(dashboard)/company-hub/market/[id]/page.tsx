import { notFound } from "next/navigation";
import { HubForbidden, HubI18nProvider } from "@/components/company-hub/hub-ui";
import { MarketDetail } from "@/components/company-hub/hub-detail";
import { hubViewerOf } from "@/lib/company-hub/hub-access";
import { getHubLocale } from "@/lib/company-hub/hub-locale";
import { loadMarketDetail, loadOptions } from "@/lib/company-hub/hub-queries";
import { requireAuth } from "@/lib/require-auth";

// Chi tiết bản tin Market Update (OGS-99): ô riêng của bản tin + nội dung, link nguồn, file. Bản Chờ duyệt chỉ người quản lý thấy;
// không có / Nội bộ cốt lõi mà người xem không có quyền → 404.

export default async function HubMarketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireAuth();
  const [locale, viewer] = await Promise.all([getHubLocale(), hubViewerOf(session.user.id)]);
  if (!viewer.canView) {
    return (
      <HubI18nProvider locale={locale}>
        <HubForbidden />
      </HubI18nProvider>
    );
  }
  const [data, options] = await Promise.all([loadMarketDetail(viewer, id.slice(0, 40)), loadOptions(viewer, "market")]);
  if (!data) notFound();
  const manage = { canManage: viewer.canManage, canDelete: viewer.canDelete, canViewCore: viewer.canViewCore, options };
  return (
    <HubI18nProvider locale={locale}>
      <MarketDetail row={data} manage={manage} />
    </HubI18nProvider>
  );
}
