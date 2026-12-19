import { ScreenLoading } from "@/components/screen-state";

// Đang tải 1 tab của space (Backlog, Board, Việc HR & FIN…) — khung chờ dùng chung (OGS-63 / OGS-167): không hiện số 0 hay
// "Chưa có việc" trong lúc tải. Tab có loading.tsx riêng (Khách hàng, Dự án…) thì dùng của tab đó.
export default function Loading() {
  return <ScreenLoading variant="page" rows={10} />;
}
