import { useTranslations } from "next-intl";
import { ScreenLoading } from "@/components/screen-state";

// Tất cả việc — đang tải (OGS-141): khung lối tắt + bộ lọc + bảng.
export default function Loading() {
  const t = useTranslations("app.dashboard.allWork.loading");
  return <ScreenLoading variant="page" rows={8} label={t("dangTai")} />;
}
