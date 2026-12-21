import { UnderConstruction } from "@/components/os/under-construction";
import { AttendanceCard } from "@/components/attendance/attendance-card";
import { requirePermissionOrForbidden } from "@/lib/rbac/forbidden";

// W35 Trang chủ People — trang tạm của menu V6.3 (OGS-166), có thẻ Check IN / OUT (OGS-194). Cần people.view.
export default async function Page() {
  await requirePermissionOrForbidden("people.view");
  return (
    <>
      <AttendanceCard />
      <UnderConstruction navKey="people-home" />
    </>
  );
}
