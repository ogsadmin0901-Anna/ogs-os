import { agentRoute, readJson, requireString } from "@/lib/agent/api";
import { sendDirectMessage } from "@/lib/agent/direct-message";

// POST /api/agent/v1/messages { to: "<username>", text } — nhắn riêng (chat DM) KHÔNG gắn task, vd gửi bản tin sáng cho anh Thắng (quản lý product).
// Người nhận phải cùng ít nhất 1 space với bot. Chữ thường (không Markdown — khung chat tự nhận link), tối đa 6000 ký tự.
export const POST = agentRoute(async ({ session, request }) => {
  const body = await readJson(request);
  return sendDirectMessage(session, requireString(body, "to"), requireString(body, "text"));
});
