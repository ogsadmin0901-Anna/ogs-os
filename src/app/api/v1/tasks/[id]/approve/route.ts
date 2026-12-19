import { apiV1Route, mapped, readJsonBody } from "@/lib/tasks/api-v1";
import { approveInput } from "@/lib/tasks/task-api-model";
import { decideTaskReview } from "@/actions/work-items";

// POST /api/v1/tasks/<id>/approve {level?} (OGS-172) — Duyệt ở cấp đang chờ. Manager (Người duyệt) duyệt cấp 1 → việc vẫn Chờ duyệt,
// chờ CEO; CEO / Quản trị duyệt → Hoàn thành (ghi dòng cấp 2). `level` = cấp người gọi đang thấy chờ — đã đổi → 409 "Việc đã thay đổi,
// tải lại". Không được quyết ở cấp đó / người làm tự duyệt → 403.
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ request, params }) => {
  const input = mapped(approveInput(await readJsonBody(request)));
  const result = await decideTaskReview({ workItemId: params.id, decision: "approve", expectedLevel: input.expectedLevel as number | null });
  return { id: result.id, status: result.status, level: result.level };
});
