import { agentRoute, readJson } from "@/lib/agent/api";
import { advanceTask } from "@/lib/agent/advance";

// POST /api/agent/v1/tasks/KEY-12/advance { from, step? } — bot báo "xong bước", OS tự tính bước kế theo quy trình của việc (bỏ bước
// tắt, vào bước tự thêm, Xong khi hết bước) — lib/agent/advance.ts. `from` = trạng thái ai:* việc đang ở (lệch → 409); `step` = id bước
// tự thêm (workflow.current.id) khi `from` là ai:cho-buoc-agent. Trả { code, from, to, step: { id, title, kind } | null, status? }.
// Dùng cho: Dev giao code, bot kiểm Đạt, bước agent tự thêm Đạt, Dev gộp xong, bot gặp bước đã tắt. "Chưa đạt" vẫn dùng /state →
// ai:dang-code. Bước giao riêng cho bot khác → 409; bước người (ai:cho-nguoi) / Chờ duyệt code (người duyệt bật) → 403.
export const POST = agentRoute<{ code: string }>(async ({ session, request, params }) => advanceTask(session, params.code, await readJson(request)));
