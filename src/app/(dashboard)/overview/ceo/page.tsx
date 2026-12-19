import { UnderConstruction } from "@/components/os/under-construction";
import { requirePermissionOrForbidden } from "@/lib/rbac/forbidden";

// W01 CEO Overview — trang tạm của menu V6.3 (OGS-166). Chỉ CEO (ceo.overview; Admin qua bypass).
export default async function Page() {
  await requirePermissionOrForbidden("ceo.overview");
  return <UnderConstruction navKey="ceo-overview" />;
}
