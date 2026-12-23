import { CHAT_ATTACHMENT_ORDER, CHAT_ATTACHMENT_SELECT } from "@/lib/chat-attachments";

/** Dữ liệu kèm 1 tin khi hiện trên màn chat (actions/chat getMessages / thread, actions/chat-pins nhảy tới tin ghim). */
export const CHAT_MESSAGE_INCLUDE = {
  author: { select: { id: true, name: true, role: true, avatarUrl: true } },
  reactions: { select: { emoji: true, userId: true, user: { select: { name: true } } } },
  attachments: { select: CHAT_ATTACHMENT_SELECT, orderBy: CHAT_ATTACHMENT_ORDER },
} as const;
