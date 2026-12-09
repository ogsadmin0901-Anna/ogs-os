import { agentRoute, readJson } from "@/lib/agent/api";
import { saveUsageRun } from "@/lib/agent/usage";

// POST /api/agent/v1/usage { agentName, role, taskCode?, step, model, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens,
// costUsd?, durationMs, turns, ok, error?, promptParts? } — promptParts = { role, step, task, comments, knowledge, memory, diff, other }
// (ký tự từng phần ngữ cảnh đầu vào; phần lạ bỏ qua) — bộ chạy báo 1 lượt `claude -p` (thành công hay lỗi; error = lý do, chỉ lưu khi ok = false). Mọi token agent hợp lệ; lưu cho bot của
// token. Kiểm chặt (lib/agent/usage-model.ts) → 400 câu rõ. Trả { ok: true }. Xem ở Users → Agent AI → Mức dùng.
// Chạy cả khi bot bật Chỉ đọc (OGS-83): run log của Agent Control đọc từ đây.
export const POST = agentRoute(async ({ session, request }) => saveUsageRun(session, await readJson(request)), { controlExempt: true });
