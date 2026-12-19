import { apiResult, apiV1Route, mapped, readJsonBody } from "@/lib/tasks/api-v1";
import { createTaskCore } from "@/lib/tasks/create-task-core";
import { loadTaskView } from "@/lib/tasks/task-core-read";
import { taskCreateInput, taskDto } from "@/lib/tasks/task-api-model";

// POST /api/v1/tasks (OGS-171) — tạo 1 việc qua hàm tạo lõi. Header `Idempotency-Key`: cùng người + cùng khoá trong 24 giờ → trả lại đúng
// việc đã tạo (200, header Idempotent-Replayed: true), không tạo mới. Tạo mới → 201. Thân JSON snake_case (lib/tasks/task-api-model.ts).
export const dynamic = "force-dynamic";

export const POST = apiV1Route(async ({ session, request }) => {
  const input = mapped(taskCreateInput(await readJsonBody(request)));
  const created = await createTaskCore(session, input, { idempotencyKey: request.headers.get("idempotency-key") });
  const task = taskDto(await loadTaskView(session, created.id));
  return created.reused ? apiResult(200, task, { "Idempotent-Replayed": "true" }) : apiResult(201, task);
});
