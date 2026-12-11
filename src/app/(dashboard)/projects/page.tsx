import { redirect } from "next/navigation";
import { SpaceEntry } from "@/components/os/space-entry";
import { requireAuth } from "@/lib/require-auth";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import { deniedRedirectHref } from "@/lib/rbac/project-gate-model";

// 02 Dự án & Công việc (OGS-71): người không thuộc space dự án nào → "Chưa có space"; có space → chọn space.
// OGS-146: thiếu quyền "Xem Dự án & Công việc" → về Trang chủ kèm thông báo "Không có quyền".
export default async function ProjectsEntryPage() {
  const session = await requireAuth().catch(() => null);
  if (!session) redirect("/login");
  if (session.user.blockedSpaceTypes.length > 0) redirect(deniedRedirectHref(MY_WORK_HREF, "projects"));
  return <SpaceEntry navKey="projects" />;
}
