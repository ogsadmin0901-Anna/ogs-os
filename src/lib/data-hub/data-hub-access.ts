import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { can } from "@/lib/rbac/can";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { currentAgentUserId, currentPersonUserId } from "@/lib/agent/context";
import { currentMcpUserId } from "@/lib/mcp/context";
import { seedDataHub } from "@/lib/data-hub/data-hub-seed";
import { DATA_HUB_DENIED, DATA_HUB_VIEW_PERMISSION } from "@/lib/rbac/project-gate-model";

// Kiểm quyền Data Hub (OGS-83 mục 8). Server-only, KHÔNG "use server". Mọi trang / loader / action Data Hub gọi 1 hàm ở đây TRƯỚC khi
// đọc hay ghi.
//  - Xem Data Hub: người đăng nhập (không phải bot) có quyền "datahub.view" (OGS-146 — mặc định vai trò CEO; Admin có qua bypass).
//  - datahub.agent.manage: sửa hồ sơ, Dừng / Chạy lại, Chỉ đọc.  datahub.kpi.manage: KPI, phiên bản, chốt số, nơi dùng.
//  - datahub.formula.view: công thức nội bộ — không có thì loader KHÔNG gửi công thức xuống trình duyệt.
//  - Admin hệ thống: có cả 3 qua bypass (can()). Bot (route /api/agent) và MCP: chặn hẳn — bot không tự gỡ cờ của mình.
//  - OGS-206 datahub.ceo.manage ("CEO"): sửa trần chi phí agent + tỷ giá USD→₫, xác nhận nhập / hoàn tác lô Nhập dữ liệu lần đầu. Quyền
//    "chỉ gán" (EXPLICIT_ONLY_PERMISSIONS) — chỉ vai CEO V6.3, Admin KHÔNG tự có.

export interface DataHubViewer {
  userId: string;
  canManageAgents: boolean;
  canManageKpi: boolean;
  canViewFormula: boolean;
  /** OGS-206: CEO (datahub.ceo.manage). */
  canManageCeo: boolean;
}

export async function dataHubViewerOf(userId: string): Promise<DataHubViewer> {
  const [agents, kpi, formula, ceo] = await Promise.all([
    can(userId, "datahub.agent.manage"),
    can(userId, "datahub.kpi.manage"),
    can(userId, "datahub.formula.view"),
    can(userId, "datahub.ceo.manage"),
  ]);
  return { userId, canManageAgents: agents, canManageKpi: kpi, canViewFormula: formula, canManageCeo: ceo };
}

/** Đang chạy trong ngữ cảnh bot AI / MCP (không phải người bấm trên Web / app). */
function isAgentOrMcpCaller(): boolean {
  return !!(currentAgentUserId() ?? currentPersonUserId() ?? currentMcpUserId());
}

/** Người thật đăng nhập (không phải bot / tài khoản hệ thống) có quyền Xem Data Hub — thiếu quyền → ActionError(DATA_HUB_DENIED). */
export async function requireDataHubView(): Promise<{ session: AuthSession; viewer: DataHubViewer }> {
  if (isAgentOrMcpCaller()) throw new ActionError("Data Hub không mở cho agent / MCP");
  const session = await requireAuth();
  const human = await db.user.count({ where: { id: session.user.id, role: { not: "SYSTEM" }, agentTokens: { none: {} } } });
  if (!human) throw new ActionError("Data Hub chỉ dành cho người dùng");
  if (!(await can(session.user.id, DATA_HUB_VIEW_PERMISSION))) throw new ActionError(DATA_HUB_DENIED);
  await ensureDataHubSeeded();
  return { session, viewer: await dataHubViewerOf(session.user.id) };
}

export async function requireAgentControlManage(): Promise<{ session: AuthSession; viewer: DataHubViewer }> {
  const result = await requireDataHubView();
  if (!result.viewer.canManageAgents) throw new ActionError("Chỉ CEO / Admin được sửa Agent Control");
  return result;
}

/** Mã lỗi khi không phải CEO — action trả về / route đổi thành 403 (AC4). */
export const DATA_HUB_CEO_ONLY = "Chỉ CEO được làm thao tác này";

/** OGS-206: chỉ CEO (datahub.ceo.manage) — sửa trần / tỷ giá, xác nhận nhập, hoàn tác lô. */
export async function requireDataHubCeo(): Promise<{ session: AuthSession; viewer: DataHubViewer }> {
  const result = await requireDataHubView();
  if (!result.viewer.canManageCeo) throw new ActionError(DATA_HUB_CEO_ONLY);
  return result;
}

export async function requireKpiManage(): Promise<{ session: AuthSession; viewer: DataHubViewer }> {
  const result = await requireDataHubView();
  if (!result.viewer.canManageKpi) throw new ActionError("Chỉ CEO / Admin được sửa Từ điển KPI");
  return result;
}

let seeding: Promise<void> | null = null;

/** Nạp 3 quyền Data Hub (+ cấp cho CEO lần đầu) 1 lần / lần khởi động server. Lỗi chỉ ghi log, lần sau thử lại. */
export function ensureDataHubSeeded(): Promise<void> {
  seeding ??= seedDataHub(db).catch((err: unknown) => {
    console.error("[data-hub] nạp quyền Data Hub lỗi", err);
    seeding = null;
  });
  return seeding;
}
