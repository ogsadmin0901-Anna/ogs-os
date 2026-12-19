import { UnderConstruction } from "@/components/os/under-construction";
import { requirePermissionOrForbidden } from "@/lib/rbac/forbidden";

// Commercial Operations — trang tạm của menu V6.3 (OGS-166). CEO, Finance (commercial_ops.view).
export default async function Page() {
  await requirePermissionOrForbidden("commercial_ops.view");
  return <UnderConstruction navKey="commercial-ops" />;
}
