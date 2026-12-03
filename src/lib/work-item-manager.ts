import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertOptionalSpaceMemberUser } from "@/lib/authz";
import { isAgentCaller } from "@/lib/projects/plan-review";
import { assignedByOfRef } from "@/lib/agent/assignment-history";
import { assertApprovalOwnershipChange, mayChangeApprovalOwnership } from "@/lib/agent/code-review";
import type { AuthzSession } from "@/lib/authz";
import {
  MANAGER_LABEL,
  managerOnAssigneeChange,
  managerOnCreate,
  isSystemAccount,
  managerProblem,
  usesManager,
  type ManagerPerson,
} from "@/lib/work-item-manager-model";

// Ô "Người phụ trách" — phần đọc DB cho luật thuần ở work-item-manager-model.ts (kiểm người chọn, ai là bot, người dự phòng khi bot
// tạo việc). docs/superpowers/specs/2026-11-17-work-item-manager-design.md

const BOT_MARK = { select: { id: true }, take: 1 } as const;
const PERSON_SELECT = { id: true, locked: true, role: true, username: true, agentTokens: BOT_MARK } as const;
type PersonRow = { id: string; locked: boolean; role: string; username: string; agentTokens: unknown[] };

/** Bản ghi người → ManagerPerson: isBot = có token agent hoặc là tài khoản hệ thống (không bao giờ làm người phụ trách). */
const toPerson = (u: PersonRow): ManagerPerson => ({ id: u.id, isBot: u.agentTokens.length > 0 || isSystemAccount(u) });
/** Người dự phòng khi bot tạo việc: tài khoản khoá → bỏ. */
const asPerson = (u: PersonRow | null | undefined): ManagerPerson | null => (u && !u.locked ? toPerson(u) : null);

/** id → { id, isBot } (null khi không có id / không có người). */
export async function managerPersonOf(id: string | null | undefined): Promise<ManagerPerson | null> {
  if (!id) return null;
  const user = await db.user.findUnique({ where: { id }, select: PERSON_SELECT });
  return user ? toPerson(user) : null;
}

/** Người gọi (session) dưới dạng ManagerPerson — bot = chạy trong route agent / có token agent / tài khoản hệ thống. */
export async function callerPerson(session: AuthzSession): Promise<ManagerPerson> {
  const [agent, self] = await Promise.all([isAgentCaller(session), managerPersonOf(session.user.id)]);
  return { id: session.user.id, isBot: agent || (self?.isBot ?? false) };
}

/**
 * managerId gửi lên (form / bot): undefined → undefined (không đổi), null / "" → null (bỏ trống), còn lại phải là thành viên space
 * (như ô Người được giao), người THẬT (không token agent, không phải tài khoản hệ thống) và chưa khoá — không thì ActionError tiếng Việt.
 */
export async function assertOptionalManagerUser(spaceId: string | null, userId: unknown): Promise<string | null | undefined> {
  const id = await assertOptionalSpaceMemberUser(spaceId, userId, MANAGER_LABEL);
  if (!id) return id;
  const user = await db.user.findUnique({ where: { id }, select: PERSON_SELECT });
  if (!user) throw new ActionError(`${MANAGER_LABEL} không tồn tại`);
  const problem = managerProblem({ isBot: user.agentTokens.length > 0, isSystem: isSystemAccount(user), locked: user.locked });
  if (problem) throw new ActionError(problem);
  return id;
}

const PROJECT_OWNER = { select: { project: { select: { owner: { select: PERSON_SELECT } } } } } as const;

/**
 * Bot tạo việc con của `parentId` (US dưới Epic, subtask dưới US): người thử lần lượt = PIC dự án chứa việc cha (Epic cha gắn dự án,
 * hoặc Epic ông) → người phụ trách việc cha → người thật đã giao việc cha. `projectOwnerId` (vd dự án của mục Discovery) thử trước.
 */
