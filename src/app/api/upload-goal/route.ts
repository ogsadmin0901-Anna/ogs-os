import type { NextRequest } from "next/server";
import { requireGoalEditor } from "@/lib/goal-access";
import { ATTACHMENT_TYPES, handleUpload } from "@/lib/upload-route";
import { GOAL_UPLOAD_MAX_BYTES } from "@/lib/upload-guard";

// Upload file đính kèm cho goal (OUTPUT-based) → R2 (form: file + goalId), trả metadata để attachGoalFile lưu DB.
// Quyền: sửa goal (requireGoalEditor — goals.edit, hoặc goals.edit_own khi là PIC / người tạo). Key theo thư mục goal (goals/<goalId>/<ms>-<tên>)
// → attachGoalFile chỉ nhận file đúng thư mục của goal đó (lib/goal-files).

export async function POST(req: NextRequest) {
  return handleUpload(req, {
    entityField: "goalId",
    authorize: async (_session, goalId) => (await requireGoalEditor(goalId)).goal.id,
    objectKey: (goalId, safeName) => `goals/${goalId}/${Date.now()}-${safeName}`,
    allowedTypes: ATTACHMENT_TYPES,
    maxBytes: GOAL_UPLOAD_MAX_BYTES,
  });
}
