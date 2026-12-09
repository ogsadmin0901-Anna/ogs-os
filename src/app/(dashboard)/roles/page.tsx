import Link from "next/link";
import { redirect } from "next/navigation";
import { LayoutGrid } from "lucide-react";
import { getRolesWithMatrix, getUsersWithRoles, getMyPermissions } from "@/actions/roles";
import { RolesManager } from "@/components/roles/roles-manager";
import { requireAuth } from "@/lib/require-auth";
import { ensureFinanceSeeded } from "@/lib/finance/finance-access";
import { ensureCommerceSeeded } from "@/lib/commerce/commerce-access";
import { ensureDataHubSeeded } from "@/lib/data-hub/data-hub-access";

export default async function RolesPage() {
  const [perms, session] = await Promise.all([getMyPermissions(), requireAuth()]);
  if (!perms.includes("roles.view")) redirect("/calendar");
  // Quyền Finance + vai trò "Kế toán" (OGS-69) có sẵn trong ma trận trước khi ai mở /finance (chạy 1 lần / lần khởi động).
  // Quyền Commerce (OGS-80 / OGS-81) và Data Hub (OGS-83) có sẵn trong ma trận trước khi ai mở trang của chúng.
  await Promise.all([ensureFinanceSeeded(), ensureCommerceSeeded(), ensureDataHubSeeded()]);

  // getUsersWithRoles cần users.view → chỉ gọi khi có quyền, tránh throw làm crash trang
  // cho role chỉ có roles.view (phần "gán role cho user" ẩn).
  const canViewUsers = perms.includes("users.view");
  const [data, users] = await Promise.all([
    getRolesWithMatrix(),
    canViewUsers ? getUsersWithRoles() : Promise.resolve([]),
  ]);
  const canManage = perms.includes("roles.manage");

  return (
    <div className="max-w-6xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">Roles &amp; phân quyền</h1>
        <p className="mt-1 text-[13px] text-slate-500">
          Quyền toàn app theo menu (Goals, KPI, Users, Roles…). Mỗi user giữ một hoặc nhiều role; quyền là hợp các role. Admin luôn có mọi quyền.
        </p>
      </div>
      <aside
        aria-label="Quyền trong space"
        className="flex flex-col gap-2 rounded-lg border border-blue-100 bg-blue-50/60 px-4 py-3 text-[13px] text-slate-700 sm:flex-row sm:items-center"
      >
        <LayoutGrid className="hidden h-4 w-4 shrink-0 text-blue-600 sm:block" aria-hidden />
        <p className="min-w-0 flex-1">
          <span className="font-semibold text-slate-800">Quyền trong từng space</span> (công việc, sprint, khách hàng, bán hàng…) không nằm ở đây — mỗi
          space có vai trò riêng: <span className="font-medium text-slate-800">Space → Settings → Vai trò &amp; phân quyền</span>.
        </p>
        <Link
          href="/spaces"
          className="inline-flex h-8 shrink-0 items-center justify-center rounded-md border border-blue-200 bg-white px-3 text-[12px] font-semibold text-blue-700 transition-colors hover:bg-blue-50"
        >
          Mở danh sách space
        </Link>
      </aside>
      <RolesManager
        roles={data.roles}
        permissions={data.permissions}
        users={users}
        canManage={canManage}
        canViewUsers={canViewUsers}
        currentUserId={session.user.id}
        isAdmin={session.user.role === "ADMIN"}
      />
    </div>
  );
}
