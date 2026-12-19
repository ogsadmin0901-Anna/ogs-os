import { ActionError } from "@/lib/action-error";
import { assertWorkItemAccess } from "@/lib/authz";
import { apiResult, apiV1Route, mapped, readJsonBody } from "@/lib/tasks/api-v1";
import { commentDto, commentInput } from "@/lib/tasks/task-api-model";
import { commentBodyError } from "@/lib/task-approval-model";
import { plainTextToHtml } from "@/lib/plain-html";
import { addComment, getComments } from "@/actions/comments";

// GET / POST /api/v1/tasks/<id>/comments (OGS-172) — bình luận của việc (bảng comment có sẵn, cùng danh sách với màn chi tiết việc).
// Xem / viết theo quyền xem việc hiện có (HR & FIN vẫn ẩn với người ngoài — OGS-148). Không xem được → 404. POST {body}: chữ thường
// (xuống dòng giữ nguyên), rỗng → 400.
export const dynamic = "force-dynamic";

export const GET = apiV1Route<{ id: string }>(async ({ session, params }) => {
  const item = await assertWorkItemAccess(session, params.id, "read");
  const rows = await getComments({ workItemId: item.id });
  return rows.map(commentDto);
});

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) => {
  const item = await assertWorkItemAccess(session, params.id, "read");
  const input = mapped(commentInput(await readJsonBody(request)));
  const body = typeof input.body === "string" ? input.body : "";
  const error = commentBodyError(body);
  if (error) throw new ActionError(error);
  const created = await addComment({ content: plainTextToHtml(body), workItemId: item.id });
  const author = { id: session.user.id, name: session.user.name ?? "" };
  return apiResult(201, commentDto({ id: created.id, content: created.content, createdAt: created.createdAt, author }));
});
