import { apiV1Route, mapped, readJsonBody } from "@/lib/tasks/api-v1";
import { requestChangesInput } from "@/lib/tasks/task-api-model";
import { decideTaskReview } from "@/actions/work-items";

// POST /api/v1/tasks/<id>/request-changes {reason, level?} (OGS-172) — Trả sửa ở cấp đang chờ: lý do bắt buộc (rỗng / chỉ khoảng trắng →
// 400, việc không đổi). Có lý do → việc về Đang làm, ghi dòng CHANGES_REQUESTED + bình luận "Yêu cầu sửa: …", báo người làm.
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ request, params }) => {
  const input = mapped(requestChangesInput(await readJsonBody(request)));
  const result = await decideTaskReview({
    workItemId: params.id,
    decision: "changes",
    reason: typeof input.reason === "string" ? input.reason : null,
    expectedLevel: input.expectedLevel as number | null,
  });
  return { id: result.id, status: result.status, level: result.level };
});
