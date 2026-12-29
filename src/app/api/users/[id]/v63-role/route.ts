import { setUserV63Role, setUserV63Roles } from "@/actions/v63-access";
import { readJsonBody, usersApiRoute } from "@/lib/users/users-api";

// OGS-219 — PATCH /api/users/:id/v63-role: đổi Vai trò V6.3. Chỉ Admin hoặc CEO — vai khác (kể cả có quyền "Sửa phân quyền") → 403;
// gán / gỡ CEO chỉ CEO → 403; mã lạ (kể cả vai đã bỏ "salesops" — OGS-272) → 400.
// OGS-329 (1 tài khoản giữ nhiều vai): body { roles: ["finppl", "mgr"] } — phần tử đầu = vai chính; [] → 400 "Chọn ít nhất 1 vai".
// Vẫn nhận body cũ { role: "ceo" | "mgr" | "staff" | "fin" | "ppl" | "finppl" } = danh sách 1 vai (null / "" → "Chọn ít nhất 1 vai").

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const PATCH = usersApiRoute<{ id: string }>(async (request, { id }) => {
  const body = await readJsonBody(request);
  if ("roles" in body) return setUserV63Roles(id, body.roles);
  const role = typeof body.role === "string" && body.role !== "" ? body.role : null;
  return setUserV63Role(id, role);
});
