import { NoAccessScreen } from "@/components/os/no-access-screen";

// Chuyển trang trong app tới khu ngoài quyền (OGS-166): layout của khu gọi forbidden() → màn Không có quyền trong khung menu.
export default function DashboardForbidden() {
  return <NoAccessScreen />;
}
