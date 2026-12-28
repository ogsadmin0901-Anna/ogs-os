import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { requireAuth } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";
import { listPendingReleases } from "@/actions/release-pending";
import { AgentsTabs } from "@/components/agents/agents-tabs";
import { ReleaseBoard } from "@/components/agent-releases/release-board";

// Users → Agent AI → Chờ phát hành: việc agent đã gộp code nhưng chưa lên production, nhóm theo repo; "Đã phát hành bản này" cho repo
// không có script deploy tự báo (actions/release-pending.ts). CHỈ ADMIN hệ thống — như tab Repo.

export default async function AgentReleasesPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (!isSystemAdmin(await requireAuth())) redirect("/users");

  const groups = await listPendingReleases();
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {/* OGS-321: tiêu đề "Agent AI" do khung chung in — trang chỉ giữ dòng mô tả + tab. */}
        <p data-page-subtitle className="text-gray-500">Việc agent đã gộp code, chờ lên production cho khách dùng.</p>
        <AgentsTabs isAdmin />
      </div>
      <ReleaseBoard groups={groups} />
    </div>
  );
}
