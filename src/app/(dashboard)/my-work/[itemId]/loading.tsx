import { useTranslations } from "next-intl";
import { ScreenLoading } from "@/components/screen-state";

// OGS-242: màn việc gọn — đang tải (khung chờ).
export default function Loading() {
  const t = useTranslations("components.myWorkItem");
  return <ScreenLoading variant="page" rows={6} label={t("dangTai")} />;
}
