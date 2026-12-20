import { redirect } from "next/navigation";
import { requirePermissionOrForbidden } from "@/lib/rbac/forbidden";
import { V63_HREF } from "@/lib/app-shell/v63-nav-model";

// Link cũ của "Bản đồ module & quyền" (OGS-166). OGS-183: nội dung thành tab "Quyền theo vai trò" của trang Hệ thống → chuyển sang tab
// đó. Quyền giữ như cũ: chỉ CEO (modulemap.view) — người khác nhận màn Không có quyền (403) ở đây hoặc ở layout dashboard.
export default async function Page() {
  await requirePermissionOrForbidden("modulemap.view");
  redirect(V63_HREF.roleMatrix);
}
