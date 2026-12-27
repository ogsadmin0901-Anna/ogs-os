import { setUserV63Role } from "@/actions/v63-access";
import { readJsonBody, usersApiRoute } from "@/lib/users/users-api";

// OGS-219 — PATCH /api/users/:id/v63-role, body { role: "ceo" | "mgr" | "staff" | "fin" | "ppl" | "finppl" | null }: đổi Vai trò V6.3 (null / ""
// = Chưa gán). Chỉ Admin hoặc CEO — vai khác (kể cả có quyền "Sửa phân quyền") → 403; gán / gỡ CEO chỉ CEO → 403; mã lạ (kể cả vai đã bỏ "salesops" — OGS-272) → 400.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const PATCH = usersApiRoute<{ id: string }>(async (request, { id }) => {
  const body = await readJsonBody(request);
  const role = typeof body.role === "string" && body.role !== "" ? body.role : null;
  return setUserV63Role(id, role);
});
