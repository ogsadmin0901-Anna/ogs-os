import { agentRoute } from "@/lib/agent/api";
import { attachmentLink } from "@/lib/agent/attachments";

// GET /api/agent/v1/attachments/<id> — { id, kind, name, mimeType, size, url }: link R2 ký ngắn hạn để bot tải 1 tệp chat (id lấy từ
// `attachments` của tin chờ trong GET /inbox hoặc /groups/inbox). Bot phải là thành viên kênh chứa tệp. Chỉ đọc.
export const GET = agentRoute<{ id: string }>(async ({ session, params }) => attachmentLink(session, params.id));
