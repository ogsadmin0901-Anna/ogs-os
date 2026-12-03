import { mobileRoute } from "@/lib/mobile/api";
import { attachmentUrl } from "@/lib/mobile/chat";

// GET /api/mobile/v1/attachments/<id>[?download=1] — { url } ký ngắn hạn để app hiện ảnh / mở tệp (cùng luật đọc như Web).
export const dynamic = "force-dynamic";

export const GET = mobileRoute<{ id: string }>(async ({ session, request, params }) =>
  attachmentUrl(session, params.id, request.nextUrl.searchParams.get("download") === "1"),
);
