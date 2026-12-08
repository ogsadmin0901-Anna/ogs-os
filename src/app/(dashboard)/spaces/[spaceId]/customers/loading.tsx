import { ScreenLoading } from "@/components/screen-state";

// Đang tải danh sách khách hàng: khung chờ dùng chung (OGS-63) — không hiện "0 / 0 khách" khi chưa có dữ liệu.
export default function CustomersLoading() {
  return <ScreenLoading variant="table" rows={8} label="Đang tải khách hàng…" />;
}
