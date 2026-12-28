import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { requireAuth } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";
import { getUsageOverview } from "@/actions/agent-usage";
import { AgentsTabs } from "@/components/agents/agents-tabs";
import { UsageBoard } from "@/components/agent-usage/usage-board";

// Users → Agent AI → Mức dùng (spec docs/superpowers/specs/2026-11-12-agent-usage-design.md): token Claude + request của từng bản chạy agent
// trong kỳ ?range=today|7d|30d (mặc định 7 ngày, giờ VN). CHỈ ADMIN hệ thống. Chỉ đọc.

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AgentUsagePage({ searchParams }: { searchParams: SearchParams }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (!isSystemAdmin(await requireAuth())) redirect("/users");

  const range = (await searchParams).range;
  const overview = await getUsageOverview(Array.isArray(range) ? (range[0] ?? null) : (range ?? null));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {/* OGS-321: tiêu đề "Agent AI" do khung chung in — trang chỉ giữ dòng mô tả + tab. */}
        <p data-page-subtitle className="text-gray-500">Mỗi agent đã dùng bao nhiêu token Claude và gọi OS bao nhiêu lần.</p>
        <AgentsTabs isAdmin />
      </div>
      <UsageBoard overview={overview} />
    </div>
  );
}
