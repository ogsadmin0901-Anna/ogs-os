import { mobileRoute, readJson } from "@/lib/mobile/api";
import { deleteMobileMessage, editMobileMessage } from "@/lib/mobile/chat";

// PATCH  /api/mobile/v1/messages/<id> { content } — sửa tin của mình (editMessage của Web) → { id, channelId, parentId, content, editedAt }.
// DELETE /api/mobile/v1/messages/<id> — xoá tin (deleteMessage của Web: người gửi / người quản lý Chat) → { id }.
// Tin của người khác → 403; tin không còn → 404. Realtime: edit_message / delete_message (trigger Postgres, như Web). EXC-1465.
export const dynamic = "force-dynamic";

export const PATCH = mobileRoute<{ id: string }>(async ({ request, params }) =>
  editMobileMessage(params.id, await readJson(request)),
);

export const DELETE = mobileRoute<{ id: string }>(async ({ params }) => deleteMobileMessage(params.id));
