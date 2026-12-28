import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { requireAuth } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";
import { getDemoRoutes } from "@/actions/demo-routes";
import { AgentsTabs } from "@/components/agents/agents-tabs";
import { DemoRoutesBoard } from "@/components/agent-demo-routes/demo-routes-board";

// Users → Agent AI → Group nhận demo: group chat nhận video demo của Agent Tester, chọn theo sản phẩm → repo → mặc định
// (actions/demo-routes.ts, spec docs/superpowers/specs/2026-11-23-demo-video-group-chat-design.md). CHỈ ADMIN hệ thống — như tab Repo.

export default async function AgentDemoGroupsPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (!isSystemAdmin(await requireAuth())) redirect("/users");

  const view = await getDemoRoutes();
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {/* OGS-321: tiêu đề "Agent AI" do khung chung in — trang chỉ giữ dòng mô tả + tab. */}
        <p data-page-subtitle className="text-gray-500">Chọn group chat nhận video demo khi Agent Tester kiểm đạt một việc.</p>
        <AgentsTabs isAdmin />
      </div>
      <DemoRoutesBoard view={view} />
    </div>
  );
}
