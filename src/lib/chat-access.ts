import "server-only";
import type { ChannelType } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertId, isId } from "@/lib/ids";
import { canUsePublicChannels } from "@/lib/review-accounts";
import { isReviewUser } from "@/lib/review-accounts-server";

// Quyền đọc / gửi trong 1 kênh chat — dùng chung cho actions/chat, actions/chat-attachments và route
// /api/chat/attachments. Server-only, KHÔNG "use server" (export ở đây không thành endpoint).
//   PUBLIC → mọi người dùng đã đăng nhập (trừ tài khoản duyệt app — src/lib/review-accounts.ts); PRIVATE / DM → chỉ thành viên.

export interface ChannelInfo {
  id: string;
  type: ChannelType;
  createdById: string | null;
}

export async function loadChannel(channelId: unknown): Promise<ChannelInfo> {
  const id = assertId(channelId, "Mã kênh");
  const channel = await db.chatChannel.findUnique({
    where: { id },
    select: { id: true, type: true, createdById: true },
  });
  if (!channel) throw new ActionError("Channel not found");
  return channel;
}

/** Kênh còn tồn tại (mã sai định dạng → false). Không kiểm quyền. */
export async function channelExists(channelId: unknown): Promise<boolean> {
  if (!isId(channelId)) return false;
  return (await db.chatChannel.count({ where: { id: channelId } })) > 0;
}

export async function isChannelMember(channelId: string, userId: string): Promise<boolean> {
  const member = await db.channelMember.findUnique({
    where: { channelId_userId: { channelId, userId } },
    select: { id: true },
  });
  return member !== null;
}

/**
 * Người dùng được đọc / gửi trong kênh. PUBLIC: mọi người dùng đã đăng nhập (khớp getChannels, liệt kê mọi kênh
 * PUBLIC); PRIVATE và DM: phải là thành viên. Không được → ActionError "Forbidden".
 */
export async function requireChannelAccess(channelId: unknown, userId: string): Promise<ChannelInfo> {
  const channel = await loadChannel(channelId);
  if (channel.type === "PUBLIC" && (await publicChannelOpen(userId))) return channel;
  if (!(await isChannelMember(channel.id, userId))) throw new ActionError("Forbidden");
  return channel;
}

/** Như requireChannelAccess nhưng không ném (route handler). */
export async function canAccessChannel(channelId: unknown, userId: string): Promise<boolean> {
  if (!isId(channelId)) return false;
  const channel = await db.chatChannel.findUnique({ where: { id: channelId }, select: { id: true, type: true } });
  if (!channel) return false;
  if (channel.type === "PUBLIC" && (await publicChannelOpen(userId))) return true;
  return isChannelMember(channel.id, userId);
}

/** Người này đọc / gửi được trong kênh PUBLIC mà không cần là thành viên (tài khoản duyệt app thì không). */
async function publicChannelOpen(userId: string): Promise<boolean> {
  return canUsePublicChannels(await isReviewUser(userId));
}
