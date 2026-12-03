import type { NextRequest } from "next/server";
import { assertWorkItemAccess } from "@/lib/authz";
import { ATTACHMENT_TYPES, entityObjectKey, handleUpload } from "@/lib/upload-route";

// Upload file đính kèm cho 1 work item → R2 (form: file + workItemId).
// Cần xem được item (thành viên space + security level) và có quyền sửa item. Key: tasks/<workItemId>-<ms>-<tên>.
export async function POST(req: NextRequest) {
  return handleUpload(req, {
    entityField: "workItemId",
    authorize: async (session, workItemId) => (await assertWorkItemAccess(session, workItemId, "edit")).id,
    objectKey: entityObjectKey("workItem"),
    allowedTypes: ATTACHMENT_TYPES,
  });
}
