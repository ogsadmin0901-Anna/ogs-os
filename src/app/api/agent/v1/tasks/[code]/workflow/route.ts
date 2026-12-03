import { agentRoute, readJson } from "@/lib/agent/api";
import { setWorkflowForAgent } from "@/lib/agent/item-workflow";

// PUT /api/agent/v1/tasks/KEY-12/workflow { workflowId: string, reason?: string } — bot chọn quy trình cho việc (work item hoặc mã
// subtask; id lấy ở GET /workflows). Cùng quyền như /state. Luật (lib/agent/workflow-choice-model.ts botWorkflowPick): người đã chọn
// quy trình trên panel (khoá) → 409; việc đã tới ai:cho-review (Soát code) hoặc sau / đang cần người → 409; quy trình đã lưu trữ → 409;
// không có quy trình → 404; body sai → 400. Có đổi → ghi lịch sử việc (kèm lý do).
// Trả { workflowId, workflowLocked: false, workflow: { id, name, locked, workType, steps } } (= `workflow` của GET /tasks/KEY-12).
export const PUT = agentRoute<{ code: string }>(async ({ session, request, params }) =>
  setWorkflowForAgent(session, params.code, await readJson(request)),
);
