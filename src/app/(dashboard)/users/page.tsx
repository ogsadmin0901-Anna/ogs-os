import Link from "next/link";
import { redirect } from "next/navigation";
import { Bot } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { requireAuth } from "@/lib/require-auth";
import { loadUserManagementData } from "@/lib/users/user-management-page-data";
import { UserManagement } from "@/components/users/user-management";
import { canViewHrDirectory } from "@/lib/hr/access";
import { HR_HREF } from "@/lib/hr/people-nav-model";

// OGS-421: link cũ /users chuyển về tab People → Tài khoản & quyền → Người dùng (/hr/accounts). Riêng người có users.view mà không vào
// được khu People (vd vai tự tạo chỉ có users.view) vẫn mở màn cũ ở đây để link không gãy. /users/agents (Agent AI) giữ nguyên.
export default async function UsersPage() {
  const t = await getTranslations("app.dashboard.users.page");
  const session = await auth();
  if (!session?.user) redirect("/login");
  const authed = await requireAuth();
  if (await canViewHrDirectory(authed.user.id)) redirect(HR_HREF.accounts);
  // RBAC: cần users.view (admin luôn pass). Custom role có users.view cũng vào được. Dữ liệu dùng chung với /hr/accounts (OGS-204).
  const data = await loadUserManagementData(authed);
  if (!data) redirect("/calendar");
  const { isAdmin, props } = data;

  return (
    <div className="space-y-6">
      {/* OGS-321: tiêu đề do khung chung in — trang chỉ giữ dòng mô tả + nút. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p data-page-subtitle className="text-gray-500">{t("subtitle")}</p>
        {isAdmin && (
          <Link href="/users/agents" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-50">
            <Bot className="size-4" aria-hidden /> {t("agentAi")}
          </Link>
        )}
      </div>
      <UserManagement {...props} />
    </div>
  );
}
