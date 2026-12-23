import Link from "next/link";
import { redirect } from "next/navigation";
import { Bot } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { requireAuth } from "@/lib/require-auth";
import { loadUserManagementData } from "@/lib/users/user-management-page-data";
import { UserManagement } from "@/components/users/user-management";

export default async function UsersPage() {
  const t = await getTranslations("app.dashboard.users.page");
  const session = await auth();
  if (!session?.user) redirect("/login");
  // RBAC: cần users.view (admin luôn pass). Custom role có users.view cũng vào được. Dữ liệu dùng chung với /hr/accounts (OGS-204).
  const data = await loadUserManagementData(await requireAuth());
  if (!data) redirect("/calendar");
  const { isAdmin, props } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t("title")}</h1>
          <p className="text-gray-500">{t("subtitle")}</p>
        </div>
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
