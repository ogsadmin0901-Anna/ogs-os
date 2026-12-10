import { notFound } from "next/navigation";
import { HubForbidden, HubI18nProvider } from "@/components/company-hub/hub-ui";
import { TrainingDetail } from "@/components/company-hub/hub-detail";
import { hubViewerOf } from "@/lib/company-hub/hub-access";
import { getHubLocale } from "@/lib/company-hub/hub-locale";
import { loadTrainingDetail } from "@/lib/company-hub/hub-queries";
import { requireAuth } from "@/lib/require-auth";

// Bài đào tạo đọc ngay trong OS (OGS-34). Không có / Nội bộ cốt lõi mà người xem không có quyền → 404.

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
  const row = await loadTrainingDetail(viewer, id.slice(0, 40));
  if (!row) notFound();
  return (
    <HubI18nProvider locale={locale}>
      <TrainingDetail row={row} />
    </HubI18nProvider>
  );
}
