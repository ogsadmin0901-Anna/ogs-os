import { UnderConstruction } from "@/components/os/under-construction";
import { AttendanceCard } from "@/components/attendance/attendance-card";
import { requirePermissionOrForbidden } from "@/lib/rbac/forbidden";

// W34 Trang chủ Finance — trang tạm của menu V6.3 (OGS-166), có thẻ Check IN / OUT (OGS-194). Cần finance.view / finance.manage.
export default async function Page() {
  await requirePermissionOrForbidden("finance.view", "finance.manage");
  return (
    <>
      <AttendanceCard />
      <UnderConstruction navKey="finance-home" />
    </>
  );
}
