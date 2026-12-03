import { agentRoute } from "@/lib/agent/api";
import { AI_STATE_META } from "@/lib/agent/pipeline";
import { db } from "@/lib/db";
import { isSystemAdmin } from "@/lib/permissions";
import { listAgentSpaces } from "@/lib/agent/tasks";

// GET /api/agent/v1/me — bot đang gọi là ai + quyền (fullAccess = toàn quyền / Admin) + các space bot vào được kèm vai trò (theo phân
// quyền trên OS: Users → Agent AI) + danh sách trạng thái dây chuyền (để AI tự kiểm tra kết nối).
export const GET = agentRoute(async ({ session, autoApproveSpec, canPlan }) => {
  const [user, spaces] = await Promise.all([
    db.user.findUnique({ where: { id: session.user.id }, select: { id: true, name: true, username: true, avatarUrl: true } }),
    listAgentSpaces(session),
  ]);
  return {
    user,
    /** true = toàn quyền (vai trò hệ thống ADMIN): mọi space, đọc / tạo / sửa / xoá việc như Admin. Bật / tắt ở Users → Agent AI. */
    fullAccess: isSystemAdmin(session),
    /** true = bot được tự chốt spec sau khi hỏi xong người đưa ra US (không cần người bình luận DUYỆT SPEC). */
    autoApproveSpec,
    /** true = bot được lên plan (tạo / sửa Epic + US) cho dự án chọn nó ở ô "Agent lên plan" khi plan chưa duyệt (Agent PO) — AgentToken.canPlan. */
    canPlan,
    spaces,
    states: Object.entries(AI_STATE_META).map(([name, meta]) => ({ name, title: meta.title })),
  };
});
