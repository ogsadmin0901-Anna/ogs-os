import { ScreenLoading } from "@/components/screen-state";
import { useTranslations } from "next-intl";

// Đang tải danh sách khách hàng: khung chờ dùng chung (OGS-63) — không hiện "0 / 0 khách" khi chưa có dữ liệu.
export default function CustomersLoading() {
  const t = useTranslations("app.dashboard.spaces.spaceId.customers.loading");
  return <ScreenLoading variant="table" rows={8} label={t("dangTaiKhachHang")} />;
}
