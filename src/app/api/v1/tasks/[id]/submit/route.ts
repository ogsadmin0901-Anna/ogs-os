import { apiV1Route, mapped, readJsonBody } from "@/lib/tasks/api-v1";
import { submitInput } from "@/lib/tasks/task-api-model";
import { submitTaskForReview } from "@/actions/task-review";

// POST /api/v1/tasks/<id>/submit {reviewer_id?} (OGS-172) — Trình: việc → Chờ duyệt. Việc thường bắt buộc reviewer_id (Người duyệt cấp 1,
// không phải người làm); HR & FIN không cần (trình thẳng CEO). Phải có kết quả trước (POST …/result hoặc Link kết quả), không → 400.
// Không xem được → 404, không được trình → 403, đã Chờ duyệt / đã đóng → 409.
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ request, params }) => {
  const input = mapped(submitInput(await readJsonBody(request)));
  const result = await submitTaskForReview({ workItemId: params.id, reviewerId: (input.reviewerId as string | null) ?? null });
  return { id: params.id, status: result.to, pending_level: result.level };
});
