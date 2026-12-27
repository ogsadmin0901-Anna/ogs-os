import "server-only";
import { cache } from "react";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isSystemAdmin, type AuthzSession } from "@/lib/authz";
import { AGENT_WHERE } from "@/lib/agent/agent-where";
import { FEEDBACK_SPACE_KEY } from "@/lib/feedback-space";
import { staffVisibleWorkWhere, workKindWhere, type WorkKind, type WorkKindContext } from "@/lib/work-kind/work-kind-model";

// OGS-118 — bản server của src/lib/work-kind/work-kind-model.ts: tra tài khoản agent / Admin 1 lần mỗi request (React cache) và dựng
// điều kiện truy vấn "việc nhân viên được thấy" + "việc của Người / Agent AI" cho danh sách và số liệu.

/**
 * Khoá space chứa dự án khách — nút "Chọn dự án khách" của cảnh báo khi tạo việc. OGS-131: dự án khách nằm ở space "Clients" (mã CRM),
 * không tạo space KH nữa → mặc định "CRM"; người vận hành vẫn đặt được bằng env CUSTOMER_PROJECT_SPACE_KEY.
 */
export const CUSTOMER_PROJECT_SPACE_KEY = (process.env.CUSTOMER_PROJECT_SPACE_KEY || "CRM").toUpperCase().slice(0, 10);

/**
 * Id tài khoản AGENT (bot AI): như Users → Agent AI (AGENT_WHERE — vai SYSTEM, hoặc ADMIN bật "Toàn quyền") VÀ đã có token agent
 * (kể cả token đã thu hồi — việc cũ của bot vẫn là việc agent). Tài khoản hệ thống "admin" / tài khoản duyệt app (SYSTEM_USERNAMES,
 * AGENT_WHERE đã loại) không bao giờ là agent.
 */
export const getAgentAssigneeIds = cache(async (): Promise<ReadonlySet<string>> => {
  const rows = await db.user.findMany({
    where: { AND: [AGENT_WHERE, { agentTokens: { some: {} } }] },
    select: { id: true },
  });
  return new Set(rows.map((r) => r.id));
});

/** Id Admin hệ thống là NGƯỜI (không phải agent) — tạo việc giao cho họ trong space phát triển không cảnh báo. */
export const getHumanAdminIds = cache(async (): Promise<ReadonlySet<string>> => {
  const [admins, agents] = await Promise.all([
    db.user.findMany({ where: { role: "ADMIN" }, select: { id: true } }),
    getAgentAssigneeIds(),
  ]);
  return new Set(admins.map((a) => a.id).filter((id) => !agents.has(id)));
});

/** Space đang xem có phải space phát triển (FEEDBACK_SPACE_KEY — space OGS AI OS) không. */
export function isDevSpaceKey(spaceKey: string | null | undefined): boolean {
  return !!spaceKey && spaceKey.trim().toUpperCase() === FEEDBACK_SPACE_KEY;
}

/** Điều kiện "việc nhân viên được thấy" cho người xem (Admin: không lọc). Gộp bằng AND với điều kiện xem việc. */
export async function staffVisibleWorkWhereFor(session: AuthzSession): Promise<Prisma.WorkItemWhereInput> {
  if (isSystemAdmin(session)) return {};
  return staffVisibleWorkWhere({ userId: session.user.id, isAdmin: false }, [...(await getAgentAssigneeIds())]);
}

/** Điều kiện việc của 1 loại (Người / Agent AI). */
export async function workKindWhereFor(kind: WorkKind): Promise<Prisma.WorkItemWhereInput> {
  return workKindWhere(kind, [...(await getAgentAssigneeIds())]);
}

export async function getWorkKindContext(session: AuthzSession, spaceKey?: string | null): Promise<WorkKindContext> {
  return {
    userId: session.user.id,
    isAdmin: isSystemAdmin(session),
    isDevSpace: isDevSpaceKey(spaceKey),
    agentIds: [...(await getAgentAssigneeIds())],
    // OGS-315: Việc của tôi coi việc ở space phát triển là "Việc Dev/Agent".
    devSpaceKey: FEEDBACK_SPACE_KEY,
  };
}

export type { WorkKindContext };

/** Dữ liệu cảnh báo "Space này chỉ dành cho việc xây OS" khi tạo việc (null = không phải space phát triển → không cảnh báo). */
export interface DevSpaceCreateGuard {
  agentIds: string[];
  adminIds: string[];
  /** Trang dự án của space "Dự án khách hàng" — null = chưa có space này (ẩn nút, chỉ hiện chữ). */
  customerProjectsHref: string | null;
}

export async function getDevSpaceCreateGuard(spaceKey: string | null | undefined): Promise<DevSpaceCreateGuard | null> {
  if (!isDevSpaceKey(spaceKey)) return null;
  const [agentIds, adminIds, customerSpace] = await Promise.all([
    getAgentAssigneeIds(),
    getHumanAdminIds(),
    db.space.findUnique({ where: { key: CUSTOMER_PROJECT_SPACE_KEY }, select: { id: true } }),
  ]);
  return {
    agentIds: [...agentIds],
    adminIds: [...adminIds],
    customerProjectsHref: customerSpace ? `/spaces/${customerSpace.id}/projects` : null,
  };
}
