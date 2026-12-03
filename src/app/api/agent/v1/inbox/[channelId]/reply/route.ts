import { agentRoute, readJson, requireString } from "@/lib/agent/api";
import { replyInInbox } from "@/lib/agent/inbox";

// POST /api/agent/v1/inbox/<channelId>/reply { text } — bot trả lời trong cuộc nhắn riêng của nó (lấy channelId từ GET /inbox).
// Chữ thường (không Markdown), tối đa 6000 ký tự.
export const POST = agentRoute<{ channelId: string }>(async ({ session, request, params }) => {
  const body = await readJson(request);
  return replyInInbox(session, params.channelId, requireString(body, "text"));
});
