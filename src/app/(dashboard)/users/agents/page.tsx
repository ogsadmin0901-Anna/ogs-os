import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { requireAuth } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";
import { isHumanUser } from "@/lib/projects/project-item-access";
import { getAgentHubOverview } from "@/actions/agent-hub";
import { listTraining, listTrainingSpaces } from "@/actions/agent-training";
import { parseHubSelection } from "@/lib/agent-training/hub";
import { AgentsTabs } from "@/components/agents/agents-tabs";
import { HubOverviewCells } from "@/components/agent-hub/hub-overview";
import { HubBoard } from "@/components/agent-hub/hub-board";

// Users → Agent AI → Kiến thức (trang chính, spec docs/superpowers/specs/2026-11-11-agent-ai-hub-design.md): 3 ô tổng quan, cột "Xem theo"
// (Tất cả / từng agent), danh sách kiến thức + duyệt. Lựa chọn trên URL: ?agent=<id>&kind=LESSON&scope=shared|<spaceId>&status=DRAFT&q=…
// (?role=dev của link cũ → agent đầu tiên của vai — lib/agent-training/hub.ts). MỌI NGƯỜI THẬT dạy / thêm / đọc / duyệt được (owner
// 2026-11-27); bot / SYSTEM không. Agent / token / repo: ./settings (chỉ Admin).

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AgentsPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const me = await requireAuth();
  if (!(await isHumanUser(me.user.id))) redirect("/");

  const params = await searchParams;
  // Vai lọc suy ra từ agent đang chọn → cần danh sách agent trước khi tải kiến thức.
  const [overview, spaces] = await Promise.all([getAgentHubOverview(), listTrainingSpaces()]);
  const { filters, agent } = parseHubSelection(params, overview.agents);
  const list = await listTraining(filters);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {/* OGS-321: tiêu đề "Agent AI" do khung chung in — trang chỉ giữ dòng mô tả + tab. */}
        <p data-page-subtitle className="text-gray-500">Xem các agent đang được dạy gì, dạy thêm và duyệt bài học agent tự ghi.</p>
        <AgentsTabs isAdmin={isSystemAdmin(me)} />
      </div>
      <HubOverviewCells overview={overview} />
      <HubBoard overview={overview} agent={agent} filters={filters} list={list} spaces={spaces} isAdmin={isSystemAdmin(me)} />
    </div>
  );
}
