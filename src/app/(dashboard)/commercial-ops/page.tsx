import { redirect } from "next/navigation";
import { requirePermissionOrForbidden } from "@/lib/rbac/forbidden";
import { V63_HREF } from "@/lib/app-shell/v63-nav-model";

// Link cũ của Commercial Operations (OGS-166). OGS-186: phân hệ đã bỏ — ai có clients.view thì chuyển về Clients, không có thì màn Không
// có quyền (403, câu chung — không tên bản ghi). Layout dashboard đã chặn trước bằng luật V63_ROUTE_RULES; ở đây kiểm lại khi chuyển trang.
export default async function Page() {
  await requirePermissionOrForbidden("clients.view");
  redirect(V63_HREF.clients);
}
