import { apiV1Route } from "@/lib/tasks/api-v1";
import { loadTaskLookups } from "@/lib/tasks/task-lookups";

// GET /api/v1/lookups?client_id=&space_id= (OGS-171) — danh mục chọn khi tạo việc: Không gian theo vai trò (+ space), khách, nhãn theo
// khách, dự án, dịch vụ, người, team.
export const dynamic = "force-dynamic";

export const GET = apiV1Route(async ({ session, request }) => {
  const q = request.nextUrl.searchParams;
  return loadTaskLookups(session, { clientId: q.get("client_id"), spaceId: q.get("space_id") });
});
