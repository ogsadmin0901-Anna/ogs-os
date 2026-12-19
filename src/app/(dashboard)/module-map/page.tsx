import { UnderConstruction } from "@/components/os/under-construction";
import { requirePermissionOrForbidden } from "@/lib/rbac/forbidden";

// Bản đồ module & quyền — trang tạm của menu V6.3 (OGS-166). Chỉ CEO (modulemap.view).
export default async function Page() {
  await requirePermissionOrForbidden("modulemap.view");
  return <UnderConstruction navKey="module-map" />;
}
