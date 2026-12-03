import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { currentAgentUserId } from "@/lib/agent/context";

// Người sửa file vai trò / quy trình agent (docs/superpowers/specs/2026-11-18-agent-workflow-editor-design.md): mọi người ĐĂNG NHẬP
// (owner quyết, trước mắt) — nhưng KHÔNG phải bot: agent tự sửa luật của mình là lỗ hổng chèn lệnh. Bot = đang chạy trong route agent
// (token) hoặc tài khoản có token agent (kể cả đăng nhập web bằng tài khoản bot).

export const BOT_CANNOT_EDIT = "Agent không được sửa file vai trò hay quy trình — chỉ người sửa";

export async function requireHumanEditor(): Promise<AuthSession> {
  if (currentAgentUserId()) throw new ActionError(BOT_CANNOT_EDIT);
  const session = await requireAuth();
  const tokens = await db.agentToken.count({ where: { userId: session.user.id } });
  if (tokens > 0) throw new ActionError(BOT_CANNOT_EDIT);
  return session;
}
