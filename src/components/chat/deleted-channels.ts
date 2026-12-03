// Kênh do chính tab này vừa xoá (hộp Thành viên → Xoá nhóm). Sự kiện realtime `channel_deleted` của kênh đó có thể tới
// trước khi trang kịp chuyển về /chat — provider bỏ qua thông báo "Nhóm đã bị xoá" cho người tự xoá.
const deletedHere = new Set<string>();

export function noteChannelDeletedHere(channelId: string): void {
  deletedHere.add(channelId);
}

export function forgetChannelDeletedHere(channelId: string): void {
  deletedHere.delete(channelId);
}

export function wasChannelDeletedHere(channelId: string): boolean {
  return deletedHere.has(channelId);
}
