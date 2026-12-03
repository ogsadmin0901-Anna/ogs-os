"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { createAuthCode, findClient, isRedirectAllowedNow, listUserGrants, revokeUserGrant } from "@/lib/mcp/oauth";
import { checkAuthorizeParams, clientLabel, redirectWith } from "@/lib/mcp/oauth-model";

// Kết nối Claude với OS (connector MCP — docs/MCP.md): người dùng bấm Cho phép / Từ chối ở /oauth/authorize, xem + ngắt kết nối ở Hồ sơ.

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
