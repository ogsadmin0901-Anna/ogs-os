import { notFound } from "next/navigation";
import { HubForbidden, HubI18nProvider } from "@/components/company-hub/hub-ui";
import { TemplateDetail } from "@/components/company-hub/hub-detail";
import { hubViewerOf } from "@/lib/company-hub/hub-access";
import { getHubLocale } from "@/lib/company-hub/hub-locale";
import { loadTemplateDetail } from "@/lib/company-hub/hub-queries";
import { requireAuth } from "@/lib/require-auth";

// Chi tiết mẫu + danh sách phiên bản (OGS-34). Mẫu không có / Nội bộ cốt lõi mà người xem không có quyền → 404 (không lộ là có tồn tại).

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
  const detail = await loadTemplateDetail(viewer, id.slice(0, 40));
  if (!detail) notFound();
  return (
    <HubI18nProvider locale={locale}>
      <TemplateDetail template={detail.template} versions={detail.versions} />
    </HubI18nProvider>
  );
}
