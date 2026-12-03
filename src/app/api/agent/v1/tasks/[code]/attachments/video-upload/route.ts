import { agentRoute, readJson } from "@/lib/agent/api";
import { presignTaskVideo } from "@/lib/agent/video-upload";

// POST /api/agent/v1/tasks/KEY-12/attachments/video-upload { fileName, fileSize, mimeType } — bot xin vé tải THẲNG 1 video bằng chứng
// (.webm video/webm | .mp4 video/mp4, ≤ 500 MB) lên R2. Quyền = sửa được việc (như POST …/attachments). Trả { key, uploadUrl,
// headers, expiresInSec, maxBytes }: PUT file tới uploadUrl kèm đúng `headers` + Content-Length = fileSize trong expiresInSec giây (5 phút),
// rồi gọi …/video-complete { key, fileName }. Luật: lib/agent/video-upload-model.ts.
export const POST = agentRoute<{ code: string }>(async ({ session, request, params }) => presignTaskVideo(session, params.code, await readJson(request)));
