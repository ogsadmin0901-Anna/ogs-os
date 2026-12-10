import { ScreenLoading } from "@/components/screen-state";
import { getHubT } from "@/lib/company-hub/hub-locale";

// Company Hub — đang tải (OGS-34): khung bảng, không hiện số.
export default async function Loading() {
  const { t } = await getHubT();
  return <ScreenLoading variant="table" label={t("states.loading")} />;
}
