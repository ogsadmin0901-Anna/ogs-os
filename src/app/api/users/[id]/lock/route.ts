import { lockUser } from "@/actions/users";
import { usersApiRoute } from "@/lib/users/users-api";

// OGS-168 — POST /api/users/:id/lock: khóa tài khoản (users.edit). Cắt phiên, việc đang mở vào hàng chờ phân công lại.
// Trả { accountStatus: "LOCKED", queued: <số mục mới vào hàng chờ> }.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const POST = usersApiRoute<{ id: string }>((_request, { id }) => lockUser(id));
