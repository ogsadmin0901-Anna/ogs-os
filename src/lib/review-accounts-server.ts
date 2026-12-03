import "server-only";
import { db } from "@/lib/db";
import { isReviewOnlySpace, isReviewUsername } from "@/lib/review-accounts";

// Bản server của src/lib/review-accounts.ts. Phiên đăng nhập không mang username → tra 1 lần rồi nhớ trong tiến trình (luồng realtime gọi
// mỗi sự kiện chat cho mỗi kết nối — không được truy vấn DB mỗi lần). Username gần như không đổi; nhớ tối đa CACHE_MS cho chắc.

const CACHE_MS = 5 * 60_000;
const reviewByUser = new Map<string, { isReview: boolean; at: number }>();

/** `userId` là tài khoản duyệt app (Apple / Google)? */
export async function isReviewUser(userId: string): Promise<boolean> {
  const hit = reviewByUser.get(userId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.isReview;
  const user = await db.user.findUnique({ where: { id: userId }, select: { username: true } });
  const isReview = isReviewUsername(user?.username);
  reviewByUser.set(userId, { isReview, at: Date.now() });
  return isReview;
}

/** Người cùng kênh với `userId` (bỏ chính mình) — danh sách người nhắn tin của tài khoản duyệt app. */
export async function channelPeerIds(userId: string): Promise<string[]> {
  const rows = await db.channelMember.findMany({
    where: { channel: { members: { some: { userId } } }, userId: { not: userId } },
    select: { userId: true },
    distinct: ["userId"],
  });
  return rows.map((row) => row.userId);
}

/** `spaceId` là space demo của tài khoản duyệt app (xem isReviewOnlySpace)? */
export async function isReviewSpace(spaceId: string): Promise<boolean> {
  const members = await db.spaceMember.findMany({ where: { spaceId }, select: { user: { select: { username: true } } } });
  return isReviewOnlySpace(members.map((member) => member.user.username));
}
