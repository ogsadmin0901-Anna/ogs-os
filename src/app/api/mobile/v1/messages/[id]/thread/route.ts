import { mobileRoute } from "@/lib/mobile/api";
import { threadMessages } from "@/lib/mobile/chat";

// GET /api/mobile/v1/messages/<id>/thread — tin gốc + các trả lời trong luồng (cũ trước). Không có quyền kênh → 403.
export const dynamic = "force-dynamic";

export const GET = mobileRoute<{ id: string }>(async ({ params }) => threadMessages(params.id));
