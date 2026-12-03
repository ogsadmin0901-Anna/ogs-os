import { mobileRoute } from "@/lib/mobile/api";
import { conversationDetail } from "@/lib/mobile/chat";

// GET /api/mobile/v1/conversations/<id> — tên + thành viên của 1 hội thoại (mở từ thông báo đẩy). Không có quyền → 403.
export const dynamic = "force-dynamic";

export const GET = mobileRoute<{ id: string }>(async ({ session, params }) => conversationDetail(session, params.id));
