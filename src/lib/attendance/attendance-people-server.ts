import "server-only";
import { db } from "@/lib/db";
import { getUserGrants } from "@/lib/rbac/can";
import { hasPermission } from "@/lib/rbac/permission-model";
import { parseV63Roles, v63UserRoleWhere } from "@/lib/rbac/v63-model";
import { humanUserWhere } from "@/lib/system-users";
import { roleApproveLevelOf } from "@/lib/attendance/ot-model";
import { managerGapOf, validManagerUserId, type ManagerFacts, type ManagerGap } from "@/lib/attendance/attendance-team-model";

// OGS-423 — người duyệt theo hồ sơ nhân viên (D6): 1 nguồn duy nhất cho gửi phiếu, danh sách chờ và duyệt (OT + chỉnh công).
//  - Cấp Manager = quản lý trực tiếp HỢP LỆ của người gửi (Employee.managerId — validManagerUserId). Không cần vai Quản lý.
//  - Cấp HR / CEO = người giữ vai theo roleApproveLevelOf (như hiện nay — D2).
// Server-only. Không nhận người dùng từ client: nơi gọi truyền userId lấy từ phiên / token.

type Client = Pick<typeof db, "employee" | "user">;

const MANAGER_SELECT = {
  status: true,
  user: { select: { id: true, accountStatus: true, locked: true, role: true, username: true } },
} as const;

type ManagerRow = { status: string; user: { id: string; accountStatus: string; locked: boolean; role: string; username: string } | null } | null;

const factsOf = (m: ManagerRow): ManagerFacts | null => (m ? { employeeStatus: m.status, user: m.user } : null);

export interface DirectManager {
  /** Hồ sơ nhân viên của người gửi (null = chưa có hồ sơ). */
  employeeId: string | null;
  /** Tài khoản quản lý trực tiếp hợp lệ (null = chưa có / không hợp lệ). */
  managerUserId: string | null;
  /** Lý do không hợp lệ (null = hợp lệ). */
  gap: ManagerGap | null;
}

/** Quản lý trực tiếp của 1 người (theo tài khoản). */
export async function directManagerOf(userId: string, client: Client = db): Promise<DirectManager> {
  const emp = await client.employee.findUnique({ where: { userId }, select: { id: true, manager: { select: MANAGER_SELECT } } });
  if (!emp) return { employeeId: null, managerUserId: null, gap: "none" };
  const facts = factsOf(emp.manager);
  return { employeeId: emp.id, managerUserId: validManagerUserId(facts), gap: managerGapOf(facts) };
}

/** Quản lý trực tiếp hợp lệ của nhiều người gửi: userId → tài khoản quản lý (null = không có). */
export async function managerUserIdsOf(userIds: readonly string[], client: Client = db): Promise<Map<string, string | null>> {
  const ids = [...new Set(userIds)];
  const out = new Map<string, string | null>(ids.map((id) => [id, null]));
  if (ids.length === 0) return out;
  const emps = await client.employee.findMany({ where: { userId: { in: ids } }, select: { userId: true, manager: { select: MANAGER_SELECT } } });
  for (const e of emps) if (e.userId) out.set(e.userId, validManagerUserId(factsOf(e.manager)));
  return out;
}

export interface MyReports {
  /** Hồ sơ của những người mình là quản lý trực tiếp hợp lệ. */
  employeeIds: string[];
  /** Tài khoản của họ (người chưa có tài khoản không có ở đây). */
  userIds: string[];
}

/**
 * Những người mà `userId` là quản lý trực tiếp HỢP LỆ (Employee.managerId = hồ sơ của mình, và mình hợp lệ theo validManagerUserId) — kể
 * cả người đã nghỉ việc (phiếu cũ của họ vẫn cần người duyệt / xem).
 */
export async function myReportsOf(userId: string, client: Client = db): Promise<MyReports> {
  const me = await client.employee.findUnique({ where: { userId }, select: { id: true, ...MANAGER_SELECT } });
  if (!me || validManagerUserId(factsOf(me)) !== userId) return { employeeIds: [], userIds: [] };
  const reports = await client.employee.findMany({ where: { managerId: me.id }, select: { id: true, userId: true } });
  return { employeeIds: reports.map((r) => r.id), userIds: reports.flatMap((r) => (r.userId ? [r.userId] : [])) };
}

/** Có ít nhất 1 người mình là quản lý trực tiếp hợp lệ (thấy mục Duyệt OT / Báo cáo team). */
export async function isDirectManager(userId: string): Promise<boolean> {
  return (await myReportsOf(userId)).employeeIds.length > 0;
}

/**
 * Tài khoản đang hoạt động giữ cấp duyệt theo vai `level` (hr: Nhân sự / Tài chính & Nhân sự; ceo: CEO) — để gửi thông báo khi phiếu tới
 * cấp đó. Cùng luật roleApproveLevelOf với lúc duyệt (vai + khoá ot.approve).
 */
export async function roleLevelUserIds(level: "hr" | "ceo"): Promise<string[]> {
  const candidates = await db.user.findMany({
    where: { AND: [v63UserRoleWhere(level === "hr" ? "ppl" : "ceo"), humanUserWhere(), { locked: false, accountStatus: "ACTIVE" }] },
    select: { id: true },
    take: 200,
  });
  const out: string[] = [];
  for (const u of candidates) {
    const grants = await getUserGrants(u.id);
    const facts = { role: parseV63Roles(grants.v63Roles ?? []), has: (p: Parameters<typeof hasPermission>[1]) => hasPermission(grants, p) };
    if (roleApproveLevelOf(facts) === level) out.push(u.id);
  }
  return out;
}

/** Tên hiển thị của nhiều tài khoản (lịch sử duyệt). */
export async function userNamesOf(ids: readonly string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)].filter(Boolean);
  if (unique.length === 0) return new Map();
  const rows = await db.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
  return new Map(rows.map((r) => [r.id, r.name]));
}
