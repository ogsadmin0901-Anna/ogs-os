import { agentRoute, readJson, requireString } from "@/lib/agent/api";
import { skipGroupThread } from "@/lib/agent/group-inbox";

// POST /api/agent/v1/groups/<channelId>/skip { rootId } — bot bỏ qua chuỗi `rootId` (tin không cần trả lời: chào hỏi, cảm ơn, người với
// người nói chuyện). Chuỗi chỉ quay lại GET /groups/inbox khi có tin mới của người sau lúc bỏ qua.
export const POST = agentRoute<{ channelId: string }>(async ({ session, request, params }) => {
  const body = await readJson(request);
  return skipGroupThread(session, params.channelId, requireString(body, "rootId"));
});
