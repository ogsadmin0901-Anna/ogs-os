import { unlockUser } from "@/actions/users";
import { usersApiRoute } from "@/lib/users/users-api";

// OGS-168 — POST /api/users/:id/unlock: mở khóa (users.edit) → Đang hoạt động. Mục hàng chờ đang Chờ giữ nguyên.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const POST = usersApiRoute<{ id: string }>((_request, { id }) => unlockUser(id));
