import { notFound } from "next/navigation";
import { HubForbidden, HubI18nProvider } from "@/components/company-hub/hub-ui";
import { InfoDetail } from "@/components/company-hub/hub-detail";
import { hubViewerOf } from "@/lib/company-hub/hub-access";
import { getHubLocale } from "@/lib/company-hub/hub-locale";
import { loadInfoDetail, loadOptions } from "@/lib/company-hub/hub-queries";
import { requireAuth } from "@/lib/require-auth";

// Chi tiết tài liệu Company Info (OGS-99): nội dung, link nguồn, file đính kèm. Không có / Nội bộ cốt lõi mà người xem không có quyền → 404.

export default async function HubInfoPage({ params }: { params: Promise<{ id: string }> }) {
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
  const [data, options] = await Promise.all([loadInfoDetail(viewer, id.slice(0, 40)), loadOptions(viewer, "info")]);
  if (!data) notFound();
  const manage = { canManage: viewer.canManage, canDelete: viewer.canDelete, canViewCore: viewer.canViewCore, options };
  return (
    <HubI18nProvider locale={locale}>
      <InfoDetail row={data} manage={manage} />
    </HubI18nProvider>
  );
}
