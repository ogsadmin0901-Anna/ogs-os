import { apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { requestChangesFor } from "@/lib/approvals/approval-server";

// POST /api/v1/approvals/<loại>:<id gốc>/request-changes { reason } (OGS-179) — Trả sửa: lý do bắt buộc (rỗng / chỉ khoảng trắng → 400,
// không đổi gì). Mục về bước trả sửa của nguồn (việc → Đang làm, báo giá → Phiên bản mới ở Nháp, phụ lục / kế hoạch / ngân sách → Nháp).
// OGS-318: dòng Duyệt mã → Góp ý của khối Duyệt code (requestCodeChanges — Agent Dev sửa tiếp, lý do là góp ý).
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) => {
  const body = await readJsonBody(request);
  return requestChangesFor(session, params.id, body);
});
