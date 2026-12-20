import { changeUserRole } from "@/actions/users";
import { readJsonBody, usersApiRoute } from "@/lib/users/users-api";

// OGS-168 — PATCH /api/users/:id/role, body { role: "QA" | "DEV" | "SALE" | "OPERATION" | "ADMIN" }: đổi vai trò (loại tài khoản).
// Cần roles.manage hoặc users.role; chỉ Admin cấp được Admin; không hạ Admin đang hoạt động cuối cùng.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const PATCH = usersApiRoute<{ id: string }>(async (request, { id }) => {
  const body = await readJsonBody(request);
  return changeUserRole(id, typeof body.role === "string" ? body.role : "");
});
