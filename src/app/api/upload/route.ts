import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertId, assertOwnedSpaceAccess, assertWorkItemAccess, type AuthzSession } from "@/lib/authz";
import { ATTACHMENT_TYPES, entityObjectKey, handleUpload } from "@/lib/upload-route";

// Upload file đính kèm cho 1 bug → R2 (form: file + bugId). Key: bugs/<bugId>-<ms>-<tên> (file cũ: attachments/…, xem lib/upload-route).
const BUG_DENIED = "Bug không tồn tại hoặc bạn không có quyền tải file lên";

/**
 * Quyền sửa bug: sửa được bug trong space của nó (của mình — báo / được giao — hoặc quyền "của người khác"), và sửa
 * được work item liên kết (nếu có). Bug không thuộc space nào (tạo từ
 * /bugs/new) → mọi người dùng đang hoạt động (getActiveRouteSession đã kiểm), cùng luật với assertBugWritable (actions/bugs.ts).
 */
async function authorizeBug(session: AuthzSession, rawId: string): Promise<string> {
  const bug = await db.bug.findUnique({
    where: { id: assertId(rawId, "Mã bug") },
    select: { id: true, spaceId: true, workItemId: true, reporterId: true, assigneeId: true },
  });
  if (!bug) throw new ActionError(BUG_DENIED);
  try {
    if (bug.spaceId) await assertOwnedSpaceAccess(session, bug.spaceId, "edit", [bug.reporterId, bug.assigneeId]);
    if (bug.workItemId) await assertWorkItemAccess(session, bug.workItemId, "edit");
  } catch (err) {
    if (err instanceof ActionError) throw new ActionError(BUG_DENIED);
    throw err;
  }
  return bug.id;
}

export async function POST(req: NextRequest) {
  return handleUpload(req, {
    entityField: "bugId",
    authorize: authorizeBug,
    objectKey: entityObjectKey("bug"),
    allowedTypes: ATTACHMENT_TYPES,
  });
}
