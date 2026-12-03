import { updateSubItem, updateWorkItem } from "@/actions/work-items";
import { agentRoute, readJson, requireString } from "@/lib/agent/api";
import { markdownToHtml } from "@/lib/agent/markdown";
import { guardSpecWrite } from "@/lib/agent/task-write";
import { resolveTaskRef } from "@/lib/agent/task-ref";

// PUT /api/agent/v1/tasks/KEY-12/description { markdown } — ghi spec vào Mô tả task (Markdown → HTML). THAY toàn bộ mô tả cũ;
// quyền sửa task = đúng updateWorkItem. Spec gốc vẫn nằm trong docs/specs/ của repo. Việc người tạo trong dự án (không trong dây chuyền
// agent) → 403; việc PO đề xuất đang "can-sua" → ghi xong tự về "de-xuat" chờ duyệt lại (guardSpecWrite — lib/projects/plan-item.ts).
// Mã subtask → Mô tả của subtask (quyền = updateSubItem: sửa việc cha, hoặc subtask của mình); subtask không nằm trong plan → không khoá.
export const PUT = agentRoute<{ code: string }>(async ({ session, request, params }) => {
  const body = await readJson(request);
  const ref = await resolveTaskRef(session, params.code);
  const description = markdownToHtml(requireString(body, "markdown"));
  if (ref.kind === "subtask") {
    await updateSubItem(ref.id, { description });
  } else {
    const after = await guardSpecWrite(session, ref.id);
    await updateWorkItem(ref.id, { description });
    await after();
  }
  return { code: params.code, updated: true };
});
