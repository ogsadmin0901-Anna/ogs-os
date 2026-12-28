import { apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { approveApprovalFor } from "@/lib/approvals/approval-server";

// POST /api/v1/approvals/<loại>:<id gốc>/approve (OGS-179) — Duyệt ở bước đang chờ người gọi, bằng hàm duyệt sẵn có của nguồn (tự kiểm lại
// quyền + trạng thái). Không có quyền → 403; mục đã được người khác xử lý / đổi trạng thái → 409 (hoặc 422 theo nguồn); id sai → 404.
// OGS-318: dòng Duyệt mã ("code:w-<id>" / "code:s-<id>") → Duyệt code của việc (approveCode: thường sang Đang gộp, bộ chạy gộp develop).
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) => {
  await readJsonBody(request);
  return approveApprovalFor(session, params.id);
});
