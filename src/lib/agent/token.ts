import "server-only";
import { db } from "@/lib/db";
import { bearerToken, hashAgentToken } from "@/lib/agent/token-format";
import { countAgentRequest } from "@/lib/agent/usage-counter";

// Xác thực token Bearer của bot AI: tra theo SHA-256, loại token đã thu hồi / hết hạn / user bị khoá.

export interface VerifiedAgentToken {
  tokenId: string;
  userId: string;
  name: string;
  /** Bot được tự chốt spec (không cần người bình luận "DUYỆT SPEC"). */
  autoApproveSpec: boolean;
  /** Bot được lên plan cho dự án chọn nó ở ô "Agent lên plan" (Agent PO) — AgentToken.canPlan. */
  canPlan: boolean;
}

/** Header `Authorization` → token hợp lệ, hoặc null (không nói rõ sai ở đâu — không giúp kẻ dò). */
export async function verifyAgentToken(authorization: string | null): Promise<VerifiedAgentToken | null> {
  const token = bearerToken(authorization);
  if (!token) return null;
  const row = await db.agentToken.findUnique({
    where: { tokenHash: hashAgentToken(token) },
    select: { id: true, name: true, userId: true, autoApproveSpec: true, canPlan: true, revokedAt: true, expiresAt: true, user: { select: { accountStatus: true } } },
  });
  if (!row || row.revokedAt || row.user.accountStatus === "LOCKED") return null;
  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) return null;
  // Ghi lần dùng gần nhất — không chặn request nếu ghi lỗi.
  void db.agentToken.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } }).catch(() => {});
  // Đếm request theo ngày (tab Mức dùng) — mỗi request /api/agent/v1/* gọi hàm này đúng 1 lần (agentRoute / route ảnh đại diện).
  countAgentRequest(row.id);
  return { tokenId: row.id, userId: row.userId, name: row.name, autoApproveSpec: row.autoApproveSpec, canPlan: row.canPlan };
}
