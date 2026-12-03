// Thông báo đẩy tin chat cho Ogs OS App (EXC-1436) — THUẦN, test: chat-push-model.test.ts. Dùng lại đúng luật popup của Web
// (src/lib/desktop-notify-rules.ts): tin riêng; @nhắc tên mình (kể cả @all khi là thành viên); trả lời trong luồng mình đã tham gia;
// tin gốc trong kênh / nhóm mình là thành viên. Không bao giờ đẩy cho chính người gửi. "Đang mở đúng kênh trên app" do app tự bỏ
// qua (app đang mở thì FCM không tự hiện thông báo — app quyết định).

import {
  DEFAULT_DESKTOP_NOTIFY_SETTINGS,
  buildChatPopup,
  chatNotifyReason,
  type ChatNotifyReason,
} from "@/lib/desktop-notify-rules";
import type { PushContent } from "@/lib/push/fcm-model";

/** Loại data của thông báo đẩy tin chat — app (arena-os-app/src/features/push) đọc `type` + `conversationId`. */
export const CHAT_PUSH_TYPE = "chat_message";

export interface ChatPushMessage {
  id: string;
  channelId: string;
  channelName: string | null;
  /** "DM" | "PRIVATE" | "PUBLIC" */
  channelType: string;
  parentId: string | null;
  content: string;
  author: { id: string; name: string | null; avatarUrl?: string | null };
  attachments: readonly { kind: string }[];
  /** Trả lời trong luồng: người mở luồng + người đã trả lời. */
  threadUserIds?: readonly string[];
}

export interface ChatPushCandidate {
  userId: string;
  name: string | null;
  isMember: boolean;
}

/** Vì sao `candidate` nhận đẩy cho tin này, hoặc null (không đẩy). */
export function chatPushReason(msg: ChatPushMessage, candidate: ChatPushCandidate): ChatNotifyReason | null {
  return chatNotifyReason(
    {
      authorId: msg.author.id,
      channelType: msg.channelType,
      isMember: candidate.isMember,
      parentId: msg.parentId,
      content: msg.content,
      threadUserIds: msg.threadUserIds,
    },
    { userId: candidate.userId, name: candidate.name },
    DEFAULT_DESKTOP_NOTIFY_SETTINGS,
    false,
  );
}

/**
 * Avatar dùng làm ảnh thông báo: chỉ link https (điện thoại tự tải, không kèm đăng nhập) và ảnh thường —
 * avatar agent là SVG theo đường dẫn tương đối (`/agents/x.svg`), thông báo điện thoại không hiện được → bỏ.
 */
export function pushImageUrl(avatarUrl: string | null | undefined): string | undefined {
  if (!avatarUrl?.startsWith("https://")) return undefined;
  const path = avatarUrl.split(/[?#]/)[0].toLowerCase();
  return path.endsWith(".svg") ? undefined : avatarUrl;
}

/** Tiêu đề / nội dung giống popup Web; data mang `conversationId` để bấm vào mở đúng hội thoại; ảnh = avatar người gửi. */
export function buildChatPush(msg: ChatPushMessage, reason: ChatNotifyReason): PushContent {
  const image = pushImageUrl(msg.author.avatarUrl);
  const popup = buildChatPopup({
    channelId: msg.channelId,
    channelName: msg.channelName,
    channelType: msg.channelType,
    content: msg.content,
    attachments: msg.attachments,
    author: { name: msg.author.name },
    reason,
    slot: { count: 1, lastAt: 0, authors: [msg.author.name?.trim() || "Người dùng"] },
  });
  return {
    title: popup.title,
    body: popup.body,
    tag: popup.tag,
    data: {
      type: CHAT_PUSH_TYPE,
      conversationId: msg.channelId,
      messageId: msg.id,
      parentId: msg.parentId ?? "",
      reason,
    },
    ...(image ? { image } : {}),
  };
}

/** Gom người nhận: mỗi người 1 lần, bỏ người gửi + người không có lý do nhận. */
export function planChatPush(
  msg: ChatPushMessage,
  candidates: readonly ChatPushCandidate[],
): { userId: string; push: PushContent }[] {
  const seen = new Set<string>();
  const plan: { userId: string; push: PushContent }[] = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.userId) || candidate.userId === msg.author.id) continue;
    seen.add(candidate.userId);
    const reason = chatPushReason(msg, candidate);
    if (reason) plan.push({ userId: candidate.userId, push: buildChatPush(msg, reason) });
  }
  return plan;
}
