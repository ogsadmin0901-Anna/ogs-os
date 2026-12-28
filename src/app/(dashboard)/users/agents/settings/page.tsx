import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { requireAuth } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";
import { listAgents } from "@/actions/agents";
import { getWeekTokensByBot } from "@/actions/agent-usage";
import { AgentManagement } from "@/components/agents/agent-management";
import { AgentsTabs } from "@/components/agents/agents-tabs";

// Users → Agent AI → Cài đặt: agent có sẵn (phân quyền theo space, Toàn quyền, bật / tắt — actions/agents.ts). Repo mã nguồn ở tab
// riêng (/users/agents/repos). CHỈ ADMIN hệ thống.

export default async function AgentSettingsPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (!isSystemAdmin(await requireAuth())) redirect("/users");

  const [{ agents, spaces, people }, weekTokens] = await Promise.all([listAgents(), getWeekTokensByBot()]);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {/* OGS-321: tiêu đề "Agent AI" do khung chung in — trang chỉ giữ dòng mô tả + tab. */}
        <p data-page-subtitle className="text-gray-500">Huấn luyện, bổ sung agent có sẵn: quyền theo vai trò của agent trong từng space.</p>
        <AgentsTabs isAdmin />
      </div>

      <section aria-labelledby="agent-settings-agents" className="space-y-3">
        <h2 id="agent-settings-agents" className="text-[16px] font-semibold text-slate-900">
          Agent
        </h2>
        <AgentManagement agents={agents} spaces={spaces} people={people} weekTokens={weekTokens} />
      </section>
    </div>
  );
}
