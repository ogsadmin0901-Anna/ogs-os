import Link from "next/link";
import { redirect } from "next/navigation";
import { Bot } from "lucide-react";
import { auth } from "@/lib/auth";
import { requireAuth } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";
import { getAllUsers } from "@/actions/users";
import { getMyPermissions } from "@/actions/roles";
import { UserManagement } from "@/components/users/user-management";

export default async function UsersPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  // RBAC: cần users.view (admin luôn pass). Custom role có users.view cũng vào được.
  const perms = await getMyPermissions();
  if (!perms.includes("users.view")) redirect("/calendar");

  const users = await getAllUsers();
  // Cờ UI (server vẫn là nơi quyết định): nút Thêm / Sửa / Khoá / Xoá + ô đổi role (đổi role cần roles.manage).
  const permissions = {
    canCreate: perms.includes("users.create"),
    canEdit: perms.includes("users.edit"),
    canDelete: perms.includes("users.delete"),
    canChangeRole: perms.includes("roles.manage"),
  };

  const isAdmin = isSystemAdmin(await requireAuth());

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">User Management</h1>
          <p className="text-gray-500">Manage users and their roles</p>
        </div>
        {isAdmin && (
          <Link href="/users/agents" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-50">
            <Bot className="size-4" aria-hidden /> Agent AI
          </Link>
        )}
      </div>
      <UserManagement users={users} currentUserId={session.user.id} permissions={permissions} />
    </div>
  );
}
