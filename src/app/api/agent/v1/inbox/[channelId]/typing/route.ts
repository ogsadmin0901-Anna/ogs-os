import { agentRoute, readJson } from "@/lib/agent/api";
import { setInboxTyping } from "@/lib/agent/inbox";

// POST /api/agent/v1/inbox/<channelId>/typing { status?: "thinking" | "reading" | "composing" | "off", label? } — chỉ báo "<tên bot> đang
// soạn…" trong cuộc nhắn riêng của bot hoặc kênh nhóm bot là thành viên (Agent CSKH), trong lúc người nhắn chờ. Bot nào cũng dùng được, tự chọn lúc báo + chữ (label ≤ 60 ký tự).
// Tự tắt sau 30 giây nếu không báo lại, hoặc khi tin của bot tới.
export const POST = agentRoute<{ channelId: string }>(async ({ session, request, params }) => {
  const body = await readJson(request);
  return setInboxTyping(session, params.channelId, { status: body.status, label: body.label });
  // Chạy cả khi bot bật Chỉ đọc (OGS-83): chỉ báo "đang soạn", không ghi tin.
}, { controlExempt: true });