export async function botCreateFallbacks(parentId: string | null, projectOwnerId?: string | null): Promise<(ManagerPerson | null)[]> {
  const direct = projectOwnerId
    ? asPerson(await db.user.findUnique({ where: { id: projectOwnerId }, select: PERSON_SELECT }))
    : null;
  if (!parentId) return [direct];
  const parent = await db.workItem.findUnique({
    where: { id: parentId },
    select: {
      id: true,
      assigneeId: true,
      projectGroup: PROJECT_OWNER,
      parent: { select: { projectGroup: PROJECT_OWNER } },
      manager: { select: PERSON_SELECT },
    },
  });
  if (!parent) return [direct];
  const projectOwner = asPerson((parent.projectGroup ?? parent.parent?.projectGroup)?.project.owner);
  const assignedBy = await assignedByOfRef({ kind: "workItem", id: parent.id }, parent.assigneeId);
  const assigner = assignedBy
    ? asPerson(await db.user.findUnique({ where: { username: assignedBy.username }, select: PERSON_SELECT }))
    : null;
  return [direct, projectOwner, asPerson(parent.manager), assigner];
}

export interface ManagerCreateInput {
  spaceId: string | null;
  /** Tên loại việc (Epic / Deal → không điền). Subtask: null. */
  typeName: string | null;
  assigneeId: string | null;
  /** Việc cha (US: Epic; subtask: việc chứa nó) — để tìm người dự phòng khi bot tạo. */
  parentId: string | null;
  /** managerId gửi kèm (chưa kiểm). */
  explicit: unknown;
  /** PIC dự án biết trước (vd dự án của mục Discovery) — bot tạo thì thử trước. */
  projectOwnerId?: string | null;
}

/** Người phụ trách lúc tạo việc / subtask (managerOnCreate): giá trị gửi kèm (đã kiểm) thắng; không gửi → tự điền. */
export async function managerForCreate(session: AuthzSession, input: ManagerCreateInput): Promise<string | null> {
  const explicit = await assertOptionalManagerUser(input.spaceId, input.explicit);
  if (!usesManager(input.typeName)) return explicit ?? null;
  if (explicit !== undefined) return explicit;
  const [creator, assignee] = await Promise.all([callerPerson(session), managerPersonOf(input.assigneeId)]);
  const botFallbacks = creator.isBot ? await botCreateFallbacks(input.parentId, input.projectOwnerId) : [];
  return managerOnCreate({ explicit, creator, assignee, botFallbacks });
}

export interface ManagerUpdateInput {
  spaceId: string | null;
  typeName: string | null;
  current: { managerId: string | null; assigneeId: string | null };
  /** managerId trong bản sửa (chưa kiểm; undefined = không gửi). */
  patchManager: unknown;
  /** PIC mới đã kiểm (undefined = không đổi). */
  nextAssigneeId: string | null | undefined;
  /**
   * Người phụ trách được duyệt code → đổi ô = đổi người duyệt: việc (subtask: việc cha) trong dây chuyền AI thì chỉ người duyệt code
   * hiện tại đổi được. `item` = work item (subtask: việc cha), `subtaskId` khi sửa subtask.
   */
  approval: { item: { id: string; reporterId: string | null; parentId: string | null }; subtaskId?: string };
}

/**
 * managerId ghi kèm bản sửa: gửi → giá trị đã kiểm (việc trong dây chuyền AI mà người gọi không phải người duyệt code hiện tại →
 * ActionError); không gửi mà NGƯỜI đổi PIC khi ô đang trống → tự điền (managerOnAssigneeChange) — trong dây chuyền mà người đổi không
 * được đổi người duyệt thì bỏ qua (không tự trao quyền duyệt code); còn lại undefined (giữ nguyên).
 */
export async function managerForUpdate(session: AuthzSession, input: ManagerUpdateInput): Promise<string | null | undefined> {
  const { item, subtaskId } = input.approval;
  const explicit = await assertOptionalManagerUser(input.spaceId, input.patchManager);
  if (explicit !== undefined) {
    await assertApprovalOwnershipChange(session, { ...item, managerId: input.current.managerId }, { managerId: explicit }, subtaskId);
    return explicit;
  }
  if (input.nextAssigneeId === undefined || input.current.managerId !== null || !usesManager(input.typeName)) return undefined;
  const [actor, nextAssignee] = await Promise.all([callerPerson(session), managerPersonOf(input.nextAssigneeId)]);
  const auto = managerOnAssigneeChange({
    currentManagerId: input.current.managerId,
    managerInPatch: false,
    previousAssigneeId: input.current.assigneeId,
    nextAssignee,
    actor,
  });
  if (auto === undefined) return undefined;
  return (await mayChangeApprovalOwnership(session, item, subtaskId)) ? auto : undefined;
}
