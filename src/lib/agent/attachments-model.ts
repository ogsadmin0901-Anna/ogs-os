// Tệp đính kèm của tin chat cho bot (hộp thư DM / nhóm): chỉ thông tin để bot chọn tệp cần xem (ảnh hoá đơn, ảnh chuyển khoản…); bot
// tải nội dung bằng GET /api/agent/v1/attachments/:id (lib/agent/attachments.ts). THUẦN — có test.

/** Trường cần đọc từ bảng chat_attachment (select của Prisma). */
export const ATTACHMENT_SELECT = {
  select: { id: true, kind: true, fileName: true, mimeType: true, fileSize: true },
  orderBy: { createdAt: "asc" },
} as const;

export interface AgentAttachmentRef {
  id: string;
  /** IMAGE | VIDEO | FILE */
  kind: string;
  name: string;
  mimeType: string;
  /** Byte. */
  size: number;
}

export function toAttachmentRefs(rows: readonly { id: string; kind: string; fileName: string; mimeType: string; fileSize: number }[]): AgentAttachmentRef[] {
  return rows.map((a) => ({ id: a.id, kind: a.kind, name: a.fileName, mimeType: a.mimeType, size: a.fileSize }));
}
