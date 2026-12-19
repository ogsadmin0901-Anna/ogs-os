import { apiResult, apiV1Route, mapped, readJsonBody } from "@/lib/tasks/api-v1";
import { createSubtaskCore } from "@/lib/tasks/update-task-core";
import { subtaskCreateInput } from "@/lib/tasks/task-api-model";

// POST /api/v1/tasks/<id>/subtasks (OGS-171) — tạo việc con (bảng việc con đang có, không tính vào số việc chính). Đích (Không gian,
// khách, nhãn, dự án, dịch vụ) đọc từ việc cha, trả kèm ở `target` (chỉ đọc).
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) => {
  const created = await createSubtaskCore(session, params.id, mapped(subtaskCreateInput(await readJsonBody(request))));
  const t = created.target;
  return apiResult(201, {
    id: created.id,
    code: created.code,
    parent_id: created.parentId,
    target: { area: t.area, workspace: t.workspace, space: t.space, client: t.customer, brand: t.brand, project: t.project, service: t.service },
  });
});
