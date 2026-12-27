import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { requireAuth } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";
import { listAgentRepos } from "@/actions/agent-repos";
import { AgentsTabs } from "@/components/agents/agents-tabs";
import { RepoBoard } from "@/components/agent-repos/repo-board";

// Users → Agent AI → Repo: các repo của công ty agent được mở để code, kiểm và chạy thử (actions/agent-repos.ts). CHỈ ADMIN hệ thống.

export default async function AgentReposPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (!isSystemAdmin(await requireAuth())) redirect("/users");

  const { repos } = await listAgentRepos();
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {/* OGS-321: tiêu đề "Agent AI" do khung chung in — trang chỉ giữ dòng mô tả + tab. */}
        <p data-page-subtitle className="text-gray-500">Các repo agent được mở để code, kiểm và chạy thử.</p>
        <AgentsTabs isAdmin />
      </div>
      <RepoBoard repos={repos} />
    </div>
  );
}
