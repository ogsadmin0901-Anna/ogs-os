import { agentRoute, readJson, requireString } from "@/lib/agent/api";
import { replyInGroupThread } from "@/lib/agent/group-inbox";

// POST /api/agent/v1/groups/<channelId>/reply { rootId, text } — bot trả lời trong chuỗi `rootId` của kênh nhóm nó là thành viên (lấy
// channelId + rootId từ GET /groups/inbox). Chữ thường (không Markdown), tối đa 6000 ký tự.
export const POST = agentRoute<{ channelId: string }>(async ({ session, request, params }) => {
  const body = await readJson(request);
  return replyInGroupThread(session, params.channelId, requireString(body, "rootId"), requireString(body, "text"));
});
