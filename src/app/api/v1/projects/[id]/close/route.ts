import { apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { closeClientProjectFor } from "@/lib/projects/client-project-server";

// POST /api/v1/projects/<id>/close (OGS-212) — Đóng dự án khách: Status HĐ → "Đã kết thúc". CEO / Finance (quyền Cấp PRJ) — người khác 403.
// Đã kết thúc → 409 (không đổi gì). Dự án nội bộ → 422. Việc còn mở giữ nguyên.
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) => {
  await readJsonBody(request);
  return closeClientProjectFor(session, params.id);
});
