import { createUser, listUsersForAdmin } from "@/actions/users";
import { readJsonBody, usersApiRoute } from "@/lib/users/users-api";

// OGS-168 — GET /api/users: danh sách tài khoản (cần users.view). POST /api/users: thêm tài khoản (users.create; vai trò khác DEV cần
// quyền đổi vai trò) — tài khoản mới ở Chờ kích hoạt. Body: { name, username, password, role }.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = usersApiRoute(() => listUsersForAdmin());

export const POST = usersApiRoute(async (request) => {
  const body = await readJsonBody(request);
  return createUser(body as Parameters<typeof createUser>[0]);
}, 201);
