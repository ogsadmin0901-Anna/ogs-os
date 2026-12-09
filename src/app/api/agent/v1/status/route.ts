import { agentRoute, readJson } from "@/lib/agent/api";
import { saveAgentStatus } from "@/lib/agent/status";

// POST /api/agent/v1/status { agentName, state: working|idle|paused|waiting|error, taskCode?, step?, label?, since, until?, detail? } —
// bộ chạy báo trạng thái hiện tại của 1 bản chạy (khi đổi việc / bước, nghỉ, chờ, lỗi + nhịp 60 giây). Mọi token agent hợp lệ; lưu
// cho bot của token, 1 dòng / bot + agentName. Kiểm chặt (lib/agent/status-model.ts) → 400 câu rõ. Trả { ok: true }. Xem ở /agents/live.
// Chạy cả khi bot bật Chỉ đọc (OGS-83): chỉ là báo trạng thái, không đổi dữ liệu nghiệp vụ.
export const POST = agentRoute(async ({ session, request }) => saveAgentStatus(session, await readJson(request)), { controlExempt: true });
