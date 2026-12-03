import "server-only";
import { db } from "@/lib/db";
import type { AuthzSession } from "@/lib/authz";
import { isId } from "@/lib/ids";
import { AgentApiError } from "@/lib/agent/api";
import { presignChatView } from "@/lib/chat-attachments-server";

// Bot tải 1 tệp chat (ảnh hoá đơn, ảnh chuyển khoản…) mà hộp thư DM / nhóm đã báo (`attachments` của tin chờ). Link xem tệp của người
// dùng (/api/chat/attachments/:id) cần phiên đăng nhập trình duyệt nên máy chạy bot không mở được — ở đây kiểm token bot rồi trả link
// R2 ký ngắn hạn. Chặt hơn luật đọc kênh: bot phải là THÀNH VIÊN của kênh chứa tệp (kể cả kênh PUBLIC), không thì 404.

export interface AgentAttachmentLink {
  id: string;
  kind: string;
  name: string;
  mimeType: string;
  size: number;
  /** Link R2 ký sẵn (GET thẳng, không cần token). */
  url: string;
}

export async function attachmentLink(session: AuthzSession, id: string): Promise<AgentAttachmentLink> {
  if (!isId(id)) throw new AgentApiError(404, "Không thấy tệp này");
  const file = await db.chatAttachment.findFirst({
    where: { id, message: { channel: { members: { some: { userId: session.user.id } } } } },
    select: { id: true, kind: true, fileName: true, fileKey: true, mimeType: true, fileSize: true },
  });
  if (!file) throw new AgentApiError(404, "Không thấy tệp này");
  const url = await presignChatView(file, true);
  return { id: file.id, kind: file.kind, name: file.fileName, mimeType: file.mimeType, size: file.fileSize, url };
}
