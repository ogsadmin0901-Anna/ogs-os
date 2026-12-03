import { mobileRoute } from "@/lib/mobile/api";
import { listChatUsers } from "@/lib/mobile/chat";

// GET /api/mobile/v1/users[?q=<tên>] — người đang hoạt động để mở tin nhắn riêng (bỏ chính mình), lọc tên không phân biệt dấu,
// theo tên A→Z, tối đa 200 → [{ id, name, avatarUrl }]. EXC-1465.
export const dynamic = "force-dynamic";

export const GET = mobileRoute(async ({ session, request }) =>
  listChatUsers(session, request.nextUrl.searchParams.get("q")),
);
