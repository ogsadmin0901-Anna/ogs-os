import { mobileRoute } from "@/lib/mobile/api";
import { readConversation } from "@/lib/mobile/chat";

// POST /api/mobile/v1/conversations/<id>/read — đánh dấu đã đọc tới bây giờ (markAsRead, như Web).
export const dynamic = "force-dynamic";

export const POST = mobileRoute<{ id: string }>(async ({ session, params }) => readConversation(session, params.id));
