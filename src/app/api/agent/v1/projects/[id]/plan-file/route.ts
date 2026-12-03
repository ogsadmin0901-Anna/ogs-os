import { agentRoute } from "@/lib/agent/api";
import { getAgentPlanFile } from "@/lib/agent/projects";

// GET /api/agent/v1/projects/<id>/plan-file — nội dung File plan (Excel) đã chuyển sang chữ lúc người tải lên: { name, sheets [{name, rows, cols}],
// text (mỗi sheet 1 bảng Markdown), truncated }. Đọc từ DB, không tải lại file. Chỉ Agent lên plan của dự án (token canPlan) — bot khác 403.
// Dự án chưa có file → 404 "Dự án chưa có File plan".
export const GET = agentRoute<{ id: string }>(async ({ session, params, canPlan }) => getAgentPlanFile(session, params.id, canPlan));
