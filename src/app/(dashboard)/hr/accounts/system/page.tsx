import Link from "next/link";
import { redirect } from "next/navigation";
import { Bot } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { HrNav } from "@/components/hr/hr-ui";
import { SystemAccounts } from "@/components/users/system-accounts";
import { loadHrNavAccess, requireHrDirectoryPage } from "@/lib/hr/access";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import { deniedRedirectHref } from "@/lib/rbac/project-gate-model";
import { loadSystemAccountsData } from "@/lib/users/user-management-page-data";

// Mục con "Tài khoản hệ thống" của tab "Tài khoản & quyền" (OGS-421): 5 Bot + tài khoản dịch vụ, tách khỏi Người dùng. Cùng quyền với
// Người dùng (users.view); thiếu → về Việc của tôi kèm "Không có quyền". Không có token / secret ở dữ liệu trang.
export default async function HrSystemAccountsPage() {
  const t = await getTranslations("app.dashboard.hr.systemAccounts.page");
  const tUsers = await getTranslations("app.dashboard.users.page");
  const { session, viewer } = await requireHrDirectoryPage();
  const [data, nav] = await Promise.all([loadSystemAccountsData(session), loadHrNavAccess(session, viewer)]);
  if (!data) redirect(deniedRedirectHref(MY_WORK_HREF, "hr"));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-slate-500">{t("subtitle")}</p>
        {/* OGS-421: nút Agent AI (trước ở /users — link cũ nay chuyển về đây) giữ nguyên cho Admin. */}
        {data.isAdmin && (
          <Link href="/users/agents" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-50">
            <Bot className="size-4" aria-hidden /> {tUsers("agentAi")}
          </Link>
        )}
      </div>
      <HrNav access={nav} />
      <SystemAccounts rows={data.rows} currentUserId={data.currentUserId} canEdit={data.canEdit} viewerIsAdmin={data.isAdmin} />
    </div>
  );
}
