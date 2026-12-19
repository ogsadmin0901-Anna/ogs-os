import { ScreenLoading } from "@/components/screen-state";

// Đang tải danh sách mục tiêu — khung chờ dùng chung (OGS-63 / OGS-167): không hiện số 0 hay "Chưa có mục tiêu".
export default function GoalsLoading() {
  return <ScreenLoading variant="page" rows={9} />;
}
