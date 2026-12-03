import { agentRoute, readJson } from "@/lib/agent/api";
import { getTaskDetail } from "@/lib/agent/tasks";
import { deleteTaskForAgent, updateTaskForAgent } from "@/lib/agent/task-write";

// GET /api/agent/v1/tasks/KEY-12 — chi tiết task: mô tả (chữ thường), nhãn, trạng thái AI, bình luận (cũ → mới, có cờ authorIsBot),
// `assignedBy` (người thật gần nhất giao cho người làm hiện tại | null), `direct` (việc giao thẳng đang chờ bot gọi làm).
// `for=<username>` (người vừa nhắn hỏi bot): chỉ khi người đó xem được task và task thuộc space của bot.
export const GET = agentRoute<{ code: string }>(
  async ({ session, params, scopeUserId }) => getTaskDetail(session, params.code, scopeUserId),
  { allowAsker: true },
);

// PATCH /api/agent/v1/tasks/KEY-12 { title?, description?, type?, status?, priority?, assignee?, parent?, sprint?, points?, estimate?,
// deadline?, startDate?, endDate?, labels? (thay toàn bộ nhãn thường; nhãn ai:* giữ nguyên), targets? (Epic gắn dự án: thay cả bộ chỉ
// tiêu) } — sửa các trường gửi lên (null = xoá giá trị). Bot vai trò ADMIN: mọi việc. Token canPlan (Agent PO): Epic của dự án bot làm
// PIC + US / Task con trực tiếp của nó; title / type / parent / assignee / sprint / points / targets chỉ sửa khi plan đang lên
// (dang-len-plan / can-sua / cho-duyet), không khi chưa bắt đầu hay đã duyệt (lib/agent/plan-scope.ts). Quyền sửa như người thật.
// Mọi bot đang là người làm: body CHỈ { assignee: "<username>" } → giao lại cho người (không phải bot) cùng space (xong việc giao thẳng).
// Mã subtask: chỉ { assignee?, repos?, status? } (trường khác → 400 "Subtask không đổi được <trường>"); lịch sử ghi subtask_activity.
export const PATCH = agentRoute<{ code: string }>(async ({ session, request, params, canPlan }) =>
  updateTaskForAgent(session, params.code, await readJson(request), { canPlan }),
);

// DELETE /api/agent/v1/tasks/KEY-12 — xoá task kiểu Jira (subtask xoá theo). CHỈ bot vai trò ADMIN (token canPlan cũng không xoá được).
// Mã subtask → 400 (không xoá subtask qua API agent).

export const DELETE = agentRoute<{ code: string }>(async ({ session, params }) => deleteTaskForAgent(session, params.code));
