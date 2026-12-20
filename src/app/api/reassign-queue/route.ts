import { getReassignQueue } from "@/actions/users";
import { usersApiRoute } from "@/lib/users/users-api";

// OGS-168 — GET /api/reassign-queue: các mục đang Chờ của hàng chờ phân công lại + người nhận chọn được theo space.
// Cần users.reassign (CEO, People (v63_ppl), Admin) — khác → 403.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = usersApiRoute(() => getReassignQueue());
