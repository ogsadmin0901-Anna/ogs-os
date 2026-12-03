// Luật xoá nhóm chat (EXC-1562) — logic thuần, dùng chung cho server (actions/chat deleteChannel) và hộp Thành viên.
//   - Tin nhắn riêng 1–1 (DM): không bao giờ xoá.
//   - Được xoá: người tạo nhóm, hoặc người quản lý Chat (RBAC "chat.manage"; ADMIN luôn có).
//   - Nhóm đang nhận tin báo đơn online / yêu cầu dịch vụ (RETAIL_ORDER_CHAT_CHANNEL / RETAIL_SERVICE_CHAT_CHANNEL):
//     chặn — xoá thì tin báo ngừng mà không ai biết. Nhận diện như lib/retail/chat-channel.ts: giá trị cấu hình là mã
//     kênh hoặc tên kênh (không phân biệt hoa thường).

export const DELETE_DM_ERROR = "Không thể xoá tin nhắn riêng";
export const DELETE_FORBIDDEN_ERROR = "Chỉ người tạo nhóm hoặc người quản lý Chat mới xoá được nhóm này";
export const DELETE_RETAIL_ERROR = "Nhóm đang nhận tin báo đơn / dịch vụ, đổi cấu hình trước khi xoá";

export interface DeletableChannel {
  id: string;
  type: string;
  name: string | null;
  createdById: string | null;
}

/** Nút "Xoá nhóm" hiện cho người này (server vẫn kiểm lại, kể cả nhóm báo đơn / dịch vụ). */
export function canDeleteChannel(
  channel: { type: string; createdById: string | null },
  userId: string,
  moderator: boolean,
): boolean {
  if (channel.type === "DM") return false;
  return moderator || (channel.createdById !== null && channel.createdById === userId);
}

/** Kênh là kênh nhận tin báo theo 1 trong các giá trị cấu hình (mã hoặc tên kênh; trống bị bỏ qua). */
export function isRetailNotifyChannel(
  channel: { id: string; name: string | null },
  configured: readonly (string | null | undefined)[],
): boolean {
  const name = channel.name?.toLowerCase() ?? null;
  return configured.some((raw) => {
    const ref = raw?.trim();
    if (!ref) return false;
    return ref === channel.id || (name !== null && ref.toLowerCase() === name);
  });
}

/** Lý do không được xoá (câu hiện cho người dùng), hoặc null = được xoá. */
export function channelDeleteDenial(
  channel: DeletableChannel,
  opts: { userId: string; moderator: boolean; retailRefs: readonly (string | null | undefined)[] },
): string | null {
  if (channel.type === "DM") return DELETE_DM_ERROR;
  if (!canDeleteChannel(channel, opts.userId, opts.moderator)) return DELETE_FORBIDDEN_ERROR;
  if (isRetailNotifyChannel(channel, opts.retailRefs)) return DELETE_RETAIL_ERROR;
  return null;
}
