import { agentRoute, readJson } from "@/lib/agent/api";
import { setChecksForAgent } from "@/lib/agent/run-checks";

// PUT /api/agent/v1/tasks/KEY-12/checks { uiux?: boolean, tester?: boolean, reason?: string } — bot chọn chạy (true) / bỏ qua (false)
// Agent UI/UX và Agent Tester cho việc (work item hoặc mã subtask). Cùng quyền như /state. Luật (lib/agent/run-checks-model.ts):
// ô người đã chọn trên panel → bỏ qua, trả trong `ignored`; bỏ qua (false) chỉ khi ô chưa chọn; chạy (true) được trừ khi việc ở
// ai:cho-duyet-code / ai:dang-gop / ai:xong. Có ô bị từ chối → 409 (không ghi gì). Body sai → 400.
// Trả { runUiux, runUiuxLocked, runTester, runTesterLocked, ignored: ("uiux" | "tester")[] }.
export const PUT = agentRoute<{ code: string }>(async ({ session, request, params }) =>
  setChecksForAgent(session, params.code, await readJson(request)),
);
