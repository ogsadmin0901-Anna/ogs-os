import "server-only";
import type { ChannelType, SpaceType } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertId, isId } from "@/lib/ids";
import type { AuthzSession } from "@/lib/authz";
import { canUsePublicChannels } from "@/lib/review-accounts";
import { isReviewUser } from "@/lib/review-accounts-server";
import { canViewProjectId } from "@/lib/projects/project-access";
import { isPublicCompanyChannel } from "@/lib/chat/chat-channel-model";
import { isSpaceTypeBlocked } from "@/lib/rbac/project-gate-model";

// Quyền đọc / gửi trong 1 kênh chat — dùng chung cho actions/chat, actions/chat-attachments, lib/mobile/chat và route
// /api/chat/attachments. Server-only, KHÔNG "use server" (export ở đây không thành endpoint).
//   - Kênh công ty PUBLIC (không gắn dự án) → mọi người dùng đã đăng nhập (trừ tài khoản duyệt app — src/lib/review-accounts.ts).
//   - Kênh dự án (OGS-37 — có projectId; luôn coi là Riêng tư, kể cả dữ liệu cũ còn PUBLIC) → thành viên kênh HOẶC người xem được
//     dự án theo quyền dự án hiện có (canViewProjectId — EXC-1788: dự án Công khai = cả space, Riêng tư = người tham gia, PIC,
//     người tạo, quản lý space, ADMIN).
//   - Kênh công ty PRIVATE / DM → chỉ thành viên.
//   - OGS-146: kênh gắn dự án thuộc space loại Dự án mà người gọi thiếu quyền "Xem Dự án & Công việc" → chặn, kể cả thành viên kênh.

export interface ChannelInfo {
  id: string;
  type: ChannelType;
  createdById: string | null;
  projectId: string | null;
}

const CHANNEL_INFO_SELECT = { id: true, type: true, createdById: true, projectId: true } as const;

export async function loadChannel(channelId: unknown): Promise<ChannelInfo> {
  const id = assertId(channelId, "Mã nhóm");
  const channel = await db.chatChannel.findUnique({ where: { id }, select: CHANNEL_INFO_SELECT });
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

/** Người gọi đọc / gửi được trong kênh `channel` (đã nạp). */
async function canRead(channel: ChannelInfo, session: AuthzSession): Promise<boolean> {
  const userId = session.user.id;
  if (await projectAreaBlocked(channel, session)) return false;
  if (isPublicCompanyChannel(channel) && (await publicChannelOpen(userId))) return true;
  if (await isChannelMember(channel.id, userId)) return true;
  // Kênh dự án: xem được dự án là vào được kênh (không cần là thành viên).
  return channel.type !== "DM" && !!channel.projectId && (await canViewProjectId(session, channel.projectId));
}

/** OGS-146: kênh gắn dự án của space loại người gọi bị chặn (thiếu quyền "Xem Dự án & Công việc"). */
async function projectAreaBlocked(channel: ChannelInfo, session: AuthzSession): Promise<boolean> {
  if (!channel.projectId || !session.user.blockedSpaceTypes?.length) return false;
  const project = await db.spaceProject.findUnique({ where: { id: channel.projectId }, select: { space: { select: { type: true } } } });
  return isSpaceTypeBlocked(session.user.blockedSpaceTypes, project?.space.type);
}

/**
 * OGS-146: id các kênh gắn dự án thuộc space loại bị chặn `blocked` ([] khi không chặn gì — không truy vấn). Dùng để bỏ số chưa đọc,
 * tin realtime và thông báo đẩy của kênh đã ẩn.
 */
export async function blockedProjectChannelIds(blocked: readonly SpaceType[]): Promise<string[]> {
  if (blocked.length === 0) return [];
  const rows = await db.chatChannel.findMany({
    where: { project: { is: { space: { type: { in: [...blocked] } } } } },
    select: { id: true },
  });
  return rows.map((row) => row.id);
}

/** Người gọi vào được kênh nhờ xem được dự án (không phải thành viên, không phải kênh công khai) — getChannel cho tham gia luôn. */
export async function readsViaProject(channel: ChannelInfo, session: AuthzSession): Promise<boolean> {
  if (channel.type === "DM" || !channel.projectId) return false;
  if (await isChannelMember(channel.id, session.user.id)) return false;
  return canViewProjectId(session, channel.projectId);
}

/** Người dùng được đọc / gửi trong kênh. Không được → ActionError "Forbidden". */
export async function requireChannelAccess(channelId: unknown, session: AuthzSession): Promise<ChannelInfo> {
  const channel = await loadChannel(channelId);
  if (!(await canRead(channel, session))) throw new ActionError("Forbidden");
  return channel;
}

/** Như requireChannelAccess nhưng không ném (route handler, trang kênh). */
export async function canAccessChannel(channelId: unknown, session: AuthzSession): Promise<boolean> {
  if (!isId(channelId)) return false;
  const channel = await db.chatChannel.findUnique({ where: { id: channelId }, select: CHANNEL_INFO_SELECT });
  if (!channel) return false;
  return canRead(channel, session);
}

/** Người này đọc / gửi được trong kênh PUBLIC mà không cần là thành viên (tài khoản duyệt app thì không). */
async function publicChannelOpen(userId: string): Promise<boolean> {
  return canUsePublicChannels(await isReviewUser(userId));
}
