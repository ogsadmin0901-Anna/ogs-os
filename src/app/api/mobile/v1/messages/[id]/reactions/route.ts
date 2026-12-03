import { mobileRoute, readJson } from "@/lib/mobile/api";
import { reactToMessage } from "@/lib/mobile/chat";

// POST /api/mobile/v1/messages/<id>/reactions { emoji } — thả cảm xúc; gọi lại cùng emoji = bỏ (toggleReaction của Web)
// → { added, reactions: [{ emoji, userId }] }. Không xem được kênh → 403; tin không còn → 404. Realtime: reaction. EXC-1465.
export const dynamic = "force-dynamic";

export const POST = mobileRoute<{ id: string }>(async ({ request, params }) =>
  reactToMessage(params.id, await readJson(request)),
);
