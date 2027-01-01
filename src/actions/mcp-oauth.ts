"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { createAuthCode, findActiveUserGrant, findClient, isRedirectAllowedNow, listUserGrants, revokeUserGrant } from "@/lib/mcp/oauth";
import { checkAuthorizeParams, clientLabel, redirectWith } from "@/lib/mcp/oauth-model";
import { isId } from "@/lib/ids";
import { createNotification } from "@/lib/notify";
import { writeAuditLog } from "@/lib/audit/audit-log";
import { AUDIT_ACTIONS } from "@/lib/audit/audit-model";
import { connectorAppOf } from "@/lib/mcp/connector-app-model";
import { loadAiConnectionsByUser, requireAiConnectionManager } from "@/lib/mcp/ai-connections-server";
import {
  AI_AUDIT_ATTEMPT,
  AI_CONNECTION_MSG,
  GRANT_ID_PATTERN,
  aiDisconnectNotice,
  type AiConnectionsByUser,
} from "@/lib/mcp/ai-connections-model";

// Kết nối Claude với OS (connector MCP — docs/MCP.md): người dùng bấm Cho phép / Từ chối ở /oauth/authorize, xem + ngắt kết nối ở Hồ sơ.
// OGS-435: CEO xem + ngắt kết nối AI của người khác ở /hr/accounts (cuối file).

/**
 * Nút "Cho phép" / "Từ chối" của trang /oauth/authorize. Kiểm lại MỌI tham số (ứng dụng đã đăng ký, địa chỉ quay về khớp, PKCE) — không
 * tin ô ẩn của form. Cho phép → mã 5 phút dùng 1 lần gắn với người đang đăng nhập, rồi quay về ứng dụng.
 */
export async function decideMcpConnection(formData: FormData): Promise<void> {
  const session = await requireAuth();
  const get = (name: string) => {
    const v = formData.get(name);
    return typeof v === "string" ? v : null;
  };
  const client = await findClient(get("client_id") ?? "");
  const check = checkAuthorizeParams(get, client, isRedirectAllowedNow);
  if (!check.ok) throw new ActionError("Yêu cầu kết nối không còn hợp lệ — quay lại Claude và bấm Kết nối lần nữa");
  const { clientId, redirectUri, codeChallenge, state } = check.value;
  if (get("decision") !== "allow") redirect(redirectWith(redirectUri, { error: "access_denied", state }));
  const code = await createAuthCode({ clientId, userId: session.user.id, redirectUri, codeChallenge });
  redirect(redirectWith(redirectUri, { code, state }));
}

export interface McpConnectionView {
  id: string;
  app: string;
  /** Host ứng dụng quay về (vd claude.ai). */
  host: string | null;
  connectedAt: string;
  lastUsedAt: string | null;
}


/** Ứng dụng đang kết nối với tài khoản của người gọi. */
export async function listMcpConnections(): Promise<McpConnectionView[]> {
  const session = await requireAuth();
  const grants = await listUserGrants(session.user.id);
  return grants.map((g) => {
    // Tên hiện theo địa chỉ quay về (tên tự khai không đáng tin) — như trang Cho phép.
    const { label, host } = clientLabel(g.client.redirectUris[0] ?? "", g.client.name);
    return {
    id: g.id,
    app: label,
    host: host || null,
    connectedAt: g.createdAt.toISOString(),
    lastUsedAt: g.lastUsedAt?.toISOString() ?? null,
    };
  });
}

/** Ngắt 1 kết nối của chính mình — ứng dụng mất quyền ngay. */
export async function disconnectMcpConnection(id: string): Promise<void> {
  const session = await requireAuth();
  if (typeof id !== "string" || !/^[a-z0-9]{10,30}$/.test(id)) throw new ActionError("Kết nối không hợp lệ");
  if (!(await revokeUserGrant(session.user.id, id))) throw new ActionError("Không tìm thấy kết nối — tải lại trang");
  revalidatePath("/profile");
}

// ---------- OGS-435: CEO xem / ngắt kết nối AI của từng người (/hr/accounts → Người dùng) ----------
// Chỉ CEO V6.3 (canManageAiConnections) — kiểm ở máy chủ trong TỪNG action; người khác bị từ chối + ghi access.denied. Trả tên AI, ngày
// kết nối, lần dùng gần nhất + mã kết nối (để bấm Ngắt) — không token, không client_id.

/** Kết nối AI đang nối của mọi người: userId → danh sách (không có trong map = Chưa kết nối). */
export async function listUserAiConnections(): Promise<AiConnectionsByUser> {
  const session = await requireAuth();
  await requireAiConnectionManager(session, AI_AUDIT_ATTEMPT.list, session.user.id);
  return loadAiConnectionsByUser();
}

/**
 * CEO ngắt 1 kết nối AI của 1 người: AI đó mất quyền ngay (xoá token — verifyAccessToken từ chối), ghi Lịch sử thay đổi (cùng transaction
 * với việc ngắt), báo cho người bị ngắt. Kết nối đã ngắt / hết hạn → "Kết nối không còn hoạt động".
 */
export async function disconnectUserAiConnection(userId: string, grantId: string): Promise<void> {
  const session = await requireAuth();
  await requireAiConnectionManager(session, AI_AUDIT_ATTEMPT.revoke, userId);
  if (!isId(userId) || typeof grantId !== "string" || !GRANT_ID_PATTERN.test(grantId)) throw new ActionError(AI_CONNECTION_MSG.invalid);
  const grant = await findActiveUserGrant(userId, grantId);
  if (!grant) throw new ActionError(AI_CONNECTION_MSG.notActive);
  const app = connectorAppOf(grant.client);
  const revoked = await revokeUserGrant(userId, grant.id, (tx) =>
    writeAuditLog(tx, { actorId: session.user.id, action: AUDIT_ACTIONS.mcpGrantRevoke, entityType: "user", entityId: userId, after: { app } }),
  );
  if (!revoked) throw new ActionError(AI_CONNECTION_MSG.notActive);
  await createNotification({ userId, type: "mcp_disconnected", group: "system", ...aiDisconnectNotice(app) }).catch((err: unknown) =>
    console.error("[mcp] không gửi được thông báo ngắt kết nối AI", err instanceof Error ? err.message : err),
  );
  revalidatePath("/hr/accounts");
  revalidatePath("/profile");
}
