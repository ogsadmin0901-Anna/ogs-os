import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertId } from "@/lib/authz";
import { USER_NOT_SPACE_MEMBER } from "@/lib/work-item-access";
import { getSpaceMemberRole, type AuthzSession } from "@/lib/permissions";
import { isAiCaller } from "@/lib/hr-fin/hr-fin-access";
import { humanUserWhere, isSystemUsername } from "@/lib/system-users";
import { assignsAnyone, decideOpenAssignee } from "@/lib/tasks/open-assignee-model";

// OGS-375 — phần máy chủ của luật "CEO / Quản lý giao việc cho người cả công ty" (luật thuần: open-assignee-model.ts).

/** Người gọi là CEO / mgr V6.3 bấm trên Web / app (không agent / MCP). 1 truy vấn. */
export async function canAssignAnyone(session: AuthzSession): Promise<boolean> {
  if (isAiCaller()) return false;
  const rows = await db.userRoleAssignment.findMany({ where: { userId: session.user.id }, select: { role: { select: { key: true } } } });
  return assignsAnyone({ roleKeys: rows.map((r) => r.role.key) });
}

/** Ô người nhận của CEO / mgr: mọi người dùng chưa khoá, không phải tài khoản hệ thống / bot, xếp theo tên. */
export async function listCompanyPeople(): Promise<{ id: string; name: string; avatarUrl: string | null }[]> {
  return db.user.findMany({
    where: { locked: false, ...humanUserWhere() },
    select: { id: true, name: true, avatarUrl: true },
    orderBy: { name: "asc" },
  });
}

export interface OpenAssignee {
  id: string;
  /** Chưa ở space → thêm làm Thành viên space khi lưu (tên để ghi lịch sử việc). null = đã là thành viên. */
  join: { id: string; name: string } | null;
}

/**
 * Kiểm người được giao khi người tạo là CEO / mgr: thành viên (hoặc Admin hệ thống — như luật cũ) → giữ; người thật chưa khoá chưa ở space →
 * space thường: trả `join`; space HR & FIN: lỗi "X chưa ở space này — thêm vào space trước". Không có / đã khoá / bot → lỗi cũ.
 */
export async function resolveOpenAssignee(spaceId: string, assigneeId: unknown): Promise<OpenAssignee | null | undefined> {
  if (assigneeId === undefined) return undefined;
  if (assigneeId === null || assigneeId === "") return null;
  const id = assertId(assigneeId, "Người được giao");
  const [memberRole, user, space] = await Promise.all([
    getSpaceMemberRole(spaceId, id),
    db.user.findUnique({ where: { id }, select: { name: true, role: true, locked: true, username: true } }),
    db.space.findUnique({ where: { id: spaceId }, select: { type: true } }),
  ]);
  const human = !!user && !user.locked && user.role !== "SYSTEM" && !isSystemUsername(user.username);
  const decision = decideOpenAssignee({
    accepted: !!memberRole || user?.role === "ADMIN",
    user: user && human ? { name: user.name } : null,
    spaceType: space?.type ?? null,
  });
  if (decision.kind === "error") throw new ActionError(decision.message ?? USER_NOT_SPACE_MEMBER);
  return { id, join: decision.kind === "join" && user ? { id, name: user.name } : null };
}
