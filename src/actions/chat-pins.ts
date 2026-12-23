"use server";

import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertId } from "@/lib/ids";
import { requireChannelAccess } from "@/lib/chat-access";
import { CHAT_MESSAGE_INCLUDE } from "@/lib/chat/chat-message-include";
import { JUMP_LOAD_MAX, PIN_LIMIT, pinDecision, sortPins, type PinnedMessageView } from "@/lib/chat/chat-pin-model";

// Ghim tin ở thanh đầu kênh (OGS-225 — Anna chốt 23/12): mọi thành viên kênh (ai đọc / gửi được trong kênh — requireChannelAccess) ghim và
// bỏ ghim được; tối đa PIN_LIMIT tin mỗi kênh; chỉ tin cấp kênh. Ghim / bỏ ghim là UPDATE chat_message → trigger chat_message_notify bắn
// edit_message (kèm pinnedAt — lib/chat-realtime-server) → các máy đang mở kênh tải lại thanh ghim. Không đổi editedAt ("đã sửa").

/** Tin đang ghim của kênh, mới ghim đứng đầu. */
export async function getPinnedMessages(channelId: string): Promise<PinnedMessageView[]> {
  const session = await requireAuth();
  const ch = await requireChannelAccess(channelId, session);
  const rows = await db.chatMessage.findMany({
    where: { channelId: ch.id, parentId: null, pinnedAt: { not: null } },
    select: {
      id: true,
      content: true,
      createdAt: true,
      pinnedAt: true,
      authorId: true,
      author: { select: { name: true } },
      pinnedBy: { select: { name: true } },
      _count: { select: { attachments: true } },
    },
    orderBy: { pinnedAt: "desc" },
    take: PIN_LIMIT * 2,
  });
  return sortPins(
    rows.map((r) => ({
      id: r.id,
      content: r.content,
      authorId: r.authorId,
      authorName: r.author.name,
      createdAt: r.createdAt.toISOString(),
      pinnedAt: (r.pinnedAt ?? r.createdAt).toISOString(),
      pinnedByName: r.pinnedBy?.name ?? null,
      fileCount: r._count.attachments,
    })),
  );
}

/** Ghim 1 tin. Đã ghim → giữ nguyên. Kênh đã đủ 10 tin → báo lỗi (bỏ ghim bớt rồi ghim tiếp). */
export async function pinMessage(messageId: string): Promise<{ pinnedAt: string }> {
  const session = await requireAuth();
  const t = await getTranslations("components.chat.pinBar.errors");
  const id = assertId(messageId, "Mã tin nhắn");
  const msg = await db.chatMessage.findUnique({ where: { id }, select: { channelId: true, parentId: true } });
  if (!msg) throw new ActionError(t("notFound"));
  const ch = await requireChannelAccess(msg.channelId, session);

  const pinnedAt = await db.$transaction(async (tx) => {
    // Khoá dòng kênh: 2 người cùng ghim tin thứ 10 và 11 cùng lúc → chỉ 1 người qua.
    await tx.$queryRaw`SELECT id FROM chat_channel WHERE id = ${ch.id} FOR UPDATE`;
    const [current, pinnedCount] = await Promise.all([
      tx.chatMessage.findUnique({ where: { id }, select: { pinnedAt: true } }),
      tx.chatMessage.count({ where: { channelId: ch.id, parentId: null, pinnedAt: { not: null } } }),
    ]);
    if (!current) throw new ActionError(t("notFound"));
    const decision = pinDecision({ isReply: msg.parentId !== null, alreadyPinned: current.pinnedAt !== null, pinnedCount });
    if (decision === "already") return current.pinnedAt as Date;
    if (decision === "reply") throw new ActionError(t("reply"));
    if (decision === "limit") throw new ActionError(t("limit", { max: PIN_LIMIT }));
    const now = new Date();
    await tx.chatMessage.update({ where: { id }, data: { pinnedAt: now, pinnedById: session.user.id } });
    return now;
  });
  return { pinnedAt: pinnedAt.toISOString() };
}

/** Bỏ ghim 1 tin (mọi thành viên kênh). Tin chưa ghim → không làm gì. */
export async function unpinMessage(messageId: string): Promise<void> {
  const session = await requireAuth();
  const t = await getTranslations("components.chat.pinBar.errors");
  const id = assertId(messageId, "Mã tin nhắn");
  const msg = await db.chatMessage.findUnique({ where: { id }, select: { channelId: true } });
  if (!msg) throw new ActionError(t("notFound"));
  await requireChannelAccess(msg.channelId, session);
  await db.chatMessage.updateMany({ where: { id, pinnedAt: { not: null } }, data: { pinnedAt: null, pinnedById: null } });
}

/**
 * Nhảy tới 1 tin chưa có trên màn (bấm tin ghim / link "Mở tin nhắn gốc" trong việc): các tin cấp kênh từ tin đó tới ngay trước `before`
 * (tin cũ nhất đang hiện; không có → tới hiện tại), cũ trước. Quá JUMP_LOAD_MAX tin → "tooFar" (màn hình báo, nội dung vẫn xem ở thanh ghim).
 */
export async function getMessagesForJump(channelId: string, messageId: string, before: string | null) {
  const session = await requireAuth();
  const t = await getTranslations("components.chat.pinBar.errors");
  const ch = await requireChannelAccess(channelId, session);
  const id = assertId(messageId, "Mã tin nhắn");
  const target = await db.chatMessage.findFirst({ where: { id, channelId: ch.id }, select: { createdAt: true, parentId: true } });
  if (!target) throw new ActionError(t("notFound"));
  // Trả lời trong luồng → nhảy tới tin gốc của luồng.
  const anchorId = target.parentId ?? id;
  const anchor = target.parentId
    ? await db.chatMessage.findUnique({ where: { id: target.parentId }, select: { createdAt: true } })
    : target;
  if (!anchor) throw new ActionError(t("notFound"));
  const beforeDate = before ? new Date(before) : null;
  if (beforeDate && Number.isNaN(beforeDate.getTime())) throw new ActionError(t("notFound"));
  const where = {
    channelId: ch.id,
    parentId: null,
    createdAt: { gte: anchor.createdAt, ...(beforeDate ? { lt: beforeDate } : {}) },
  };
  const count = await db.chatMessage.count({ where });
  if (count > JUMP_LOAD_MAX) return { status: "tooFar" as const, anchorId };
  const messages = await db.chatMessage.findMany({
    where,
    include: { ...CHAT_MESSAGE_INCLUDE, _count: { select: { replies: true } } },
    orderBy: { createdAt: "asc" },
  });
  return { status: "ok" as const, anchorId, messages };
}
