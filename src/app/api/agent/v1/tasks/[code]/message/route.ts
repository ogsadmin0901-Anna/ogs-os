import { agentRoute, readJson, requireString } from "@/lib/agent/api";
import { sendTaskMessage } from "@/lib/agent/tasks";

// POST /api/agent/v1/tasks/KEY-12/message { to: "<username>", text } — nhắn riêng (chat DM) cho người liên quan tới task, vd hỏi người
// tạo US khi chưa rõ. Người nhận phải xem được task; tin tự kèm mã + link task. Chữ thường (không Markdown), tối đa 2000 ký tự.
export const POST = agentRoute<{ code: string }>(async ({ session, request, params }) => {
  const body = await readJson(request);
  return sendTaskMessage(session, params.code, requireString(body, "to"), requireString(body, "text"));
});
