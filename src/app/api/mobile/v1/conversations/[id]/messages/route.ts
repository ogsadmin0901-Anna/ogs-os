import { mobileRoute, readJson } from "@/lib/mobile/api";
import { listMessages, postMessage } from "@/lib/mobile/chat";

// GET  /api/mobile/v1/conversations/<id>/messages[?before=<ISO>] — tin gốc, mới nhất trước, 30 tin / trang ({ messages, hasMore }).
// POST /api/mobile/v1/conversations/<id>/messages { content?, parentId?, attachments?: [{ key, fileName }] } — gửi tin (sendMessage).
export const dynamic = "force-dynamic";

export const GET = mobileRoute<{ id: string }>(async ({ request, params }) =>
  listMessages(params.id, request.nextUrl.searchParams.get("before")),
);

export const POST = mobileRoute<{ id: string }>(async ({ session, request, params }) =>
  postMessage(session, params.id, await readJson(request)),
);
