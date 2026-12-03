import { agentRoute } from "@/lib/agent/api";
import { getAgentProject } from "@/lib/agent/projects";

// GET /api/agent/v1/projects/<id> — tên, goalNote, ngày, sản phẩm, PIC, planStatus / planNote / planApprovedAt, planFile ({name, size, uploadedAt, sheets} | null), chỉ tiêu (id, name, unit,
// target, actual — actual do người nhập; ghi chỉ tiêu qua PUT /targets) và các Epic theo thứ tự (code, title, status, targetIds) kèm US / Task con trực tiếp (code, title,
// type, status, assigneeUsername, sprint, aiState, labels). Chỉ trả việc bot xem được. Không xem được space → 404 "Dự án không tồn tại".
export const GET = agentRoute<{ id: string }>(async ({ session, params }) => getAgentProject(session, params.id));
