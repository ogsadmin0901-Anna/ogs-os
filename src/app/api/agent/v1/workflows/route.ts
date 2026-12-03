import { agentRoute } from "@/lib/agent/api";
import { listWorkflowsForAgent } from "@/lib/agent/item-workflow";

// GET /api/agent/v1/workflows — các quy trình có tên đang dùng (không gồm quy trình đã lưu trữ), theo tên:
// { data: [{ id, name, whenToUse, steps: { spec, code, review, uiux, tester, approve, merge: { enabled, mode?, instructions } },
//   order: [{ id, kind: "builtin" | "agent" | "human", title, enabled, instructions, doer: { role?, botId?, botName?, personId?,
//   personName? } }] }] } — `order` = mọi bước theo thứ tự, gồm bước tự thêm (docs/superpowers/specs/2026-11-20-workflow-flexible-steps-
//   design.md mục 5); `steps` giữ nguyên cho bộ chạy cũ.
// Agent PO (lúc viết spec / lên plan) và Agent Dev (lúc nhận việc giao thẳng) đọc `whenToUse` để chọn quy trình cho việc rồi gọi
// PUT /tasks/KEY-12/workflow. Chỉ đọc; người tạo / sửa quy trình ở Users → Agent AI → Quy trình (lib/agent/workflow-choice-model.ts).
export const GET = agentRoute(async () => listWorkflowsForAgent());
