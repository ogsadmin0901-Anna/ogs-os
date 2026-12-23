// Bố cục bong bóng của Tin nhắn riêng (OGS-225, kiểu Zalo): tin của người đang đăng nhập nằm bên phải, không avatar; tin người kia nằm
// bên trái, có avatar. Tự nhắn cho chính mình → mọi tin bên phải. Kênh dự án không dùng (giữ dòng tin cũ — message-row.tsx).

export type BubbleSide = "right" | "left";

export interface BubbleLayout {
  side: BubbleSide;
  /** Avatar người gửi cạnh bong bóng — chỉ tin của người kia. Chưa gộp tin liên tiếp: tin nào của người kia cũng có avatar. */
  showAvatar: boolean;
}

export function bubbleLayout(authorId: string, currentUserId: string): BubbleLayout {
  const own = authorId === currentUserId;
  return { side: own ? "right" : "left", showAvatar: !own };
}

/** Chat riêng hiện dạng bong bóng; kênh (PUBLIC / PRIVATE) giữ dạng dòng tin. */
export function usesBubbles(channelType: string): boolean {
  return channelType === "DM";
}
