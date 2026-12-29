import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { getSpaceAccess, isCeoCaller, isSystemAdmin, type AuthzSession, type SpaceAccessInfo } from "@/lib/authz";
import { buildSpaceMembership, decideSpaceAccess, fallbackRoleKey } from "@/lib/space-decision";
import { canEditProjectAs } from "@/lib/projects/project-participation";
import { isHumanUser } from "@/lib/projects/project-item-access";
import { canViewProject, PROJECT_PRIVATE_MESSAGE, projectVisibleWhere } from "@/lib/projects/project-visibility";
import { allowedSpaceTypeWhere } from "@/lib/rbac/project-gate-model";

const NOT_FOUND = "Dự án không tồn tại hoặc đã bị xoá";
const NO_EDIT = "Bạn không có quyền sửa dự án này";

// ---------- Luật xem dự án (EXC-1788) — MỌI chỗ đọc dự án để hiện cho người dùng / bot đi qua đây ----------

/** Cột cần để quyết định người `userId` xem được dự án (chỉ nạp dòng người tham gia của chính người đó). */
export const projectViewSelect = (userId: string) =>
  ({
    visibility: true,
    ownerId: true,
    createdById: true,
    plannerId: true,
    members: { where: { userId }, select: { userId: true }, take: 1 },
  }) satisfies Prisma.SpaceProjectSelect;

export interface ProjectViewRow {
  visibility: string;
  ownerId: string | null;
  createdById: string | null;
  plannerId: string | null;
  members: { userId: string }[];
}

/** Người gọi (đã xem được space — `access`) xem được dự án `row` (nạp bằng projectViewSelect(session.user.id)). */
export function canViewProjectRow(session: AuthzSession, access: Pick<SpaceAccessInfo, "isAdmin" | "canManage">, row: ProjectViewRow): boolean {
  return canViewProject(
    { ...row, memberIds: row.members.map((m) => m.userId) },
    // OGS-374: CEO V6.3 xem / sửa / xoá mọi dự án (kể cả Riêng tư) ở mọi space.
    { userId: session.user.id, isSystemAdmin: access.isAdmin || isSystemAdmin(session) || isCeoCaller(session), canManageSpace: access.canManage },
  );
}

/** Như canViewProjectRow nhưng ném PROJECT_PRIVATE_MESSAGE khi không xem được (thành viên space mở dự án Riêng tư). */
export function assertViewProjectRow(session: AuthzSession, access: Pick<SpaceAccessInfo, "isAdmin" | "canManage">, row: ProjectViewRow): void {
  if (!canViewProjectRow(session, access, row)) throw new ActionError(PROJECT_PRIVATE_MESSAGE);
}

/** Id các space người gọi là Owner / có "Quản trị space" (xem được mọi dự án Riêng tư trong đó). 1–2 query. */
export async function manageableSpaceIds(userId: string): Promise<string[]> {
  const rows = await db.spaceMember.findMany({
    where: { userId },
    select: {
      spaceId: true,
      role: true,
      spaceRole: { select: { id: true, key: true, name: true, permissions: true } },
      space: { select: { type: true } },
    },
  });
  const missing = rows.filter((r) => !r.spaceRole);
  const fallbacks =
    missing.length > 0
      ? await db.spaceRole.findMany({
          where: { OR: missing.map((r) => ({ spaceId: r.spaceId, key: fallbackRoleKey(r.role) })) },
          select: { id: true, key: true, name: true, permissions: true, spaceId: true },
        })
      : [];
  return rows
    .filter((r) => {
      const role = r.spaceRole ?? fallbacks.find((f) => f.spaceId === r.spaceId && f.key === fallbackRoleKey(r.role)) ?? null;
      const membership = buildSpaceMembership(r.role, r.space.type, role);
      return decideSpaceAccess({ userId, spaceId: r.spaceId, isAdmin: false, membership }, "space.manage");
    })
    .map((r) => r.spaceId);
}

/**
 * Điều kiện Prisma: dự án người gọi XEM được (thành viên space + luật Riêng tư / Công khai). ADMIN → {} (mọi dự án). Gộp bằng
 * `{ AND: [await readableProjectWhere(session), boLoc] }`. Quan hệ tới dự án (vd `discoveryProject`, `projectGroup.project`) cũng
 * lọc bằng điều kiện này.
 */
export async function readableProjectWhere(session: AuthzSession): Promise<Prisma.SpaceProjectWhereInput> {
  if (isSystemAdmin(session) || isCeoCaller(session)) return {};
  const me = session.user.id;
  const managed = await manageableSpaceIds(me);
  // OGS-146: space loại Dự án khi thiếu quyền "Xem Dự án & Công việc" = như không phải thành viên.
  const allowed = allowedSpaceTypeWhere(session.user.blockedSpaceTypes);
  return { AND: [{ space: { members: { some: { userId: me } }, ...allowed } }, projectVisibleWhere(me, managed)] };
}

