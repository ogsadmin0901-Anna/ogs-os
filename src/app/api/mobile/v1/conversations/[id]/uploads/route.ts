import { mobileRoute, readJson } from "@/lib/mobile/api";
import { requestUpload } from "@/lib/mobile/chat";

// POST /api/mobile/v1/conversations/<id>/uploads { fileName, fileSize } — xin link tải tệp lên R2 (requestChatUpload, như Web).
// App PUT thẳng tệp lên `uploadUrl` kèm đúng `headers`, rồi gửi tin với attachments [{ key, fileName }]. Xem docs/CHAT-ATTACHMENTS.md.
export const dynamic = "force-dynamic";

export const POST = mobileRoute<{ id: string }>(async ({ request, params }) => requestUpload(params.id, await readJson(request)));
