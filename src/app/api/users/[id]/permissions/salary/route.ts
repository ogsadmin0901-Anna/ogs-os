import { setSalaryAccess } from "@/actions/users";
import { readJsonBody, usersApiRoute } from "@/lib/users/users-api";

// OGS-168 — POST /api/users/:id/permissions/salary, body { enabled?: boolean } (mặc định true = cấp; false = thu): quyền xem lương
// riêng của 1 người. CHỈ CEO (users.salary_grant) — People, Admin, người khác → 403.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const POST = usersApiRoute<{ id: string }>(async (request, { id }) => {
  const body = await readJsonBody(request);
  return setSalaryAccess(id, (body.enabled ?? true) as boolean);
});
