import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { can } from "@/lib/rbac/can";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { currentAgentUserId, currentPersonUserId } from "@/lib/agent/context";
import { currentMcpUserId } from "@/lib/mcp/context";
import { ct } from "@/lib/commerce/commerce-i18n";
import { seedCommerce } from "@/lib/commerce/commerce-seed";

// Kiểm quyền Commerce Operations (OGS-80 / OGS-81 mục 8). Server-only, KHÔNG "use server". Mọi trang / loader / action
// Commerce gọi 1 hàm ở đây TRƯỚC khi đọc hay ghi.
//  - commerce.view: xem /commerce, hồ sơ vận hành (OGS-80), chiến dịch Ads (OGS-81).
//  - commerce.manage: tạo / sửa / lưu trữ hồ sơ… — có luôn quyền Xem.
//  - Admin hệ thống: có cả 2 qua bypass (can()).
//  - Agent (route /api/agent) và MCP: chặn hẳn (như Finance / Hub) — os-actions-model.ts cũng chặn module commerce-*.

export interface CommerceViewer {
  userId: string;
  canView: boolean;
  canManage: boolean;
}

export async function commerceViewerOf(userId: string): Promise<CommerceViewer> {
  const [view, manage] = await Promise.all([can(userId, "commerce.view"), can(userId, "commerce.manage")]);
  return { userId, canView: view || manage, canManage: manage };
}

/** Đang chạy trong ngữ cảnh bot AI / MCP (không phải người bấm trên Web / app). */
function isAgentOrMcpCaller(): boolean {
  return !!(currentAgentUserId() ?? currentPersonUserId() ?? currentMcpUserId());
}

/** Cần commerce.view (hoặc commerce.manage) — không có thì ActionError (server chặn, kể cả gọi thẳng action). */
export async function requireCommerceView(): Promise<{ session: AuthSession; viewer: CommerceViewer }> {
  if (isAgentOrMcpCaller()) throw new ActionError(ct("msg.agentBlocked"));
  const session = await requireAuth();
  const viewer = await commerceViewerOf(session.user.id);
  if (!viewer.canView) throw new ActionError(ct("msg.forbidden"));
  await ensureCommerceSeeded();
  return { session, viewer };
}

/** Cần commerce.manage. */
export async function requireCommerceManage(): Promise<{ session: AuthSession; viewer: CommerceViewer }> {
  const result = await requireCommerceView();
  if (!result.viewer.canManage) throw new ActionError(ct("msg.forbidden"));
  return result;
}

let seeding: Promise<void> | null = null;

/** Nạp 2 quyền Commerce (+ cấp cho CEO / Operation lần đầu) 1 lần / lần khởi động server (bản phát hành không chạy prisma/seed.ts). Lỗi chỉ ghi log, lần sau thử lại. */
export function ensureCommerceSeeded(): Promise<void> {
  seeding ??= seedCommerce(db).catch((err: unknown) => {
    console.error("[commerce] nạp quyền Commerce lỗi", err);
    seeding = null;
  });
  return seeding;
}
