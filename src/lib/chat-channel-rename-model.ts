// Đổi tên kênh chat (EXC-1560) — luật thuần, dùng chung cho server (actions/chat.ts renameChannel) và giao diện
// (nút bút chì ở chat-header.tsx). Server vẫn là nơi quyết định: giao diện chỉ ẩn nút.

/** Cột chat_channel.name VarChar(100) — khớp createChannelSchema. */
export const CHANNEL_NAME_MAX = 100;

export const CHANNEL_NAME_REQUIRED_MESSAGE = "Tên nhóm bắt buộc";
export const CHANNEL_NAME_TOO_LONG_MESSAGE = `Tên nhóm tối đa ${CHANNEL_NAME_MAX} ký tự`;
export const RENAME_DM_MESSAGE = "Không đổi được tên tin nhắn riêng";
export const RENAME_FORBIDDEN_MESSAGE = "Chỉ người tạo nhóm hoặc người quản lý Chat mới đổi được tên nhóm này";

export interface RenamableChannel {
  type: "PUBLIC" | "PRIVATE" | "DM" | string;
  createdById: string | null | undefined;
}

/**
 * Lý do không cho đổi tên, hoặc null = được đổi. Giống luật xoá kênh: người tạo kênh hoặc người quản lý Chat
 * (RBAC "chat.manage"; ADMIN luôn có). Tin nhắn riêng 1–1 không có tên để đổi.
 */
export function channelRenameDeniedReason(channel: RenamableChannel, userId: string, canModerate: boolean): string | null {
  if (channel.type === "DM") return RENAME_DM_MESSAGE;
  if (canModerate) return null;
  if (channel.createdById && channel.createdById === userId) return null;
  return RENAME_FORBIDDEN_MESSAGE;
}

export function canRenameChannel(channel: RenamableChannel, userId: string, canModerate: boolean): boolean {
  return channelRenameDeniedReason(channel, userId, canModerate) === null;
}

/**
 * Ai nhận tin "danh sách kênh đổi" khi 1 dòng chat_channel đổi (trigger chat_channel_notify: thêm / xoá / đổi type, name).
 *   - Kênh công khai: mọi người (ai cũng thấy kênh trong danh sách).
 *   - Kênh riêng / DM bị sửa (vd đổi tên): thành viên của kênh — trước EXC-1560 họ không nhận, tên mới chỉ hiện khi tải lại.
 *   - Kênh riêng / DM mới tạo: không ai qua đường này — thành viên nhận qua membership_changed.
 *   (Kênh bị xoá — op DELETE — chat-realtime-server xử lý trước, gửi `channel_deleted` cho mọi người — EXC-1562.)
 */
export function channelChangedAudience(event: { channelType: string; op: string }): "everyone" | "members" | "none" {
  if (event.channelType === "PUBLIC") return "everyone";
  return event.op === "UPDATE" ? "members" : "none";
}

/** Lỗi của tên nhập vào (đã cắt khoảng trắng hai đầu), hoặc null = hợp lệ. Cùng câu với createChannelSchema. */
export function channelNameError(raw: string): string | null {
  const name = raw.trim();
  if (!name) return CHANNEL_NAME_REQUIRED_MESSAGE;
  if (name.length > CHANNEL_NAME_MAX) return CHANNEL_NAME_TOO_LONG_MESSAGE;
  return null;
}