/** Id các dự án trong `ids` người gọi xem được (lọc nhãn "Dự án" trên việc, kết quả nhiều dự án). */
export async function readableProjectIds(session: AuthzSession, ids: readonly (string | null | undefined)[]): Promise<Set<string>> {
  const list = [...new Set(ids.filter((id): id is string => !!id))];
  if (list.length === 0) return new Set();
  const rows = await db.spaceProject.findMany({ where: { AND: [await readableProjectWhere(session), { id: { in: list } }] }, select: { id: true } });
  return new Set(rows.map((r) => r.id));
}

/** Người gọi xem được 1 dự án (true / false, không ném). Không có dự án → false. */
export async function canViewProjectId(session: AuthzSession, projectId: string | null | undefined): Promise<boolean> {
  if (!projectId) return false;
  return (await readableProjectIds(session, [projectId])).has(projectId);
}

// ---------- Quyền sửa dự án (owner 2026-11-27: người trong dự án "full hết") ----------

/**
 * Người gọi SỬA được dự án `row` (nạp bằng projectViewSelect(session.user.id)): "Sửa việc của người khác", hoặc "Sửa việc của mình" VÀ
 * là PIC / người tạo / người tham gia (người tham gia phải là người thật — bot không được thêm quyền). Luật: canEditProjectAs.
 */
export async function canEditProjectRow(
  session: AuthzSession,
  access: Pick<SpaceAccessInfo, "canEdit" | "canEditOwn" | "canDelete" | "canDeleteOwn">,
  row: Pick<ProjectViewRow, "ownerId" | "createdById" | "members">,
): Promise<boolean> {
  const me = session.user.id;
  const people = { ownerId: row.ownerId, createdById: row.createdById, memberIds: row.members.map((m) => m.userId) };
  if (canEditProjectAs(access, me, people, false)) return true;
  // Chỉ còn đường "người tham gia" — mới cần kiểm người thật (1 query).
  return people.memberIds.includes(me) && canEditProjectAs(access, me, people, await isHumanUser(me));
}

// ---------- Nạp 1 dự án + quyền ----------

/** Space không xem được → cùng câu NOT_FOUND (không lộ dự án có thật). */
async function spaceAccessOf(session: AuthzSession, spaceId: string): Promise<SpaceAccessInfo> {
  return getSpaceAccess(session, spaceId).catch((err: unknown) => {
    if (err instanceof ActionError) throw new ActionError(NOT_FOUND);
    throw err;
  });
}

/**
 * Dự án mà người gọi SỬA được (canEditProjectRow — cùng luật với actions/projects: "issue.edit", hoặc "issue.edit_own" + là
 * người tạo / PIC / người tham gia) — và XEM được (dự án Riêng tư). Không có / không xem được space → cùng 1 câu NOT_FOUND. Trả dự án + planStatus
 * cho route File plan.
 */
export async function assertCanEditProject(session: AuthzSession, projectId: string) {
  const project = await db.spaceProject.findUnique({
    where: { id: projectId },
    select: {
      id: true,
      spaceId: true,
      planStatus: true,
      planFile: { select: { fileUrl: true } },
      ...projectViewSelect(session.user.id),
    },
  });
  if (!project) throw new ActionError(NOT_FOUND);
  const access = await spaceAccessOf(session, project.spaceId);
  assertViewProjectRow(session, access, project);
  if (!(await canEditProjectRow(session, access, project))) throw new ActionError(NO_EDIT);
  return project;
}

export interface ProjectAccess {
  project: { id: string; spaceId: string; ownerId: string | null; createdById: string | null };
  access: SpaceAccessInfo;
  /** Sửa được dự án — PIC, người tạo (quyền "sửa việc của mình"), hoặc "sửa việc của người khác" (admin space). */
  canEdit: boolean;
}

/**
 * Dự án người gọi XEM được (xem được space + luật Riêng tư) + cờ sửa. Không có / không xem được space → NOT_FOUND; thành viên space
 * không xem được dự án Riêng tư → PROJECT_PRIVATE_MESSAGE.
 */
export async function loadProjectAccess(session: AuthzSession, projectId: string): Promise<ProjectAccess> {
  const row = await db.spaceProject.findUnique({
    where: { id: projectId },
    select: { id: true, spaceId: true, ...projectViewSelect(session.user.id) },
  });
  if (!row) throw new ActionError(NOT_FOUND);
  const access = await spaceAccessOf(session, row.spaceId);
  assertViewProjectRow(session, access, row);
  const project = { id: row.id, spaceId: row.spaceId, ownerId: row.ownerId, createdById: row.createdById };
  return { project, access, canEdit: await canEditProjectRow(session, access, row) };
}

/**
 * Bỏ `project` (thành null) ở các mục mà người gọi không xem được dự án — nhãn "Dự án" trên việc (spec EXC-1788 mục 9: việc vẫn hiện,
 * tên dự án thì không). Dùng cho kết quả /api/agent/v1/tasks, danh sách việc… 1 truy vấn cho cả danh sách.
 */
export async function hideUnreadableProjects<T extends { project: { id: string } | null }>(session: AuthzSession, items: readonly T[]): Promise<T[]> {
  const readable = await readableProjectIds(session, items.map((i) => i.project?.id));
  return items.map((i) => (i.project && !readable.has(i.project.id) ? { ...i, project: null } : i));
}
