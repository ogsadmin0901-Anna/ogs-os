import "server-only";
import type { Prisma } from "@prisma/client";
import { currentAgentUserId, currentPersonUserId } from "@/lib/agent/context";
import { currentMcpUserId } from "@/lib/mcp/context";
import { isSystemAdmin, type AuthzSession } from "@/lib/permissions";
import { isFinCreatorScope } from "@/lib/tasks/fin-creator-model";
import { hrFinSpaceVisibilityWhere, hrFinVisibilityWhere, type HrFinViewer } from "@/lib/hr-fin/hr-fin-model";

// Lớp chặn HR_FIN (OGS-148) — MỘT hàm dùng chung cho mọi truy vấn ngoài space ở spec mục 8: Tất cả việc (danh sách, số đếm, thẻ CEO
// "Chưa gán người", /all-work/[itemId]), Việc của tôi (Toàn công ty), tìm kiếm, Lịch, menu space; và lõi readableWorkItemWhere /
// kiểm quyền space khi người gọi là agent / MCP (API /api/agent/v1/*, MCP, bộ nhớ, bot làm thay người). Luật thuần: hr-fin-model.ts.

/** Đang chạy qua API agent / MCP / bot làm thay người (không phải người bấm trên Web / app). */
export function isAiCaller(): boolean {
  return currentAgentUserId() !== undefined || currentMcpUserId() !== undefined || currentPersonUserId() !== undefined;
}

export function hrFinViewerOf(session: AuthzSession): HrFinViewer {
  return {
    userId: session.user.id,
    isAdmin: isSystemAdmin(session),
    isAi: isAiCaller(),
    // OGS-235: nhóm Tài chính thấy việc Finance mình tạo ở space HR & FIN (fin-creator-model.ts). Space vẫn ẩn (hrFinHiddenSpaceWhere).
    finCreator: isFinCreatorScope(session.user.workScope),
  };
}

/** Điều kiện việc: HR_FIN chỉ Admin hệ thống + thành viên space; agent / MCP không bao giờ. {} = không giới hạn. */
export function hrFinHiddenWhere(session: AuthzSession): Prisma.WorkItemWhereInput {
  return hrFinVisibilityWhere(hrFinViewerOf(session));
}

/** Như hrFinHiddenWhere cho bảng space. */
export function hrFinHiddenSpaceWhere(session: AuthzSession): Prisma.SpaceWhereInput {
  return hrFinSpaceVisibilityWhere(hrFinViewerOf(session));
}
