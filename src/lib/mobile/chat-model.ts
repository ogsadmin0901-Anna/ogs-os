// Dạng dữ liệu chat trả cho Ogs OS App (EXC-1436) — THUẦN, test: chat-model.test.ts. Hợp đồng: docs/MOBILE-API.md (app:
// arena-os-app/src/features/chat/types.ts phải khớp). Dữ liệu gốc lấy từ server action chat có sẵn (src/actions/chat.ts).

import type { ChatAttachmentView } from "@/lib/chat-attachments";
import { messagePreview } from "@/lib/desktop-notify-rules";

export type MobileChannelType = "PUBLIC" | "PRIVATE" | "DM";

export interface MobileAuthor {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export interface MobileLastMessage {
  id: string;
  authorId: string;
  authorName: string;
  /** 1 dòng, đã bỏ định dạng; tin chỉ có tệp → "đã gửi ảnh"… */
  preview: string;
  createdAt: string;
}

export interface MobileConversation {
  id: string;
  type: MobileChannelType;
  /** Tin riêng: tên người kia; kênh / nhóm: tên kênh. */
  title: string;
  /** Tin riêng: ảnh người kia; kênh / nhóm: null. */
  avatarUrl: string | null;
  memberCount: number;
  isMember: boolean;
  unread: number;
  lastMessage: MobileLastMessage | null;
  /** Mốc sắp xếp (ISO): tin cuối, không có thì lúc kênh đổi gần nhất. */
  lastActivityAt: string;
}

export interface MobileMessage {
  id: string;
  channelId: string;
  parentId: string | null;
  content: string;
  createdAt: string;
  editedAt: string | null;
  author: MobileAuthor;
  attachments: ChatAttachmentView[];
  /** Số trả lời trong luồng (chỉ tin gốc). */
  replyCount: number;
  /** Cảm xúc đã thả (mỗi người × mỗi biểu tượng 1 dòng) — app tự gom số đếm. EXC-1465. */
  reactions: MobileReaction[];
}

/** 1 lượt thả cảm xúc. Sự kiện realtime `reaction` mang đúng 2 trường này + `added`. */
export interface MobileReaction {
  emoji: string;
  userId: string;
}

/** Kết quả sửa tin (PATCH /messages/<id>) — app thay nội dung + hiện "(đã sửa)". */
export interface MobileMessageEdit {
  id: string;
  channelId: string;
  parentId: string | null;
  content: string;
  editedAt: string | null;
}

/** Người chọn được để nhắn riêng (GET /users). */
export interface MobileChatUser {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export interface ChannelRow {
  id: string;
  name: string | null;
  type: MobileChannelType;
  updatedAt: Date;
  members: { user: { id: string; name: string; avatarUrl: string | null } }[];
  _count: { members: number };
}

export interface LastMessageRow {
  channelId: string;
  id: string;
  content: string;
  createdAt: Date;
  authorId: string;
  authorName: string | null;
  kinds: string[] | null;
}

const DM_FALLBACK = "Tin nhắn riêng";
const CHANNEL_FALLBACK = "Kênh không tên";

/** Tên hiển thị của 1 hội thoại với người xem `meId`. */
export function conversationTitle(channel: Pick<ChannelRow, "name" | "type" | "members">, meId: string): string {
  if (channel.type !== "DM") return channel.name?.trim() || CHANNEL_FALLBACK;
  const peer = channel.members.find((m) => m.user.id !== meId)?.user;
  return peer?.name?.trim() || DM_FALLBACK;
}

function dmPeerAvatar(channel: Pick<ChannelRow, "type" | "members">, meId: string): string | null {
  if (channel.type !== "DM") return null;
  return channel.members.find((m) => m.user.id !== meId)?.user.avatarUrl ?? null;
}

export function toLastMessage(row: LastMessageRow): MobileLastMessage {
  return {
    id: row.id,
    authorId: row.authorId,
    authorName: row.authorName?.trim() || "Người dùng",
    preview: messagePreview(row.content, (row.kinds ?? []).map((kind) => ({ kind }))),
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Danh sách hội thoại như sidebar Web (getChannels: kênh công khai + kênh / nhóm / tin riêng mình là thành viên) kèm số chưa đọc
 * (getUnreadCounts — khoá "__asOf" bị bỏ qua vì không phải id kênh) và tin cuối. Mới hoạt động lên đầu.
 */
export function buildConversations(
  channels: readonly ChannelRow[],
  unreadCounts: Readonly<Record<string, number>>,
  lastMessages: readonly LastMessageRow[],
  meId: string,
): MobileConversation[] {
  const lastByChannel = new Map(lastMessages.map((m) => [m.channelId, m]));
  const list = channels.map((channel): MobileConversation => {
    const last = lastByChannel.get(channel.id);
    const unread = unreadCounts[channel.id];
    return {
      id: channel.id,
      type: channel.type,
      title: conversationTitle(channel, meId),
      avatarUrl: dmPeerAvatar(channel, meId),
      memberCount: channel._count.members,
      isMember: channel.members.some((m) => m.user.id === meId),
      unread: typeof unread === "number" && unread > 0 ? unread : 0,
      lastMessage: last ? toLastMessage(last) : null,
      lastActivityAt: (last?.createdAt ?? channel.updatedAt).toISOString(),
    };
  });
  return list.sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt) || a.title.localeCompare(b.title, "vi"));
}

export interface MessageRow {
  id: string;
  channelId: string;
  parentId: string | null;
  content: string;
  createdAt: Date;
  editedAt: Date | null;
  author: { id: string; name: string; avatarUrl: string | null };
  attachments?: ChatAttachmentView[];
  _count?: { replies: number };
  reactions?: { emoji: string; userId: string }[];
}

export function toMobileMessage(row: MessageRow): MobileMessage {
  return {
    id: row.id,
    channelId: row.channelId,
    parentId: row.parentId,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt ? row.editedAt.toISOString() : null,
    author: { id: row.author.id, name: row.author.name, avatarUrl: row.author.avatarUrl ?? null },
    attachments: row.attachments ?? [],
    replyCount: row._count?.replies ?? 0,
    reactions: (row.reactions ?? []).map((r) => ({ emoji: r.emoji, userId: r.userId })),
  };
}

/** Chữ để so khi lọc theo tên: thường, bỏ dấu tiếng Việt (gõ "thang" vẫn ra "Thắng"). */
export function searchKey(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLocaleLowerCase("vi")
    .replace(/\s+/g, " ")
    .trim();
}

export const CHAT_USERS_MAX = 200;

/**
 * Danh sách người để mở tin nhắn riêng: bỏ chính mình (không nhắn riêng cho mình được), lọc theo tên (`q` — không phân biệt
 * hoa thường / dấu), giữ thứ tự gốc (theo tên), tối đa CHAT_USERS_MAX người.
 */
export function filterChatUsers(
  users: readonly { id: string; name: string; avatarUrl: string | null }[],
  q: string | null | undefined,
  meId: string,
): MobileChatUser[] {
  const key = searchKey(q ?? "");
  return users
    .filter((u) => u.id !== meId && (!key || searchKey(u.name).includes(key)))
    .slice(0, CHAT_USERS_MAX)
    .map((u) => ({ id: u.id, name: u.name, avatarUrl: u.avatarUrl ?? null }));
}
