import { mobileRoute } from "@/lib/mobile/api";
import { listConversations } from "@/lib/mobile/chat";

// GET /api/mobile/v1/conversations — danh sách hội thoại như sidebar Web, kèm số chưa đọc + tin cuối (mới hoạt động lên đầu).
export const dynamic = "force-dynamic";

export const GET = mobileRoute(async ({ session }) => listConversations(session));
