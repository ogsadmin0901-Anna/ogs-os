import { notFound } from "next/navigation";
import { HubForbidden, HubI18nProvider } from "@/components/company-hub/hub-ui";
import { TemplateDetail } from "@/components/company-hub/hub-detail";
import { hubViewerOf } from "@/lib/company-hub/hub-access";
import { getHubLocale } from "@/lib/company-hub/hub-locale";
import { loadTemplateDetail, loadOptions } from "@/lib/company-hub/hub-queries";
import { requireAuth } from "@/lib/require-auth";

// Chi tiết mẫu (OGS-34, OGS-99): ô riêng + nội dung, link nguồn (link đầu = link chính), file, danh sách phiên bản. Mẫu không có / Nội bộ
// cốt lõi mà người xem không có quyền → 404 (không lộ là có tồn tại).

export default async function HubTemplatePage({ params }: { params: Promise<{ id: string }> }) {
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
  const [data, options] = await Promise.all([loadTemplateDetail(viewer, id.slice(0, 40)), loadOptions(viewer, "templates")]);
  if (!data) notFound();
  const manage = { canManage: viewer.canManage, canDelete: viewer.canDelete, canViewCore: viewer.canViewCore, options };
  return (
    <HubI18nProvider locale={locale}>
      <TemplateDetail template={data.template} versions={data.versions} manage={manage} />
    </HubI18nProvider>
  );
}
