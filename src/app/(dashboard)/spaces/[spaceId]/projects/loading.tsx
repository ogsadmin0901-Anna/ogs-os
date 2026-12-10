import { ScreenLoading } from "@/components/screen-state";
import { useTranslations } from "next-intl";

// Đang tải danh sách dự án: khung chờ dùng chung (OGS-63) — không hiện số đếm.
export default function SpaceProjectsLoading() {
  const t = useTranslations("app.dashboard.spaces.spaceId.projects.loading");
  return <ScreenLoading variant="page" rows={4} label={t("dangTaiDuAn")} />;
}
