import "server-only";
import { db } from "@/lib/db";
import type { AuthzSession } from "@/lib/authz";
import { AgentApiError } from "@/lib/agent/api";
import { buildDirectMessage } from "@/lib/agent/message-format";
import { createDM, sendMessage } from "@/actions/chat";

/**
 * Tin nhắn riêng (chat DM) KHÔNG gắn task — vd bản tin sáng gửi cho anh Thắng (quản lý product). Người nhận phải là người thật (không phải bot), còn
 * hoạt động và cùng ít nhất 1 space với bot, nên bot không nhắn được cho người ngoài phạm vi của nó. Chữ thường, tối đa
 * AGENT_DIRECT_MESSAGE_MAX_LENGTH. Dùng lại createDM / sendMessage của chat (cùng kiểm quyền, realtime, chưa đọc).
 */
export async function sendDirectMessage(session: AuthzSession, toUsername: string, text: string) {
  let content: string;
  try {
    content = buildDirectMessage(text);
  } catch (err) {
    throw new AgentApiError(400, err instanceof Error ? err.message : "Tin nhắn không hợp lệ");
  }
  const target = await db.user.findFirst({
    where: {
      username: toUsername.trim(),
      id: { not: session.user.id },
      locked: false,
      agentTokens: { none: {} },
      spaceMembers: { some: { space: { members: { some: { userId: session.user.id } } } } },
    },
    select: { id: true, name: true, username: true },
  });
  if (!target) throw new AgentApiError(404, `Không nhắn được cho "${toUsername}" — không có người này hoặc họ không cùng space với bot`);
  const channel = await createDM(target.id);
  const message = await sendMessage({ channelId: channel.id, content });
  return { to: { name: target.name, username: target.username }, channelId: channel.id, messageId: message.id, createdAt: message.createdAt.toISOString() };
}
