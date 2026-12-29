import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { can, getUserGrants } from "@/lib/rbac/can";
import { hasPermission } from "@/lib/rbac/permission-model";
import { ActionError } from "@/lib/action-error";
import { canViewGoals, GOALS_DENIED } from "@/lib/goal-ceo-model";
import { assertId } from "@/lib/ids";
import {
  GOAL_OWNERSHIP_MAX_DEPTH,
  canDeleteGoal,
  canEditGoal,
  canEditKeyResult,
  canWriteGoalNotes,
  hasGoalOwner,
  isOwnGoal,
  type GoalGrants,
  type GoalOwnership,
} from "@/lib/goal-rules";

/**
 * Authorization helpers cho Goal (server-only). Luật THUẦN ở @/lib/goal-rules (dùng chung với UI):
 * - Xem / dùng (OGS-267): CHỈ CEO có `goals.view` — canViewGoalsUser / requireGoalViewer (luật thuần goal-ceo-model.ts). Mọi thao tác
 *   sửa / xoá / ghi chú / KR / file đi qua getGoalAccess nên cũng bị chặn với người không phải CEO, kể cả khi có goals.edit_own.
 * - Sửa goal (+ KR, update của goal, meeting, action plan, file): `goals.edit` (goal của người khác) HOẶC `goals.edit_own`
 *   khi goal là CỦA MÌNH = mình là PIC (ownerId) hoặc người tạo (createdById); goal không có ai → theo goal cha.
 * - Xoá goal: `goals.delete` HOẶC `goals.delete_own` khi goal là của mình.
 * - KR: như goal chứa nó, cộng PIC của KR có `goals.edit_own`. Ghi chú / update: người viết sửa mục của mình (goal-rules.ts).
 * - Gắn / gỡ epic: theo quyền sửa epic của space (actions/goal-epics.ts), không theo quyền goal.
 * ADMIN (enum hoặc role isAdmin) bỏ qua các quyền goals.edit / delete — can() trả true — nhưng vẫn phải là CEO mới xem / dùng Goals.
 */

type SessionLike = { user: { id: string } };

export const GOAL_EDIT_DENIED =
  "Bạn không có quyền sửa goal này — cần quyền “Sửa goal của mình” (khi là PIC hoặc người tạo goal) hoặc “Sửa goal của người khác”";
export const GOAL_DELETE_DENIED =
  "Bạn không có quyền xoá goal này — cần quyền “Xoá goal của mình” (khi là PIC hoặc người tạo goal) hoặc “Xoá goal của người khác”";
export const KR_EDIT_DENIED = "Bạn không có quyền sửa Key Result này — cần sửa được goal chứa KR, hoặc là PIC của KR";
export const GOAL_NOTE_DENIED = "Bạn không có quyền ghi mục này — cần sửa được goal, hoặc là PIC của một Key Result trong goal";

/** Id nhận từ client: chuỗi 1–40 ký tự (chặn object filter Prisma lọt vào `where`). Bản chung ở @/lib/ids. */
export { assertId } from "@/lib/ids";

/** 4 quyền goal hiệu lực (getEffectivePermissions đã cache theo request → không query lặp). */
export async function getGoalGrants(userId: string): Promise<GoalGrants> {
  const [editOthers, editOwn, deleteOthers, deleteOwn] = await Promise.all([
    can(userId, "goals.edit"),
    can(userId, "goals.edit_own"),
    can(userId, "goals.delete"),
    can(userId, "goals.delete_own"),
  ]);
  return { editOthers, editOwn, deleteOthers, deleteOwn };
}

/**
 * OGS-267 — CHỖ KIỂM CHUNG "được xem Goals" của 1 tài khoản: quyền `goals.view` + là CEO (vai V6.3 CEO hoặc vai CEO cũ; bot / tài khoản
 * hệ thống / có token agent không bao giờ). Cache theo request. Dùng cho trang, menu, luật chặn đường dẫn, Lộ trình, Timeline, ô chọn goal
 * của epic, người nhận thông báo bình luận goal. KHÔNG kiểm `goals.view` trực tiếp ở nơi khác (test goal-ceo-model.test.ts rà).
 */
export const canViewGoalsUser = cache(async (userId: string): Promise<boolean> => {
  const grants = await getUserGrants(userId);
  if (!hasPermission(grants, "goals.view")) return false;
  const account = await db.user.findUnique({
    where: { id: userId },
    select: { _count: { select: { agentTokens: true } }, roleAssignments: { select: { role: { select: { key: true } } } } },
  });
  if (!account) return false;
  return canViewGoals({
    hasGoalsView: true,
    isSystem: grants.isSystem,
    hasAgentToken: account._count.agentTokens > 0,
    v63Role: grants.v63Roles,
    roleKeys: account.roleAssignments.map((a) => a.role.key),
  });
});

