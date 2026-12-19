import { UnderConstruction } from "@/components/os/under-construction";
import { requirePermissionOrForbidden } from "@/lib/rbac/forbidden";

// W35 Trang chủ People — trang tạm của menu V6.3 (OGS-166). Cần people.view.
export default async function Page() {
  await requirePermissionOrForbidden("people.view");
  return <UnderConstruction navKey="people-home" />;
}
