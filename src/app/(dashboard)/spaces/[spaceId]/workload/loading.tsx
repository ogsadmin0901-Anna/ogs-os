import { ScreenLoading } from "@/components/screen-state";
import { useTranslations } from "next-intl";

// Đang tải tab Workload: khung chờ dùng chung (OGS-63) — không hiện số đếm.
export default function SpaceWorkloadLoading() {
  const t = useTranslations("app.dashboard.spaces.spaceId.workload.loading");
  return <ScreenLoading variant="table" rows={5} label={t("dangTai")} />;
}
