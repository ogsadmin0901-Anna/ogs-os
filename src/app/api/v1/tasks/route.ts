import { ApiV1Error, apiResult, apiV1Route, mapped, readJsonBody } from "@/lib/tasks/api-v1";
import { loadTaskPlan } from "@/lib/tasks/task-plan";
import { parsePlanApiQuery } from "@/lib/my-work-plan-model";
import { vnToday } from "@/lib/calendar-time";
import { createTaskCore } from "@/lib/tasks/create-task-core";
import { loadTaskView } from "@/lib/tasks/task-core-read";
import { taskCreateInput, taskDto } from "@/lib/tasks/task-api-model";
import { apiCreatedVia } from "@/lib/tasks/created-via-model";
import { currentCreatedVia } from "@/lib/tasks/created-via-server";

// POST /api/v1/tasks (OGS-171) — tạo 1 việc qua hàm tạo lõi. Header `Idempotency-Key`: cùng người + cùng khoá trong 24 giờ → trả lại đúng
// việc đã tạo (200, header Idempotent-Replayed: true), không tạo mới. Tạo mới → 201. Thân JSON snake_case (lib/tasks/task-api-model.ts).
export const dynamic = "force-dynamic";

// GET /api/v1/tasks?scope=mine|team|company&view=day|week|month&from=YYYY-MM-DD&workspace=&status=all|open|done|overdue|cancelled|archived&priority=P0,P1,P2
// (OGS-173; OGS-270: all không gồm Đã hủy + việc người gọi đã lưu trữ, thêm cancelled / archived) — kế hoạch việc theo khoảng ngày (hàm dùng chung src/lib/tasks/task-plan.ts, cùng luật với màn Việc của tôi). Chưa đăng
// nhập → 401; tham số sai → 422; phạm vi không được phép → 403.
export const GET = apiV1Route(async ({ session, request }) => {
  const now = new Date();
  const parsed = parsePlanApiQuery(Object.fromEntries(request.nextUrl.searchParams.entries()), vnToday(now));
  if ("error" in parsed) throw new ApiV1Error(422, parsed.error);
  return loadTaskPlan(session, parsed.query, now);
});

export const POST = apiV1Route(async ({ session, request }) => {
  const input = mapped(taskCreateInput(await readJsonBody(request)));
  // OGS-369: Nguồn tạo — API v1 do agent / công cụ ngoài gọi → agent (ChatGPT qua MCP → chatgpt).
  const created = await createTaskCore(session, input, { idempotencyKey: request.headers.get("idempotency-key"), createdVia: apiCreatedVia(currentCreatedVia()) });
  const task = taskDto(await loadTaskView(session, created.id));
  return created.reused ? apiResult(200, task, { "Idempotent-Replayed": "true" }) : apiResult(201, task);
});
