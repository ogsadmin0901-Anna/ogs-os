import { mobileRoute, readJson } from "@/lib/mobile/api";
import { openDirectMessage } from "@/lib/mobile/chat";

// POST /api/mobile/v1/dm { userId } — mở tin nhắn riêng với 1 người đang hoạt động (createDM của Web): đã có thì trả hội thoại cũ,
// không tạo trùng → chi tiết hội thoại như GET /conversations/<id>. Người bị khoá / không tồn tại / chính mình → 400. EXC-1465.
export const dynamic = "force-dynamic";

export const POST = mobileRoute(async ({ session, request }) => openDirectMessage(session, await readJson(request)));
