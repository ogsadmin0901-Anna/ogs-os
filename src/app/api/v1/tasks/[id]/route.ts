import { apiV1Route, mapped, readJsonBody } from "@/lib/tasks/api-v1";
import { loadTaskView } from "@/lib/tasks/task-core-read";
import { updateTaskCore } from "@/lib/tasks/update-task-core";
import { taskDto, taskPatchInput } from "@/lib/tasks/task-api-model";

// GET / PATCH /api/v1/tasks/<id> (OGS-171) — 1 việc (cùng bản ghi với mọi màn). Không xem được → 404, không có quyền sửa → 403.
// PATCH: null = xoá giá trị; không đổi được Không gian; đổi khách thì phải gửi nhãn của khách mới.
export const dynamic = "force-dynamic";

export const GET = apiV1Route<{ id: string }>(async ({ session, params }) => taskDto(await loadTaskView(session, params.id)));

export const PATCH = apiV1Route<{ id: string }>(async ({ session, request, params }) => {
  await updateTaskCore(session, params.id, mapped(taskPatchInput(await readJsonBody(request))));
  return taskDto(await loadTaskView(session, params.id));
});
