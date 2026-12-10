import Link from "next/link";
import { redirect } from "next/navigation";
import { LayoutGrid } from "lucide-react";
import { RolesManager } from "@/components/roles/roles-manager";
import { requireAuth } from "@/lib/require-auth";
import { loadRolesPageData } from "@/lib/rbac/roles-page-data";

// Lối vào cũ ở menu người dùng — cùng dữ liệu / quyền với tab Phân quyền ở 06 Nhân sự (/hr/roles, OGS-87).
export default async function RolesPage() {
  const data = await loadRolesPageData(await requireAuth());
  if (!data) redirect("/calendar");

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
      <RolesManager {...data} />
    </div>
  );
}
