import { addComment } from "@/actions/comments";
import { agentRoute, readJson, requireString } from "@/lib/agent/api";
import { markdownToHtml } from "@/lib/agent/markdown";
import { resolveTaskRef } from "@/lib/agent/task-ref";
import { commentScope } from "@/lib/agent/task-ref-model";

// POST /api/agent/v1/tasks/KEY-12/comments { markdown } — đăng bình luận (Markdown → HTML) với tư cách bot. Nhắc người bằng @Tên đầy đủ
// như trên QMS để họ nhận thông báo. Quyền & thông báo = đúng addComment (comment.create của space). Mã subtask → bình luận vào subtask.
export const POST = agentRoute<{ code: string }>(async ({ session, request, params }) => {
  const body = await readJson(request);
  const ref = await resolveTaskRef(session, params.code);
  const comment = await addComment({ content: markdownToHtml(requireString(body, "markdown")), ...commentScope(ref) });
  return { id: comment.id, createdAt: comment.createdAt.toISOString() };
});