/** Xem / dùng dữ liệu Goal (danh sách, chi tiết, update, ghi chú, epic, timeline, bình luận, MCP): CEO có `goals.view` (canViewGoalsUser). */
export async function requireGoalViewer() {
  const session = await requireAuth();
  if (!(await canViewGoalsUser(session.user.id))) throw new ActionError(GOALS_DENIED);
  return session;
}

const OWNERSHIP_SELECT = { id: true, parentId: true, ownerId: true, createdById: true } as const;

/** Goal + (CHỈ khi goal không có PIC lẫn người tạo) các goal cha tới goal đầu tiên có — đủ để xét "của mình". */
async function loadOwnershipChain(goalId: unknown): Promise<GoalOwnership[]> {
  const goal = await db.goal.findUnique({ where: { id: assertId(goalId, "Mã goal") }, select: OWNERSHIP_SELECT });
  if (!goal) throw new ActionError("Goal không tồn tại");
  const chain: GoalOwnership[] = [goal];
  let current: GoalOwnership = goal;
  while (!hasGoalOwner(current) && current.parentId && chain.length <= GOAL_OWNERSHIP_MAX_DEPTH) {
    const parentId: string = current.parentId;
    if (chain.some((g) => g.id === parentId)) break; // dữ liệu lỗi có vòng lặp
    const parent = await db.goal.findUnique({ where: { id: parentId }, select: OWNERSHIP_SELECT });
    if (!parent) break;
    chain.push(parent);
    current = parent;
  }
  return chain;
}

export interface GoalAccess {
  goal: GoalOwnership;
  grants: GoalGrants;
  /** Mình là PIC / người tạo (hoặc của goal cha khi goal không có ai). */
  own: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

/** Quyền của người gọi trên 1 goal. Không được xem Goals (OGS-267: không phải CEO) / goal không tồn tại → ActionError. */
export async function getGoalAccess(session: SessionLike, goalId: unknown): Promise<GoalAccess> {
  if (!(await canViewGoalsUser(session.user.id))) throw new ActionError(GOALS_DENIED);
  const [grants, chain] = await Promise.all([getGoalGrants(session.user.id), loadOwnershipChain(goalId)]);
  const byId = new Map(chain.map((g) => [g.id, g]));
  const own = isOwnGoal(session.user.id, chain[0], (id) => byId.get(id));
  return { goal: chain[0], grants, own, canEdit: canEditGoal(grants, own), canDelete: canDeleteGoal(grants, own) };
}

/** Sửa goal + KR + update của goal + meeting + action plan + file đính kèm. */
export async function requireGoalEditor(goalId: unknown) {
  const session = await requireAuth();
  const access = await getGoalAccess(session, goalId);
  if (!access.canEdit) throw new ActionError(GOAL_EDIT_DENIED);
  return { session, ...access };
}

/** Xoá goal. */
export async function requireGoalDeleter(goalId: unknown) {
  const session = await requireAuth();
  const access = await getGoalAccess(session, goalId);
  if (!access.canDelete) throw new ActionError(GOAL_DELETE_DENIED);
  return { session, ...access };
}

/** Người gọi có là PIC của ≥1 KR trong goal không. */
async function ownsKeyResultIn(goalId: string, userId: string): Promise<boolean> {
  return (await db.goalKeyResult.count({ where: { goalId, ownerId: userId } })) > 0;
}

/** Thêm Learnings / Risks / Decisions: sửa được goal, hoặc `goals.edit_own` + PIC của 1 KR trong goal. */
export async function requireGoalNoteWriter(goalId: unknown) {
  const session = await requireAuth();
  const access = await getGoalAccess(session, goalId);
  const ownsKr = !access.canEdit && access.grants.editOwn && (await ownsKeyResultIn(access.goal.id, session.user.id));
  if (!canWriteGoalNotes(access.grants, access.canEdit, ownsKr)) throw new ActionError(GOAL_NOTE_DENIED);
  return { session, ...access };
}

/** Sửa / cập nhật KR (+ meeting review của KR). Dùng chung cho UI + server. */
export async function canEditKeyResultOf(session: SessionLike, kr: { goalId: string; ownerId: string | null }): Promise<boolean> {
  const access = await getGoalAccess(session, kr.goalId);
  return canEditKeyResult(access.grants, session.user.id, kr, access.canEdit);
}

/** Sửa được goal chứa KR, hoặc PIC của KR (`goals.edit_own`): sửa / cập nhật KR. */
export async function requireKeyResultEditor(keyResultId: unknown) {
  const session = await requireAuth();
  const kr = await db.goalKeyResult.findUnique({
    where: { id: assertId(keyResultId, "Mã Key Result") },
    select: { goalId: true, ownerId: true },
  });
  if (!kr) throw new ActionError("Key Result không tồn tại");
  if (await canEditKeyResultOf(session, kr)) return { session, kr };
  throw new ActionError(KR_EDIT_DENIED);
}
