import { ScreenLoading } from "@/components/screen-state";

// Đang tải tab Workload: khung chờ dùng chung (OGS-63) — không hiện số đếm.
export default function SpaceWorkloadLoading() {
  return <ScreenLoading variant="table" rows={5} label="Đang tải Workload…" />;
}
