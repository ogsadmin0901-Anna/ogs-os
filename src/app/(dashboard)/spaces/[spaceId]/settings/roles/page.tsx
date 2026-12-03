import { notFound } from "next/navigation";
import { getSpacePermissionSettings } from "@/actions/space-roles";
import { MySpaceRole } from "@/components/spaces/roles/my-space-role";
import { SpaceRolesSettings, type RolesTab } from "@/components/spaces/roles/space-roles-settings";
import { db } from "@/lib/db";
import { getSpaceAccess } from "@/lib/authz";
import { requireAuth } from "@/lib/require-auth";
import { spacePermissionCatalog } from "@/lib/space-permissions";
import { humanUserWhere } from "@/lib/system-users";

// Cài đặt space → Vai trò & phân quyền (docs/SPACE-ROLES.md). Quản trị space (Owner / vai trò có "Quản trị space" /
// ADMIN): thành viên + vai trò, ma trận vai trò × quyền. Người khác: thông báo + vai trò và quyền của chính mình.

export default async function SpaceRolesPage({
  params,
  searchParams,
}: {
  params: Promise<{ spaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ spaceId }, sp] = await Promise.all([params, searchParams]);
  const session = await requireAuth();
  const access = await getSpaceAccess(session, spaceId).catch(() => null);
  if (!access) notFound();

  const header = (
    <div>
      <h1 className="text-[20px] font-bold text-slate-900">Vai trò &amp; phân quyền</h1>
      <p className="mt-1 text-[13px] text-slate-500">
        Ai trong space được làm gì. Mỗi thành viên giữ 1 vai trò; quyền của vai trò áp cho mọi thứ trong space (công việc, sprint,
        dự án). Quyền toàn app (Goals, Users…) cấp ở trang Roles.
      </p>
    </div>
  );

  if (!access.canManage) {
    return (
      <div className="max-w-5xl space-y-4">
        {header}
        <MySpaceRole roleName={access.roleName} permissions={access.permissions} catalog={spacePermissionCatalog(access.spaceType)} />
      </div>
    );
  }

  const [settings, users] = await Promise.all([
    getSpacePermissionSettings(spaceId),
    // Người thêm được vào space — không gồm tài khoản hệ thống (admin vẫn hiện trong danh sách thành viên nếu đã là thành viên).
    db.user.findMany({
      where: { locked: false, ...humanUserWhere() },
      select: { id: true, name: true, username: true, avatarUrl: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const tab = sp.tab === "matrix" ? "matrix" : "members";

  return (
    <div className="max-w-6xl space-y-4">
      {header}
      <SpaceRolesSettings spaceId={spaceId} initial={settings} users={users} initialTab={tab satisfies RolesTab} />
    </div>
  );
}
