import { ScreenLoading } from "@/components/screen-state";

// Đang tải danh sách dự án: khung chờ dùng chung (OGS-63) — không hiện số đếm.
export default function SpaceProjectsLoading() {
  return <ScreenLoading variant="page" rows={4} label="Đang tải dự án…" />;
}
