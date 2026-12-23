import { ScreenLoading } from "@/components/screen-state";

// Trang Nhãn hàng (OGS-216) đang tải — khung chờ cả trang (không dùng khung hồ sơ khách của thư mục cha).
export default function Loading() {
  return <ScreenLoading variant="page" />;
}
