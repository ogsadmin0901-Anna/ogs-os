import { notFound } from "next/navigation";
import { HubForbidden, HubI18nProvider } from "@/components/company-hub/hub-ui";
import { TrainingDetail } from "@/components/company-hub/hub-detail";
import { hubViewerOf } from "@/lib/company-hub/hub-access";
import { getHubLocale } from "@/lib/company-hub/hub-locale";
import { loadTrainingDetail, loadOptions } from "@/lib/company-hub/hub-queries";
import { requireAuth } from "@/lib/require-auth";

// Bài đào tạo đọc ngay trong OS (OGS-34, OGS-99): nội dung (HTML mới hoặc markdown cũ), link nguồn, file. Không có / Nội bộ cốt lõi mà
// người xem không có quyền → 404.

export default async function HubTrainingPage({ params }: { params: Promise<{ id: string }> }) {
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
  const [data, options] = await Promise.all([loadTrainingDetail(viewer, id.slice(0, 40)), loadOptions(viewer, "training")]);
  if (!data) notFound();
  const manage = { canManage: viewer.canManage, canDelete: viewer.canDelete, canViewCore: viewer.canViewCore, options };
  return (
    <HubI18nProvider locale={locale}>
      <TrainingDetail row={data} manage={manage} />
    </HubI18nProvider>
  );
}
