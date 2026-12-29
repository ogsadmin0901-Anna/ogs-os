"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { quickCreateExtraShape } from "@/lib/quick-create-extra";
import { projectIssuedFrom } from "@/lib/projects/project-tabs";
import { viewerCanSeeMoney } from "@/lib/crm/customer-money";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { parseInput } from "@/lib/validations/goal";
import {
  assertSpaceMemberUser,
  assertWorkItemAccess,
  getSpaceAccess,
  isCeoCaller,
  isSystemAdmin,
  readableWorkItemWhere,
  type AuthzSession,
  type SpaceAccessInfo,
} from "@/lib/authz";
import { TRASH_HREF, trashAuditEntry } from "@/lib/trash/trash-model";
import { isYmd, vnToday, type Ymd } from "@/lib/calendar-time";
import { dateOnlyPatch, isDateOrderValid } from "@/lib/date-only";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { PROJECT_GROUPS_MAX } from "@/lib/process-templates/apply-model";
import { getAgentUserIds, withAgentsForSpace } from "@/lib/system-users-server";
import { toProjectStatus } from "@/lib/projects/check-in";
import { toPlanStatus } from "@/lib/projects/plan";
import { planStateActivity, toPlanItemState } from "@/lib/projects/plan-item";
import { releaseFromProject } from "@/lib/projects/plan-leave";
import { planReviewCounts } from "@/lib/projects/plan-list-filter";
import { currentAgentUserId } from "@/lib/agent/context";
import { isPlanStarted, STUCK_ACTIVITY_ARGS, stuckFromOf } from "@/lib/agent/direct-assign";
import { canChangeOwner, canChangePlanner, isPlanReviewer } from "@/lib/projects/plan-review";
import { canAssignPlanner } from "@/lib/projects/plan-file-rules";
import { applyProjectTargets, targetBaseIdsSchema, targetRowsSchema } from "@/lib/projects/targets-write";
import { dropChildTargetsOutside } from "@/lib/projects/work-item-targets";
import type { PlanSheet } from "@/lib/projects/plan-file";
import { taskRepoRefs, type RepoRef } from "@/lib/projects/plan-repos";
import { loadRepoRegistry } from "@/lib/agent/repos";
import { IN_DELIVERY } from "@/lib/intake";
import { hasProjectsSpaceType } from "@/lib/space-types";
import { WORK_ITEM_TITLE_MAX } from "@/lib/work-item-title";
import { projectChatMemberIds, projectChatName } from "@/lib/projects/project-chat-model";
import { assertCanEditProject, assertViewProjectRow, projectViewSelect, readableProjectWhere } from "@/lib/projects/project-access";
import { isHumanUser } from "@/lib/projects/project-item-access";
import { projectListPeople } from "@/lib/projects/list-view";
import { can } from "@/lib/rbac/can";
import { CEO_PERMISSION } from "@/lib/ceo/ceo-overview-model";
import {
  canDeleteProjectAs,
  canEditProjectAs,
  projectItemCountsAsOwn,
  projectPeopleList,
  type ProjectPeople,
} from "@/lib/projects/project-participation";
import {
  PROJECT_MEMBERS_MAX,
  PROJECT_VISIBILITIES,
  projectMemberIds,
  projectMemberRemovalError,
  toProjectVisibility,
} from "@/lib/projects/project-visibility";
import { createEpic } from "@/actions/epics";
import { createWorkItem } from "@/actions/work-items";
import { finishWorkItemCreate, planWorkItemCreate, writeWorkItem } from "@/lib/work-item-create";
import { REMIND_BEFORE, normalizeRecurrence, recurrenceInputSchema, recurringStartDue, type RemindBefore } from "@/lib/recurrence/recurrence-model";
import { remindAtOf, saveTaskRecurrence } from "@/lib/recurrence/recurrence-server";
import {
  canEditOwned,
  compareProjects,
  defaultTaskTypeId,
  groupLabel,
  moveInOrder,
  NON_TASK_TYPE_NAMES,
  renamedEpicTitle,
} from "@/lib/projects/model";
import {
  type AddProjectGroupInput,
  type AddProjectTaskInput,
  type AvailableEpic,
  type CreateProjectInput,
  type ProjectDetail,
  type ProjectEpicGroup,
  type ProjectGroupsData,
  type ProjectListData,
  type ProjectPerson,
  type ProjectProductRef,
  type ProjectSummary,
  type ProjectTarget,
  type ProjectTargetInput,
  type ProjectTask,
  type ProjectTaskType,
  type UpdateProjectInput,
} from "@/lib/projects/types";
import { normalizeBriefText, PROJECT_BRIEF_MAX } from "@/lib/projects/project-brief";
import { AI_LABEL_PREFIX, AI_STATES, currentAiState } from "@/lib/agent/pipeline";
import { progressByTask } from "@/lib/work-item-status";
import { nextProjectCode } from "@/lib/projects/project-code";
import { changeProjectCodeWith, ProjectCodeChangeError } from "@/lib/projects/project-code-change";
import { prismaProjectCodeStore } from "@/lib/projects/project-code-change-db";
import { normalizeProjectCodeInput, type ProjectCodeErrorReason } from "@/lib/projects/project-code-model";
import { getTranslations } from "next-intl/server";
import {
  customerRefOf,
  loadProjectBusiness,
  PROJECT_BUSINESS_SELECT,
  projectBusinessData,
  projectBusinessShape,
  projectDeadlineFacts,
  serviceCategoryOptions,
} from "@/lib/projects/project-business";

// Dự án trong space (owner 2026-11-05, thay mục Truyền thông): gom vài Epic (mỗi Epic = 1 nhóm việc) + chỉ tiêu số nhập tay.
// Thiết kế: docs/superpowers/specs/2026-11-05-space-projects-design.md. Quyền (docs/AUTHZ.md): xem = xem được space; tạo =
// "issue.create"; sửa (dự án / chỉ tiêu / nhóm / thêm việc) = "issue.edit", hoặc "issue.edit_own" + là người tạo / PIC; xoá =
// "issue.delete", hoặc "issue.delete_own" + là người tạo. Dự án tạo TRỐNG (không mẫu); Epic nhóm / việc tạo qua createEpic /
// createWorkItem (số việc, activity, thông báo như mọi nơi) — Epic thường, vẫn hiện ở Timeline / Backlog của space. Sửa việc
// (PIC / hạn / trạng thái) đi qua updateWorkItem — tự kiểm quyền.

const PROJECT_NOT_FOUND = "Dự án không tồn tại hoặc đã bị xoá";
const NO_CREATE = "Bạn không có quyền tạo dự án trong space này";
const NO_EDIT = "Bạn không có quyền sửa dự án này";
const NO_DELETE = "Bạn chỉ xoá được dự án do mình tạo hoặc mình là PIC";
const GROUP_NOT_IN_PROJECT = "Nhóm việc này không thuộc dự án";

const NAME_MAX = 160;
const GOAL_NOTE_MAX = 5000;
const NUMBER_MAX = 1e13;
const GROUPS_MAX = PROJECT_GROUPS_MAX;
const AVAILABLE_EPICS_MAX = 200;

const idSchema = z.string().trim().min(1).max(40);
const nameSchema = z.string().trim().min(1, "Nhập tên dự án").max(NAME_MAX, `Tên dự án tối đa ${NAME_MAX} ký tự`);
const goalNoteSchema = z.string().max(GOAL_NOTE_MAX, `Ghi chú mục tiêu tối đa ${GOAL_NOTE_MAX} ký tự`);
const briefSchema = (title: string) => z.string().max(PROJECT_BRIEF_MAX, `Ô "${title}" tối đa ${PROJECT_BRIEF_MAX} ký tự`);
const ymdSchema = z.string().refine((v) => isYmd(v), "Ngày không hợp lệ");

const PERSON = { select: { id: true, name: true, avatarUrl: true } } as const;
const TYPE_SELECT = { select: { id: true, name: true, icon: true, color: true } } as const;
const TARGET_SELECT = {
  select: { id: true, name: true, unit: true, target: true, actual: true, status: true, sortOrder: true },
  orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
} satisfies Prisma.SpaceProject$targetsArgs;
const GROUP_ORDER = [{ sortOrder: "asc" }, { workItemId: "asc" }] as const;
/** Liên kết dự án ↔ epic nhóm + các chỉ tiêu epic phục vụ (space_project_epic_target, theo thứ tự chỉ tiêu). */
const GROUP_LINK_SELECT = {
  workItemId: true,
  sortOrder: true,
  targets: { select: { targetId: true }, orderBy: { target: { sortOrder: "asc" } } },
} satisfies Prisma.SpaceProjectEpicSelect;
type GroupLink = Prisma.SpaceProjectEpicGetPayload<{ select: typeof GROUP_LINK_SELECT }>;

const PROJECT_ACCESS_SELECT = {
  id: true,
  spaceId: true,
  name: true,
  startDate: true,
  endDate: true,
  ownerId: true,
  productId: true,
  createdById: true,
  planStatus: true,
  plannerId: true,
  status: true,
  statusUpdatedAt: true,
  visibility: true,
} as const;
type ProjectRow = Prisma.SpaceProjectGetPayload<{ select: typeof PROJECT_ACCESS_SELECT }>;

interface ProjectContext {
  project: ProjectRow;
  access: SpaceAccessInfo;
  me: string;
  /** Người gọi có trong danh sách người tham gia ([me] hoặc []). */
  memberIds: string[];
  /** Người gọi là người thật (không phải bot) — chỉ người thật được thêm quyền nhờ là người trong dự án. */
  isHuman: boolean;
}

const ymdOf = (date: Date | null): Ymd | null => (date ? date.toISOString().slice(0, 10) : null);
/** OGS-331: mã người dùng thấy — TASK-####; subtask / chưa có → "" (giao diện hiện tên, không khoá KEY-n). */
const keyOf = (row: { taskCode?: string | null }): string => row.taskCode ?? "";

function changed(spaceId: string, workItems = false): void {
  revalidatePath(`/spaces/${spaceId}/projects`, "layout");
  // Tiêu đề / sản phẩm epic + việc đổi → Backlog / Roadmap / Calendar của space.
  if (workItems) revalidatePath(`/spaces/${spaceId}`, "layout");
}

/** Tab Dự án chỉ có ở space Scrum thật và space CRM (OGS-131 — dự án khách ở Clients). */
function assertProjectSpace(access: SpaceAccessInfo): void {
  if (!hasProjectsSpaceType(access.spaceType)) throw new ActionError("Space này không có mục Dự án");
}

const peopleOf = (ctx: ProjectContext): ProjectPeople => ({
  ownerId: ctx.project.ownerId,
  createdById: ctx.project.createdById,
  memberIds: ctx.memberIds,
});

/** Sửa dự án: Owner / Quản lý, hoặc PIC / người tạo / người tham gia (owner 2026-11-27 — project-participation.ts). */
const canEditProject = (ctx: ProjectContext): boolean => canEditProjectAs(ctx.access, ctx.me, peopleOf(ctx), ctx.isHuman);

/** Xoá CẢ dự án: Owner / Quản lý, người tạo, PIC (người thật) — người tham gia thì không. */
const canDeleteProject = (ctx: ProjectContext): boolean => canDeleteProjectAs(ctx.access, ctx.me, peopleOf(ctx), ctx.isHuman);

/**
 * Sửa được 1 việc / epic của dự án: luật chung (của người khác / của mình) HOẶC người trong dự án (người thật) có "Sửa việc của mình" —
 * cùng luật server workItemDeniedReason (việc thuộc dự án tính là "của mình").
 */
const canEditProjectItem = (ctx: ProjectContext, owners: readonly (string | null | undefined)[]): boolean =>
  canEditOwned(ctx.access, ctx.me, owners) || (ctx.access.canEditOwn && projectItemCountsAsOwn(peopleOf(ctx), ctx.me, ctx.isHuman));

/**
 * Dự án + quyền của người gọi trong space của nó. Không có / không xem được space → cùng 1 câu PROJECT_NOT_FOUND; dự án Riêng tư
 * người gọi không xem được → PROJECT_PRIVATE_MESSAGE (EXC-1788).
 */
async function loadProject(session: AuthzSession, id: string): Promise<ProjectContext> {
  const row = await db.spaceProject.findUnique({ where: { id }, select: { ...PROJECT_ACCESS_SELECT, ...projectViewSelect(session.user.id) } });
  if (!row) throw new ActionError(PROJECT_NOT_FOUND);
  const access = await getSpaceAccess(session, row.spaceId).catch((err: unknown) => {
    if (err instanceof ActionError) throw new ActionError(PROJECT_NOT_FOUND);
    throw err;
  });
  assertViewProjectRow(session, access, row);
  const { members, ...project } = row;
  return { project, access, me: session.user.id, memberIds: members.map((m) => m.userId), isHuman: await isHumanUser(session.user.id) };
}

async function loadEditableProject(session: AuthzSession, id: string): Promise<ProjectContext> {
  const ctx = await loadProject(session, id);
  if (!canEditProject(ctx)) throw new ActionError(NO_EDIT);
  return ctx;
}

/**
 * Thành viên đang hoạt động của space — người chọn làm PIC / giao việc: người thật trước, rồi bot AI (`isAgent` — ô chọn xếp vào
 * nhóm "Agent"); tài khoản hệ thống khác (admin) bỏ.
 */
async function spaceMembers(spaceId: string): Promise<ProjectPerson[]> {
  const rows = await db.spaceMember.findMany({
    where: { spaceId, user: { locked: false } },
    select: { user: PERSON },
    orderBy: { user: { name: "asc" } },
  });
  // OGS-145: Agent chỉ chọn được ở space OGS.
  return withAgentsForSpace(spaceId, rows.map((r) => r.user));
}

/**
 * Người giao được việc ở ô Người làm trên dòng việc — như Timeline (timeline/page.tsx `assignable`): thành viên space + ADMIN đang
 * xem mà không là thành viên (updateWorkItem nhận ADMIN dù không là thành viên — assertSpaceMemberUser). EXC-1558.
 */
async function taskAssignees(session: AuthzSession, members: ProjectPerson[]): Promise<ProjectPerson[]> {
  if (!isSystemAdmin(session) || members.some((m) => m.id === session.user.id)) return members;
  const me = await db.user.findUnique({ where: { id: session.user.id }, select: PERSON.select });
  if (!me) return members;
  // Người thật trước bot (withAgentsLast) — ADMIN là người, đứng cuối nhóm người thật.
  const humans = members.filter((m) => !m.isAgent);
  return [...humans, { ...me, isAgent: false }, ...members.filter((m) => m.isAgent)];
}

/** Bot chọn được ở ô "Agent lên plan": thành viên đang hoạt động của space, có token canPlan còn hạn (Agent PO). */
async function spacePlanners(spaceId: string): Promise<ProjectPerson[]> {
  const now = new Date();
  const rows = await db.spaceMember.findMany({
    where: {
      spaceId,
      user: { locked: false, agentTokens: { some: { canPlan: true, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } } },
    },
    select: { user: PERSON },
    orderBy: { user: { name: "asc" } },
  });
  return rows.map((r) => ({ ...r.user, isAgent: true }));
}

/** PIC dự án là người: thành viên space, không phải bot AI (bot lên plan chọn ở ô "Agent lên plan"). */
async function assertProjectOwner(spaceId: string, ownerId: string): Promise<string> {
  const id = await assertSpaceMemberUser(spaceId, ownerId, "Người phụ trách");
  if ((await getAgentUserIds()).has(id)) throw new ActionError("Người phụ trách phải là người — chọn bot ở ô \"Agent lên plan\"");
  return id;
}

/** Agent lên plan: bot có token canPlan trong space, và dự án đã có File plan hoặc chỉ tiêu (Agent PO lên plan từ đó). */
async function assertProjectPlanner(projectId: string, spaceId: string, plannerId: string): Promise<string> {
  if (!(await spacePlanners(spaceId)).some((p) => p.id === plannerId)) {
    throw new ActionError("Agent lên plan phải là bot được lên plan (Agent PO) trong space này");
  }
  const [targetCount, planFile] = await Promise.all([
    db.spaceProjectTarget.count({ where: { projectId } }),
    db.spaceProjectPlanFile.findUnique({ where: { projectId }, select: { projectId: true } }),
  ]);
  if (!canAssignPlanner({ hasPlanFile: planFile !== null, targetCount })) {
    throw new ActionError("Tải File plan hoặc nhập chỉ tiêu cho dự án trước rồi mới giao Agent lên plan");
  }
  return plannerId;
}

const allProducts = (): Promise<ProjectProductRef[]> =>
  db.product.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });

async function assertProduct(productId: string | null | undefined): Promise<void> {
  if (!productId) return;
  const found = await db.product.findUnique({ where: { id: productId }, select: { id: true } });
  if (!found) throw new ActionError("Sản phẩm không tồn tại");
}

function checkRange(start: Date | null | undefined, end: Date | null | undefined): void {
  if (!isDateOrderValid(start, end)) throw new ActionError("Ngày kết thúc phải từ ngày bắt đầu trở đi");
}

/** Đếm việc (con trực tiếp, đã vào Backlog, người xem thấy được) của từng epic. */
async function taskCounts(session: AuthzSession, epicIds: readonly string[]): Promise<Map<string, { done: number; total: number }>> {
  const counts = new Map<string, { done: number; total: number }>();
  if (epicIds.length === 0) return counts;
  const rows = await db.workItem.groupBy({
    by: ["parentId", "status"],
    where: { AND: [readableWorkItemWhere(session), IN_DELIVERY, { parentId: { in: [...epicIds] } }] },
    _count: { _all: true },
  });
  for (const row of rows) {
    if (!row.parentId) continue;
    const c = counts.get(row.parentId) ?? { done: 0, total: 0 };
    const n = row._count._all;
    // Tiến độ theo task (OGS-35): Xong / (tổng − Hủy).
    counts.set(row.parentId, { done: c.done + (row.status === "DONE" ? n : 0), total: c.total + (row.status === "CANCELLED" ? 0 : n) });
  }
  return counts;
}

/**
 * Id các nhóm hiện được trong `ids`: người xem thấy được (security level) VÀ vẫn là Epic — epic bị đổi sang loại khác
 * (updateWorkItem đổi loại) thì liên kết còn nhưng không hiện làm nhóm.
 */
async function visibleIds(session: AuthzSession, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db.workItem.findMany({
    where: { AND: [readableWorkItemWhere(session), { id: { in: [...ids] }, workItemType: { name: EPIC_TYPE_NAME } }] },
    select: { id: true },
  });
  return new Set(rows.map((r) => r.id));
}

/**
 * Số Epic + việc PO đề xuất còn chờ duyệt / cần sửa theo từng Epic gốc (viên trạng thái ở danh sách Projects — planChipOf). Cùng cách
 * đếm với trang dự án (planReviewCounts): việc trong Epic đã bỏ không tính riêng.
 */
async function planReviewTally(
  session: AuthzSession,
  epicIds: readonly string[],
): Promise<Map<string, { pending: number; needsChanges: number }>> {
  const tally = new Map<string, { pending: number; needsChanges: number }>();
  if (epicIds.length === 0) return tally;
  const ids = [...epicIds];
  const [epics, tasks] = await Promise.all([
    db.workItem.findMany({ where: { id: { in: ids }, planState: { not: null } }, select: { id: true, planState: true } }),
    db.workItem.findMany({
      where: { AND: [readableWorkItemWhere(session), IN_DELIVERY, { parentId: { in: ids }, planState: { in: ["de-xuat", "can-sua"] } }] },
      select: { id: true, parentId: true, planState: true },
    }),
  ]);
  const epicState = new Map(epics.map((e) => [e.id, toPlanItemState(e.planState)]));
  for (const id of ids) {
    const group = {
      id,
      planState: epicState.get(id) ?? null,
      tasks: tasks.filter((t) => t.parentId === id).map((t) => ({ id: t.id, planState: toPlanItemState(t.planState), assignee: null })),
    };
    const { pending, needsChanges } = planReviewCounts([group]);
    if (pending > 0 || needsChanges > 0) tally.set(id, { pending, needsChanges });
  }
  return tally;
}

// Chỉ tiêu cũ (trước EXC-1828) có status NULL → "Chưa cập nhật".
const toTarget = (t: Omit<ProjectTarget, "status"> & { status: string | null }): ProjectTarget => ({ ...t, status: toProjectStatus(t.status) });

/** Loại việc chọn được khi thêm việc: Epic = nhóm, Subtask = việc con mặc định của mọi loại — không phải loại để chọn. */
const taskTypesOf = (spaceId: string): Promise<ProjectTaskType[]> =>
  db.workItemType.findMany({
    where: { spaceId, name: { notIn: [EPIC_TYPE_NAME, ...NON_TASK_TYPE_NAMES] } },
    select: { id: true, name: true, icon: true, color: true },
    orderBy: { sortOrder: "asc" },
  });

// ---------- Đọc ----------

/**
 * Tab Projects của space: mọi dự án (chưa kết thúc trước — compareProjects) kèm trạng thái check-in + lựa chọn cho hộp "Tạo dự án".
 * Lọc Người phụ trách / Khách hàng / Dịch vụ + cách nhóm làm ở giao diện (src/lib/projects/list-view.ts) — 1 space ít dự án.
 */
export async function listProjects(input: { spaceId: string }): Promise<ProjectListData> {
  const session = await requireAuth();
  const { spaceId } = parseInput(z.strictObject({ spaceId: idSchema }), input);
  const access = await getSpaceAccess(session, spaceId);
  assertProjectSpace(access);
  const [readable, isHuman] = await Promise.all([readableProjectWhere(session), isHumanUser(session.user.id)]);
  const [rows, members, products] = await Promise.all([
    db.spaceProject.findMany({
      // Dự án Riêng tư người xem không có quyền → không có trong danh sách (EXC-1788).
      where: { AND: [readable, { spaceId }] },
      select: {
        id: true,
        name: true,
        visibility: true,
        startDate: true,
        endDate: true,
        owner: PERSON,
        planner: PERSON,
        createdById: true,
        // Người tham gia (EXC-1788) — "Của tôi" gồm dự án mình tham gia; quyền sửa của người tham gia.
        members: { select: { userId: true } },
        product: { select: { id: true, name: true } },
        // OGS-116: lọc / nhóm theo Dịch vụ ở danh sách.
        serviceCategory: { select: { id: true, name: true } },
        epics: { select: { workItemId: true } },
        targets: TARGET_SELECT,
        planStatus: true,
        status: true,
        statusUpdatedAt: true,
        // OGS-35 PRJ-01: mã PRJ, nội bộ, khách chính.
        ...PROJECT_BUSINESS_SELECT,
      },
    }),
    spaceMembers(spaceId),
    allProducts(),
  ]);
  const visible = await visibleIds(session, rows.flatMap((r) => r.epics.map((e) => e.workItemId)));
  const epicIdsByProject = new Map(rows.map((r) => [r.id, r.epics.map((e) => e.workItemId).filter((id) => visible.has(id))]));
  const [counts, review, deadlines] = await Promise.all([
    taskCounts(session, [...visible]),
    planReviewTally(session, [...visible]),
    projectDeadlineFacts(epicIdsByProject, { AND: [readableWorkItemWhere(session), IN_DELIVERY] }),
  ]);
  const projects: ProjectSummary[] = rows.map((r) => {
    const memberIds = r.members.map((m) => m.userId);
    const epicIds = r.epics.map((e) => e.workItemId).filter((id) => visible.has(id));
    const waiting = epicIds.reduce(
      (sum, id) => {
        const c = review.get(id);
        return c ? { pending: sum.pending + c.pending, needsChanges: sum.needsChanges + c.needsChanges } : sum;
      },
      { pending: 0, needsChanges: 0 },
    );
    const tally = epicIds.reduce((sum, id) => {
      const c = counts.get(id);
      return c ? { done: sum.done + c.done, total: sum.total + c.total } : sum;
    }, { done: 0, total: 0 });
    return {
      id: r.id,
      spaceId,
      projectCode: r.projectCode,
      isInternal: r.isInternal,
      customer: customerRefOf(r),
      taskOpen: tally.total - tally.done,
      taskOverdue: deadlines.overdue.get(r.id) ?? 0,
      nextMilestone: deadlines.milestones.get(r.id) ?? null,
      nextAction: deadlines.nextActions.get(r.id) ?? null,
      name: r.name,
      visibility: toProjectVisibility(r.visibility),
      startDate: ymdOf(r.startDate),
      endDate: ymdOf(r.endDate),
      owner: r.owner,
      planner: r.planner,
      product: r.product,
      service: r.serviceCategory,
      groupCount: epicIds.length,
      epicIds,
      taskDone: tally.done,
      taskTotal: tally.total,
      targets: r.targets.map(toTarget),
      planStatus: toPlanStatus(r.planStatus),
      status: toProjectStatus(r.status),
      statusUpdatedAt: r.statusUpdatedAt?.toISOString() ?? null,
      planPending: waiting.pending,
      planNeedsChanges: waiting.needsChanges,
      canEdit: canEditProjectAs(access, session.user.id, { ownerId: r.owner?.id ?? null, createdById: r.createdById, memberIds }, isHuman),
      createdById: r.createdById,
      ...projectListPeople({ ownerId: r.owner?.id ?? null, createdById: r.createdById, storedMemberIds: memberIds }),
    };
  });
  const today = vnToday();
  projects.sort((a, b) => compareProjects(a, b, today));
  const [assignees, serviceCategories, picAllByDefault] = await Promise.all([
    taskAssignees(session, members),
    access.canCreate ? serviceCategoryOptions(session) : Promise.resolve([]),
    // OGS-100: CEO (quyền Xem Tổng quan CEO) + Admin hệ thống (bypass của can) → ô PIC mặc định "Tất cả". Chỉ đổi mặc định của bộ
    // lọc, không đổi quyền xem dự án.
    can(session.user.id, CEO_PERMISSION).catch(() => false),
  ]);
  // OGS-131: Áp mẫu quy trình chỉ áp vào dự án khách trong Clients → nút chỉ có ở danh sách Dự án của space CRM.
  const canApplyTemplate = access.spaceType === "CRM" && access.canCreate;
  return { spaceId, currentUserId: session.user.id, projects, canCreate: access.canCreate, canApplyTemplate, members, assignees, products, serviceCategories, picAllByDefault };
}

/** Trang 1 dự án: mục tiêu, các nhóm (Epic) kèm việc, lựa chọn cho các ô sửa. */
export async function getProjectDetail(input: { spaceId: string; id: string }): Promise<ProjectDetail> {
  const session = await requireAuth();
  const data = parseInput(z.strictObject({ spaceId: idSchema, id: idSchema }), input);
  const ctx = await loadProject(session, data.id);
  if (ctx.project.spaceId !== data.spaceId) throw new ActionError(PROJECT_NOT_FOUND);
  const { spaceId } = ctx.project;
  const canEdit = canEditProject(ctx);
  const [row, space, members, planners, products, taskTypes, canReview, repoOptions, creator] = await Promise.all([
    db.spaceProject.findUniqueOrThrow({
      where: { id: ctx.project.id },
      select: {
        goalNote: true,
        whatWeDo: true,
        whyWeDo: true,
        owner: PERSON,
        planner: PERSON,
        // Người tham gia (EXC-1788) — theo lúc thêm, cũ trước.
        members: { select: { user: PERSON }, orderBy: [{ createdAt: "asc" }, { userId: "asc" }] },
        product: { select: { id: true, name: true } },
        epics: { select: GROUP_LINK_SELECT, orderBy: [...GROUP_ORDER] },
        targets: TARGET_SELECT,
        planStatus: true,
        planNote: true,
        planApprovedBy: PERSON,
        planApprovedAt: true,
        planFile: {
          select: { fileName: true, fileUrl: true, fileSize: true, sheets: true, sourceUrl: true, uploadedAt: true, uploadedBy: PERSON },
        },
        ...PROJECT_BUSINESS_SELECT,
        // OGS-216: dự án khách = PRJ cấp từ phụ lục / hợp đồng (bộ 4 tab riêng).
        annexId: true,
        contractId: true,
        issuedAnnex: { select: { id: true } },
      },
    }),
    db.space.findUniqueOrThrow({ where: { id: spaceId }, select: { key: true } }),
    spaceMembers(spaceId),
    spacePlanners(spaceId),
    allProducts(),
    taskTypesOf(spaceId),
    isPlanReviewer(session, { ownerId: ctx.project.ownerId }),
    activeRepoOptions(),
    // Người tạo — hiện trong "Người tham gia" như hộp "Sửa" (luôn khoá trong danh sách).
    ctx.project.createdById ? db.user.findUnique({ where: { id: ctx.project.createdById }, ...PERSON }) : Promise.resolve(null),
  ]);
  const planStatus = toPlanStatus(row.planStatus);
  const [groups, availableEpics, canChangeOwnerNow, assignees, business, serviceCategories] = await Promise.all([
    loadGroups(session, ctx, row.epics, space.key, { repoOptions, reviewer: canReview }),
    canEdit ? loadAvailableEpics(session, ctx) : Promise.resolve([]),
    canEdit ? canChangeOwner(session, ctx.project) : Promise.resolve(false),
    taskAssignees(session, members),
    loadProjectBusiness(ctx.project.id),
    canEdit ? serviceCategoryOptions(session) : Promise.resolve([]),
  ]);
  const issuedFrom = projectIssuedFrom({ annexId: row.annexId, contractId: row.contractId, issuedAnnexId: row.issuedAnnex?.id ?? null });
  // OGS-216 + OGS-170: dự án khách — người không có quyền money.collected.view không nhận Ngân sách / NMV (cắt ở máy chủ, không chỉ ẩn).
  const moneyHidden = issuedFrom !== null && !(await viewerCanSeeMoney(session.user.id));
  const review = planReviewCounts(groups);
  const taskDone = groups.reduce((sum, g) => sum + g.done, 0);
  const taskTotal = groups.reduce((sum, g) => sum + g.total, 0);
  const deadlines = await projectDeadlineFacts(
    new Map([[ctx.project.id, groups.map((g) => g.id)]]),
    { AND: [readableWorkItemWhere(session), IN_DELIVERY] },
  );
  return {
    id: ctx.project.id,
    spaceId,
    projectCode: row.projectCode,
    isInternal: row.isInternal,
    customer: customerRefOf(row),
    taskOpen: taskTotal - taskDone,
    taskOverdue: deadlines.overdue.get(ctx.project.id) ?? 0,
    nextMilestone: deadlines.milestones.get(ctx.project.id) ?? null,
    business: moneyHidden ? { ...business, nmvTarget: null, approvedBudget: null, budgetCurrency: null, moneyHidden: true } : business,
    issuedFrom,
    serviceCategories,
    name: ctx.project.name,
    visibility: toProjectVisibility(ctx.project.visibility),
    participants: projectPeopleList(row.owner, creator, row.members.map((m) => m.user)),
    createdById: ctx.project.createdById,
    memberIds: row.members.map((m) => m.user.id),
    participantIds: row.members.map((m) => m.user.id),
    startDate: ymdOf(ctx.project.startDate),
    endDate: ymdOf(ctx.project.endDate),
    owner: row.owner,
    planner: row.planner,
    product: row.product,
    groupCount: groups.length,
    taskDone,
    taskTotal,
    targets: row.targets.map(toTarget),
    planStatus,
    status: toProjectStatus(ctx.project.status),
    statusUpdatedAt: ctx.project.statusUpdatedAt?.toISOString() ?? null,
    planPending: review.pending,
    planNeedsChanges: review.needsChanges,
    plan: {
      status: planStatus,
      note: row.planNote,
      approvedBy: row.planApprovedBy,
      approvedAt: row.planApprovedAt?.toISOString() ?? null,
      canReview,
      canReplan: canReview,
    },
    planFile: row.planFile && {
      name: row.planFile.fileName,
      size: row.planFile.fileSize,
      uploadedAt: row.planFile.uploadedAt.toISOString(),
      uploadedBy: row.planFile.uploadedBy,
      sheets: row.planFile.sheets as PlanSheet[],
      url: row.planFile.fileUrl,
      sourceUrl: row.planFile.sourceUrl,
    },
    goalNote: row.goalNote,
    whatWeDo: row.whatWeDo,
    whyWeDo: row.whyWeDo,
    groups,
    canEdit,
    canChangeOwner: canChangeOwnerNow,
    canDelete: canDeleteProject(ctx),
    canChangeCode: isSystemAdmin(session) || isCeoCaller(session),
    members,
    assignees,
    planners,
    products,
    taskTypes,
    availableEpics,
    repoOptions,
  };
}

/** Repo đang dùng (chỉ key + tên — không lộ lệnh / GitHub) để chọn repo cho từng việc trong plan. Ít hàng — đọc hết. */
async function activeRepoOptions(): Promise<RepoRef[]> {
  const { rows } = await loadRepoRegistry();
  return rows.filter((r) => r.active).map((r) => ({ key: r.key, name: r.name }));
}

/**
 * Epic + mọi US / Task (+ việc con) của 1 dự án — mở xem ngay trên danh sách Projects, không cần vào trang dự án (owner
 * 2026-11-05: "chỗ nào mở ra xem hết task"). Quyền như getProjectDetail (xem được space).
 */
export async function getProjectGroups(input: { projectId: string }): Promise<ProjectGroupsData> {
  const session = await requireAuth();
  const { projectId } = parseInput(z.strictObject({ projectId: idSchema }), input);
  const ctx = await loadProject(session, projectId);
  const canEdit = canEditProject(ctx);
  const [links, space, taskTypes, reviewer, repoOptions] = await Promise.all([
    db.spaceProjectEpic.findMany({ where: { projectId: ctx.project.id }, select: GROUP_LINK_SELECT, orderBy: [...GROUP_ORDER] }),
    db.space.findUniqueOrThrow({ where: { id: ctx.project.spaceId }, select: { key: true } }),
    canEdit ? taskTypesOf(ctx.project.spaceId) : Promise.resolve([]),
    isPlanReviewer(session, { ownerId: ctx.project.ownerId }),
    activeRepoOptions(),
  ]);
  const [groups, availableEpics] = await Promise.all([
    loadGroups(session, ctx, links, space.key, { repoOptions, reviewer }),
    canEdit ? loadAvailableEpics(session, ctx) : Promise.resolve([]),
  ]);
  return { groups, canEdit, taskTypes, availableEpics, repoOptions };
}

/**
 * Các nhóm (Epic người xem thấy được) theo thứ tự + việc con trực tiếp (đã vào Backlog, xem được). `repos.reviewer` = người xem là
 * người duyệt (PIC / admin) → sửa được repo của việc PO đề xuất còn chờ duyệt / cần sửa (chọn repo trước khi duyệt, kể cả US bot tạo).
 */
async function loadGroups(
  session: AuthzSession,
  ctx: ProjectContext,
  links: readonly GroupLink[],
  spaceKey: string,
  repos: { repoOptions: readonly RepoRef[]; reviewer: boolean },
): Promise<ProjectEpicGroup[]> {
  const epicIds = links.map((l) => l.workItemId);
  if (epicIds.length === 0) return [];
  const [epics, items] = await Promise.all([
    db.workItem.findMany({
      where: { AND: [readableWorkItemWhere(session), { id: { in: epicIds }, workItemType: { name: EPIC_TYPE_NAME } }] },
      select: { id: true, title: true, status: true, taskNumber: true, taskCode: true, planState: true, planNote: true },
    }),
    db.workItem.findMany({
      where: { AND: [readableWorkItemWhere(session), IN_DELIVERY, { parentId: { in: epicIds } }] },
      select: {
        planState: true,
        planNote: true,
        id: true,
        title: true,
        status: true,
        deadline: true,
        taskNumber: true,
        taskCode: true,
        parentId: true,
        reporterId: true,
        assigneeId: true,
        ownerId: true,
        repoKeys: true,
        // Cờ rủi ro + mô tả (EXC-1786) — icon cạnh tên việc.
        atRisk: true,
        riskNote: true,
        // Nhãn ai:*: "Cần người" (PO thấy Agent Dev khó làm nổi / bot bị kẹt — nhãn ở dòng việc) + đã vào làm (không Góp ý / Bỏ được).
        labels: { where: { name: { startsWith: AI_LABEL_PREFIX } }, select: { name: true } },
        // Nhãn ngay trước lần "Cần người" gần nhất: việc PO gắn Cần người lúc lên plan (chưa từng vào làm) vẫn Duyệt / Góp ý / Bỏ được.
        activities: STUCK_ACTIVITY_ARGS,
        // agentTokens: biết việc giao bot (isAgent) — hộp Duyệt plan đếm việc chuyển cho Agent Dev như markSpecReady (giao bot mới chuyển).
        assignee: { select: { ...PERSON.select, agentTokens: { select: { id: true }, take: 1 } } },
        // Người phụ trách: avatar nhỏ cạnh PIC ở dòng việc (AssigneeWithManager).
        manager: PERSON,
        workItemType: TYPE_SELECT,
        subtasks: {
          select: { id: true, title: true, status: true, deadline: true, taskNumber: true, assignee: PERSON },
          orderBy: [{ order: "asc" }, { createdAt: "asc" }],
        },
      },
      orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    }),
  ]);
  const byId = new Map(epics.map((e) => [e.id, e]));
  return links.flatMap((link) => {
    const epic = byId.get(link.workItemId);
    if (!epic) return [];
    const tasks: ProjectTask[] = items
      .filter((i) => i.parentId === epic.id)
      .map((i) => {
        const canEdit = canEditProjectItem(ctx, [i.reporterId, i.assigneeId, i.ownerId]);
        const planState = toPlanItemState(i.planState);
        const aiLabels = i.labels.map((l) => l.name);
        return {
          id: i.id,
          key: keyOf(i),
          taskCode: i.taskCode,
          title: i.title,
          status: i.status,
          deadline: ymdOf(i.deadline),
          assignee: i.assignee && {
            id: i.assignee.id,
            name: i.assignee.name,
            avatarUrl: i.assignee.avatarUrl,
            isAgent: i.assignee.agentTokens.length > 0,
          },
          manager: i.manager,
          type: i.workItemType,
          subtasks: i.subtasks.map((st) => ({
            id: st.id,
            key: "", // OGS-331: subtask không có mã TASK riêng — dòng hiện tên dưới việc cha
            title: st.title,
            status: st.status,
            deadline: ymdOf(st.deadline),
            assignee: st.assignee,
          })),
          canEdit,
          repos: taskRepoRefs(i.repoKeys, repos.repoOptions),
          canEditRepos: canEdit || (repos.reviewer && (planState === "de-xuat" || planState === "can-sua")),
          needsHuman: aiLabels.includes(AI_STATES.NEEDS_HUMAN),
          planState,
          planNote: i.planNote,
          atRisk: i.atRisk,
          riskNote: i.riskNote,
          started: isPlanStarted({ aiState: currentAiState(aiLabels), planState, stuckFrom: stuckFromOf(i.activities) }),
        };
      });
    return [
      {
        id: epic.id,
        key: keyOf(epic),
        title: epic.title,
        label: groupLabel(epic.title, ctx.project.name),
        status: epic.status,
        sortOrder: link.sortOrder,
        // Tiến độ theo task (OGS-35): Xong / (tổng − Hủy).
        ...(({ done, total }) => ({ done, total }))(progressByTask(tasks.map((t) => t.status))),
        tasks,
        targetIds: link.targets.map((t) => t.targetId),
        planState: toPlanItemState(epic.planState),
        planNote: epic.planNote,
      },
    ];
  });
}

/**
 * Epic trong space, chưa thuộc dự án nào, người xem thấy được VÀ sửa được (gắn epic cần quyền sửa nó — linkProjectEpic) —
 * "Thêm epic → chọn epic có sẵn". Mới nhất trước.
 */
async function loadAvailableEpics(session: AuthzSession, ctx: ProjectContext): Promise<AvailableEpic[]> {
  const mine = [{ reporterId: ctx.me }, { assigneeId: ctx.me }, { ownerId: ctx.me }];
  if (!ctx.access.canEdit && !ctx.access.canEditOwn) return [];
  const rows = await db.workItem.findMany({
    where: {
      AND: [
        readableWorkItemWhere(session),
        IN_DELIVERY,
        { spaceId: ctx.project.spaceId, workItemType: { name: EPIC_TYPE_NAME }, projectGroup: { is: null } },
        ctx.access.canEdit ? {} : { OR: mine },
      ],
    },
    select: { id: true, title: true, taskCode: true },
    orderBy: { createdAt: "desc" },
    take: AVAILABLE_EPICS_MAX,
  });
  return rows.map((r) => ({ id: r.id, key: keyOf(r), title: r.title }));
}

// ---------- Dự án ----------

const visibilitySchema = z.enum(PROJECT_VISIBILITIES);
const memberIdsSchema = z.array(idSchema).max(PROJECT_MEMBERS_MAX, `Mỗi dự án tối đa ${PROJECT_MEMBERS_MAX} người tham gia`);

/**
 * Người tham gia gửi lên → danh sách lưu: thêm PIC + người tạo (projectMemberIds), mỗi người phải là thành viên đang hoạt động của
 * space (như ô chọn — spaceMembers). Có người không hợp lệ → báo lỗi, không lặng lẽ bỏ.
 */
async function resolveProjectMembers(
  spaceId: string,
  picked: readonly string[],
  ownerId: string | null,
  createdById: string | null,
): Promise<string[]> {
  const ids = projectMemberIds(picked, ownerId, createdById);
  if (ids.length > PROJECT_MEMBERS_MAX) throw new ActionError(`Mỗi dự án tối đa ${PROJECT_MEMBERS_MAX} người tham gia`);
  // PIC + người tạo đã kiểm ở chỗ khác (người tạo có thể là ADMIN không là thành viên, hoặc đã rời space) — chỉ kiểm người được chọn.
  const fixed = new Set([ownerId, createdById].filter(Boolean));
  const toCheck = ids.filter((id) => !fixed.has(id));
  if (toCheck.length > 0) {
    const ok = new Set((await spaceMembers(spaceId)).map((m) => m.id));
    if (toCheck.some((id) => !ok.has(id))) throw new ActionError("Người tham gia phải là thành viên đang hoạt động của space — chọn lại trong danh sách");
  }
  return ids;
}

const createSchema = z.strictObject({
  spaceId: idSchema,
  name: nameSchema,
  startDate: dateOnlyPatch,
  endDate: dateOnlyPatch,
  ownerId: idSchema.nullish(),
  productId: idSchema.nullish(),
  /** Bỏ từ 2026-11-18 (dự án không thuộc team — team ở từng Epic / việc). Vẫn nhận để client / bot cũ không lỗi, nhưng không ghi. */
  teamId: idSchema.nullish(),
  goalNote: goalNoteSchema.optional(),
  /** EXC-1788 — thiếu = Công khai (client / bot cũ). */
  visibility: visibilitySchema.optional(),
  /** Người tham gia (EXC-1788) — PIC + người tạo luôn được thêm. */
  memberIds: memberIdsSchema.optional(),
  // OGS-35 PRJ-01: nội bộ, dịch vụ / kênh, mục tiêu / KPI, NMV target / ngân sách / kỳ đo (dự án không có deal).
  ...projectBusinessShape,
});

/**
 * Tạo dự án TRỐNG (không mẫu, không tạo sẵn nhóm việc) — thêm nhóm việc sau bằng addProjectGroup / linkProjectEpic. Kèm 1 nhóm chat
 * riêng của dự án (EXC-1561, actions/project-chat.ts).
 */
export async function createProject(input: CreateProjectInput): Promise<{ id: string }> {
  const session = await requireAuth();
  const data = parseInput(createSchema, input);
  const access = await getSpaceAccess(session, data.spaceId);
  assertProjectSpace(access);
  if (!access.canCreate) throw new ActionError(NO_CREATE);
  const spaceId = access.spaceId;
  checkRange(data.startDate, data.endDate);
  const ownerId = data.ownerId ? await assertProjectOwner(spaceId, data.ownerId) : null;
  await assertProduct(data.productId);
  const memberIds = await resolveProjectMembers(spaceId, data.memberIds ?? [], ownerId, session.user.id);
  const business = await projectBusinessData(data, null);
  // Dự án + nhóm chat riêng của nó (EXC-1561) ghi trong cùng 1 transaction: tạo nhóm lỗi thì dự án cũng không được tạo.
  const row = await db.$transaction(async (tx) => {
    const project = await tx.spaceProject.create({
      data: {
        ...(business as Prisma.SpaceProjectUncheckedCreateInput),
        spaceId,
        name: data.name,
        // Mã PRJ### (OGS-35) — bộ đếm theo space, cùng transaction (tạo lỗi thì số vẫn tăng — chỉ tăng, không trả lại).
        projectCode: await nextProjectCode(tx, spaceId),
        startDate: data.startDate ?? null,
        endDate: data.endDate ?? null,
        ownerId,
        productId: data.productId ?? null,
        goalNote: data.goalNote?.trim() ?? "",
        createdById: session.user.id,
        visibility: data.visibility ?? "PUBLIC",
        members: { createMany: { data: memberIds.map((userId) => ({ userId })) } },
      },
      select: { id: true },
    });
    // Nhóm riêng tư, tên = tên dự án (sau đó độc lập), thành viên = người tạo + PIC. Không gửi tin hệ thống.
    await tx.chatChannel.create({
      data: {
        name: projectChatName(data.name),
        type: "PRIVATE",
        kind: "project",
        createdById: session.user.id,
        projectId: project.id,
        members: { createMany: { data: projectChatMemberIds(session.user.id, ownerId).map((userId) => ({ userId })) } },
      },
      select: { id: true },
    });
    return project;
  });
  changed(spaceId);
  revalidatePath("/chat", "layout");
  return row;
}

const OWNER_LOCKED = "Dự án đã có plan — chỉ PIC hiện tại hoặc admin đổi được người phụ trách";

const PLANNER_LOCKED = "Dự án đã có Agent lên plan — chỉ PIC hiện tại hoặc admin đổi được";

const updateSchema = z.strictObject({
  id: idSchema,
  name: nameSchema.optional(),
  startDate: dateOnlyPatch,
  endDate: dateOnlyPatch,
  ownerId: idSchema.nullish(),
  plannerId: idSchema.nullish(),
  productId: idSchema.nullish(),
  /** Bỏ từ 2026-11-18 — nhận nhưng không ghi (như createSchema). */
  teamId: idSchema.nullish(),
  goalNote: goalNoteSchema.optional(),
  /** EXC-1827 — thiếu = giữ nguyên; rỗng / null = xoá (normalizeBriefText). */
  whatWeDo: briefSchema("What we're doing").nullish(),
  whyWeDo: briefSchema("Why we're doing it").nullish(),
  /** EXC-1788 — thiếu = giữ nguyên. */
  visibility: visibilitySchema.optional(),
  /** Danh sách người tham gia MỚI (thay hết) — thiếu = giữ nguyên (vẫn thêm PIC mới nếu đổi PIC). */
  memberIds: memberIdsSchema.optional(),
  // OGS-35 PRJ-01 — NMV / ngân sách / kỳ đo chỉ nhận khi dự án không có deal nguồn.
  ...projectBusinessShape,
});

/**
 * Sửa dự án. Đổi tên → epic nhóm còn đuôi tên cũ đổi theo; đổi sản phẩm → epic nhóm + việc đang theo sản phẩm cũ của dự án
 * đổi sang sản phẩm mới. Chỉ đổi epic / việc người sửa SỬA được (quyền "của người khác", hoặc "của mình" + là chủ) — cùng 1
 * transaction với dự án.
 */
export async function updateProject(input: UpdateProjectInput): Promise<void> {
  const session = await requireAuth();
  const data = parseInput(updateSchema, input);
  const ctx = await loadEditableProject(session, data.id);
  const { project } = ctx;
  if (!(await canChangePlanner(session, project, data.plannerId))) throw new ActionError(PLANNER_LOCKED);
  // Tính cả planner mà chính request này giao: vừa giao Agent vừa đổi PIC cũng bị khoá như dự án đã có plan.
  const effective = { ...project, plannerId: project.plannerId ?? data.plannerId ?? null };
  if (data.ownerId !== undefined && data.ownerId !== project.ownerId && !(await canChangeOwner(session, effective))) {
    throw new ActionError(OWNER_LOCKED);
  }
  checkRange(data.startDate === undefined ? project.startDate : data.startDate, data.endDate === undefined ? project.endDate : data.endDate);
  const ownerId = data.ownerId === undefined ? undefined : data.ownerId === null ? null : await assertProjectOwner(project.spaceId, data.ownerId);
  const plannerId =
    data.plannerId === undefined ? undefined : data.plannerId === null ? null : await assertProjectPlanner(project.id, project.spaceId, data.plannerId);
  if (data.productId) await assertProduct(data.productId);
  const newName = data.name !== undefined && data.name !== project.name ? data.name : null;
  const newProduct = data.productId !== undefined && data.productId !== project.productId ? { id: data.productId } : null;
  const workItemOps = newName || newProduct ? await epicSyncOps(session, ctx, newName, newProduct?.id ?? null, newProduct !== null) : [];
  const memberOps = await projectMemberOps(project, data.memberIds, ownerId === undefined ? project.ownerId : ownerId);
  const current = await db.spaceProject.findUniqueOrThrow({
    where: { id: project.id },
    select: { serviceCategoryId: true, measureFrom: true, measureTo: true, handoverDeal: { select: { id: true } } },
  });
  const business = await projectBusinessData(data, { ...current, hasSourceDeal: !!current.handoverDeal });
  await db.$transaction([
    ...memberOps,
    db.spaceProject.update({
      where: { id: project.id },
      data: {
        name: data.name,
        startDate: data.startDate,
        endDate: data.endDate,
        ownerId,
        plannerId,
        productId: data.productId,
        goalNote: data.goalNote === undefined ? undefined : data.goalNote.trim(),
        whatWeDo: normalizeBriefText(data.whatWeDo),
        whyWeDo: normalizeBriefText(data.whyWeDo),
        visibility: data.visibility,
        ...business,
      },
    }),
    ...workItemOps,
  ]);
  changed(project.spaceId, workItemOps.length > 0);
}

/**
 * Câu ghi danh sách người tham gia khi sửa dự án: gửi `picked` → thay hết bằng picked + PIC + người tạo; không gửi → chỉ thêm PIC
 * mới khi đổi PIC (PIC cũ ở lại cho đến khi có người gỡ — spec EXC-1788 mục 9).
 */
async function projectMemberOps(
  project: { id: string; spaceId: string; ownerId: string | null; createdById: string | null },
  picked: readonly string[] | undefined,
  ownerId: string | null,
): Promise<Prisma.PrismaPromise<unknown>[]> {
  if (picked === undefined) {
    // Không sửa danh sách: chỉ thêm PIC mới (dự án cũ không tự có người tham gia khi sửa ô khác — AC4).
    if (!ownerId || ownerId === project.ownerId) return [];
    return [db.spaceProjectMember.createMany({ data: [{ projectId: project.id, userId: ownerId }], skipDuplicates: true })];
  }
  const ids = await resolveProjectMembers(project.spaceId, picked, ownerId, project.createdById);
  return [
    db.spaceProjectMember.deleteMany({ where: { projectId: project.id, userId: { notIn: ids } } }),
    db.spaceProjectMember.createMany({ data: ids.map((userId) => ({ projectId: project.id, userId })), skipDuplicates: true }),
  ];
}

/**
 * Gỡ nhanh 1 người khỏi "Người tham gia" ở đầu trang dự án (EXC-1829). Quyền = sửa được dự án; PIC và người tạo không gỡ được
 * (projectMemberRemovalError). Không đụng nhóm chat của dự án (G3). Người đã không còn trong danh sách → coi như xong.
 */
export async function removeProjectMember(input: { projectId: string; userId: string }): Promise<void> {
  const session = await requireAuth();
  const data = parseInput(z.strictObject({ projectId: idSchema, userId: idSchema }), input);
  const project = await assertCanEditProject(session, data.projectId);
  const locked = projectMemberRemovalError(data.userId, project.ownerId, project.createdById);
  if (locked) throw new ActionError(locked);
  await db.spaceProjectMember.deleteMany({ where: { projectId: project.id, userId: data.userId } });
  changed(project.spaceId);
}

const PLANNER_TAKEN = "Agent PO đã nhận lên plan dự án này";

/**
 * Nút "Lên plan" trên trang dự án: giao dự án cho Agent PO lên plan (không phải chọn — space thường chỉ có 1 Agent PO; nhiều bot thì lấy
 * bot đầu theo tên). Quyền sửa dự án; cần File plan hoặc chỉ tiêu (assertProjectPlanner). Ghi có điều kiện plannerId đang trống → bấm 2
 * lần / 2 người cùng bấm không giao 2 lần.
 */
export async function startProjectPlan(input: { projectId: string }): Promise<void> {
  const session = await requireAuth();
  const data = parseInput(z.strictObject({ projectId: idSchema }), input);
  const { project } = await loadEditableProject(session, data.projectId);
  if (project.plannerId) throw new ActionError(PLANNER_TAKEN);
  const [planner] = await spacePlanners(project.spaceId);
  if (!planner) throw new ActionError("Space này chưa có Agent PO — vào Users → Agent AI → Cài đặt để thêm Agent PO vào space");
  await assertProjectPlanner(project.id, project.spaceId, planner.id);
  const taken = await db.spaceProject.updateMany({ where: { id: project.id, plannerId: null }, data: { plannerId: planner.id } });
  if (taken.count === 0) throw new ActionError(PLANNER_TAKEN);
  changed(project.spaceId);
}

/** Câu ghi đồng bộ tên / sản phẩm sang epic nhóm (+ việc theo sản phẩm cũ) mà người sửa sửa được. */
async function epicSyncOps(
  session: AuthzSession,
  ctx: ProjectContext,
  newName: string | null,
  productId: string | null,
  retag: boolean,
): Promise<Prisma.PrismaPromise<unknown>[]> {
  const owners = { reporterId: true, assigneeId: true, ownerId: true } as const;
  const editable = <T extends { reporterId: string | null; assigneeId: string | null; ownerId: string | null }>(rows: T[]) =>
    rows.filter((r) => canEditProjectItem(ctx, [r.reporterId, r.assigneeId, r.ownerId]));
  const epics = editable(
    await db.workItem.findMany({
      where: { AND: [readableWorkItemWhere(session), { projectGroup: { is: { projectId: ctx.project.id } } }] },
      select: { id: true, title: true, ...owners },
    }),
  );
  const ops: Prisma.PrismaPromise<unknown>[] = epics.flatMap((epic) => {
    const title = newName ? renamedEpicTitle(epic.title, ctx.project.name, newName) : null;
    if (!title && !retag) return [];
    const patch: Prisma.WorkItemUncheckedUpdateInput = {};
    if (title) patch.title = title;
    if (retag) patch.productId = productId;
    return [db.workItem.update({ where: { id: epic.id }, data: patch })];
  });
  if (!retag || epics.length === 0) return ops;
  const tasks = editable(
    await db.workItem.findMany({
      where: { AND: [readableWorkItemWhere(session), { parentId: { in: epics.map((e) => e.id) }, productId: ctx.project.productId }] },
      select: { id: true, ...owners },
    }),
  );
  if (tasks.length > 0) ops.push(db.workItem.updateMany({ where: { id: { in: tasks.map((t) => t.id) } }, data: { productId } }));
  return ops;
}

/**
 * Xoá dự án — OGS-374: XOÁ MỀM cho mọi người đang có quyền xoá (ai được xoá giữ như cũ): ghi deletedAt + deletedById, giữ mã PRJ, chỉ tiêu,
 * liên kết Epic, người tham gia… CHỈ ẩn dự án (và phần con của chính dự án): Epic + việc vẫn hiện, vẫn tính số liệu; chỗ chọn / nhóm / lọc
 * theo dự án bỏ dự án đã xoá (src/lib/soft-delete-model.ts). CEO V6.3 khôi phục ở trang Đã xoá → việc thuộc lại dự án như cũ. Ghi 1 dòng
 * audit_log "project.delete". Nhóm chat của dự án giữ nguyên; chụp lại tên dự án để kênh vẫn nằm trong nhóm mang tên dự án đó (OGS-37).
 */
export async function deleteProject(input: { id: string }): Promise<void> {
  const session = await requireAuth();
  const { id } = parseInput(z.strictObject({ id: idSchema }), input);
  const ctx = await loadProject(session, id);
  if (!canDeleteProject(ctx)) throw new ActionError(ctx.access.canDeleteOwn ? NO_DELETE : "Bạn không có quyền xoá dự án này");
  const [row, actor] = await Promise.all([
    db.spaceProject.findUnique({ where: { id: ctx.project.id }, select: { name: true, projectCode: true } }),
    db.user.findUnique({ where: { id: session.user.id }, select: { name: true } }),
  ]);
  await db.$transaction(async (tx) => {
    const res = await tx.spaceProject.updateMany({ where: { id: ctx.project.id, deletedAt: null }, data: { deletedAt: new Date(), deletedById: session.user.id } });
    if (res.count === 0) throw new ActionError(PROJECT_NOT_FOUND);
    if (row) await tx.chatChannel.updateMany({ where: { projectId: ctx.project.id }, data: { projectName: row.name.slice(0, 160) } });
    const entry = trashAuditEntry({
      action: "project.delete",
      actorId: session.user.id,
      actorName: actor?.name ?? null,
      id: ctx.project.id,
      code: row?.projectCode ?? null,
      title: row?.name ?? ctx.project.name,
      spaceId: ctx.project.spaceId,
    });
    await tx.auditLog.create({ data: { ...entry, before: entry.before as Prisma.InputJsonValue, after: entry.after as Prisma.InputJsonValue } });
  });
  changed(ctx.project.spaceId, true);
  revalidatePath("/chat", "layout");
  revalidatePath("/projects");
  revalidatePath(TRASH_HREF);
}

/**
 * Đổi mã dự án (OGS-115) — CHỈ Admin hệ thống và CEO V6.3 (OGS-374) (kiểm ở dòng đầu; người khác gọi thẳng bị từ chối). Mã mới PRJ + 3 chữ số (cho phép
 * PRJ000), không trùng dự án khác trong space; đổi mã + nâng bộ đếm PRJ (GREATEST, không lùi) + ghi nhật ký trong 1 transaction.
 * Liên kết (việc, nhóm việc, mục tiêu, lịch, chat) nối theo id dự án nên không đổi. Câu lỗi theo ngôn ngữ người dùng.
 */
export async function changeProjectCode(input: { projectId: string; newCode: string }): Promise<{ code: string }> {
  const session = await requireAuth();
  if (!isSystemAdmin(session) && !isCeoCaller(session)) throw new ActionError(await projectCodeErrorText({ reason: "forbidden" }));
  const { projectId, newCode } = parseInput(z.strictObject({ projectId: idSchema, newCode: z.string().max(40) }), input);
  let result;
  try {
    result = await db.$transaction((tx) => changeProjectCodeWith(prismaProjectCodeStore(tx), { projectId, newCode, userId: session.user.id }));
  } catch (err) {
    if (err instanceof ProjectCodeChangeError) throw new ActionError(await projectCodeErrorText(err));
    // Dự án khác vừa nhận đúng mã này cùng lúc — ràng buộc duy nhất (space, mã dự án) chặn.
    if (isPrismaCode(err, "P2002")) throw new ActionError(await projectCodeErrorText({ reason: "taken", values: { code: normalizeProjectCodeInput(newCode), name: "" } }));
    throw err;
  }
  changed(result.spaceId, true);
  return { code: result.newCode };
}

async function projectCodeErrorText(err: { reason: ProjectCodeErrorReason; values?: Record<string, string> }): Promise<string> {
  const t = await getTranslations("components.projects.projectCodeDialog.errors");
  if (err.reason === "taken" && !err.values?.name) return t("takenNow", { code: err.values?.code ?? "" });
  return t(err.reason, err.values ?? {});
}

// ---------- Nhóm việc (Epic) ----------

async function assertGroupRoom(projectId: string): Promise<void> {
  if ((await db.spaceProjectEpic.count({ where: { projectId } })) >= GROUPS_MAX) throw new ActionError(`Mỗi dự án tối đa ${GROUPS_MAX} epic`);
}

/** Gắn epic vào cuối danh sách nhóm — thứ tự tính NGAY trước khi ghi (2 lần thêm gần nhau không lấy trùng chỗ). */
async function appendGroup(projectId: string, workItemId: string, client: Prisma.TransactionClient | typeof db = db): Promise<void> {
  const last = await client.spaceProjectEpic.aggregate({ where: { projectId }, _max: { sortOrder: true } });
  await client.spaceProjectEpic.create({ data: { workItemId, projectId, sortOrder: (last._max.sortOrder ?? -1) + 1 } });
}

/**
 * OGS-374: Epic còn liên kết với dự án ĐÃ XOÁ MỀM (liên kết ẩn theo dự án — nhìn như chưa thuộc dự án nào) → gỡ liên kết cũ trước khi gắn vào
 * dự án khác (1 Epic chỉ thuộc 1 dự án — khoá duy nhất). Khôi phục dự án cũ sau đó thì Epic không còn trong dự án cũ.
 */
async function dropLinkToDeletedProject(client: Prisma.TransactionClient | typeof db, epicId: string): Promise<void> {
  await client.spaceProjectEpic.deleteMany({ where: { workItemId: epicId, project: { deletedAt: { not: null } } } });
}

const isPrismaCode = (err: unknown, code: string): boolean => err instanceof Prisma.PrismaClientKnownRequestError && err.code === code;

const groupSchema = z.strictObject({
  projectId: idSchema,
  title: z.string().trim().min(1, "Nhập tên nhóm").max(WORK_ITEM_TITLE_MAX, `Tên nhóm tối đa ${WORK_ITEM_TITLE_MAX} ký tự`),
  productId: idSchema.nullish(),
  assigneeId: idSchema.nullish(),
  startDate: ymdSchema.nullish(),
  endDate: ymdSchema.nullish(),
});

/**
 * Thêm nhóm = tạo Epic thường (tiêu đề đúng như người dùng gõ; sản phẩm mặc định = sản phẩm của dự án) qua createEpic — kiểm
 * quyền tạo / người được giao / ngày ở đó — rồi gắn cuối danh sách nhóm. Dùng cả ở danh sách lẫn Timeline của dự án.
 */
export async function addProjectGroup(input: AddProjectGroupInput): Promise<{ id: string }> {
  const session = await requireAuth();
  const data = parseInput(groupSchema, input);
  const { project } = await loadEditableProject(session, data.projectId);
  if (data.startDate && data.endDate && data.endDate < data.startDate) throw new ActionError("Ngày kết thúc phải từ ngày bắt đầu trở đi");
  const productId = data.productId === undefined ? project.productId : data.productId;
  await assertProduct(productId);
  await assertGroupRoom(project.id);
  const epic = await createEpic({
    title: data.title,
    productId: productId ?? undefined,
    assigneeId: data.assigneeId ?? undefined,
    startDate: data.startDate ?? undefined,
    endDate: data.endDate ?? undefined,
    spaceId: project.spaceId,
  });
  try {
    await appendGroup(project.id, epic.id);
  } catch (err) {
    // Dự án vừa bị xoá ở nơi khác (P2003) → epic đã tạo vẫn ở Backlog; báo rõ thay vì lỗi chung.
    if (isPrismaCode(err, "P2003")) throw new ActionError("Đã tạo epic nhưng dự án vừa bị xoá — epic vẫn ở Backlog");
    throw err;
  }
  changed(project.spaceId, true);
  return { id: epic.id };
}

const epicRefSchema = z.strictObject({ projectId: idSchema, epicId: idSchema });

/**
 * Gắn 1 Epic có sẵn (cùng space, chưa thuộc dự án nào) vào cuối danh sách nhóm. Người gắn phải SỬA được epic đó (gắn = đổi
 * cách nhóm epic của người khác).
 */
export async function linkProjectEpic(input: { projectId: string; epicId: string }): Promise<void> {
  const session = await requireAuth();
  const data = parseInput(epicRefSchema, input);
  const { project } = await loadEditableProject(session, data.projectId);
  const epic = await assertWorkItemAccess(session, data.epicId, "edit");
  if (epic.spaceId !== project.spaceId) throw new ActionError("Epic không thuộc space của dự án");
  const type = epic.typeId ? await db.workItemType.findUnique({ where: { id: epic.typeId }, select: { name: true } }) : null;
  if (type?.name !== EPIC_TYPE_NAME) throw new ActionError("Chỉ thêm được Epic làm nhóm việc");
  const existing = await db.spaceProjectEpic.findUnique({ where: { workItemId: epic.id }, select: { projectId: true } });
  if (existing) throw new ActionError(existing.projectId === project.id ? "Epic này đã có trong dự án" : "Epic này đã thuộc dự án khác");
  await assertGroupRoom(project.id);
  try {
    await dropLinkToDeletedProject(db, epic.id);
    await appendGroup(project.id, epic.id);
  } catch (err) {
    if (isPrismaCode(err, "P2002")) throw new ActionError("Epic này đã thuộc dự án khác");
    throw err;
  }
  await markBotLinkedEpic(epic.id, session.user.id);
  changed(project.spaceId);
}

/** Bot (route agent, kể cả bot ADMIN) gắn Epic người tạo vào dự án → việc PO đề xuất, chờ duyệt (không lách duyệt). Người gắn → giữ null. */
async function markBotLinkedEpic(epicId: string, actorId: string): Promise<void> {
  if (currentAgentUserId() === undefined) return;
  const { count } = await db.workItem.updateMany({ where: { id: epicId, planState: null }, data: { planState: "de-xuat" } });
  if (count > 0) await db.taskActivity.create({ data: planStateActivity(epicId, actorId, null, "de-xuat") });
}

/**
 * Bỏ nhóm khỏi dự án — Epic + việc vẫn ở Backlog. Epic + việc con PO đề xuất rời dự án theo luật chung (releaseFromProject: thôi là đề
 * xuất; việc chưa duyệt đang giao bot mà chưa ai làm → bỏ trống người làm, không tự chạy), có lịch sử. Cùng 1 transaction.
 */
export async function unlinkProjectEpic(input: { projectId: string; epicId: string }): Promise<void> {
  const session = await requireAuth();
  const data = parseInput(epicRefSchema, input);
  const { project } = await loadEditableProject(session, data.projectId);
  await db.$transaction(async (tx) => {
    const { count } = await tx.spaceProjectEpic.deleteMany({ where: { workItemId: data.epicId, projectId: project.id } });
    if (count === 0) throw new ActionError(GROUP_NOT_IN_PROJECT);
    await releaseFromProject(tx, { OR: [{ id: data.epicId }, { parentId: data.epicId }] }, session.user.id);
    // EXC-1791: chỉ tiêu của Epic mất theo liên kết (cascade); Story / Task con bỏ chỉ tiêu của dự án cũ.
    await dropChildTargetsOutside(tx, data.epicId, null);
  });
  // Người làm / trạng thái duyệt của việc đổi → Backlog / Timeline của space.
  changed(project.spaceId, true);
}

const NO_EDIT_EPIC_PROJECT = "Bạn chưa được cấp quyền sửa dự án này — nhờ PIC hoặc Owner space cấp";

/** Dự án đổi được từ khung chi tiết Epic: như loadEditableProject nhưng câu báo có hướng dẫn (spec EXC-1791 mục 7). */
async function loadEpicProject(session: AuthzSession, id: string): Promise<ProjectContext> {
  const ctx = await loadProject(session, id);
  if (!canEditProject(ctx)) throw new ActionError(NO_EDIT_EPIC_PROJECT);
  return ctx;
}

const epicProjectSchema = z.strictObject({ epicId: idSchema, projectId: idSchema.nullable() });

/**
 * Ô Dự án trong khung chi tiết Epic (EXC-1791): gắn / đổi / bỏ dự án của 1 Epic. Cùng luật với linkProjectEpic + unlinkProjectEpic: sửa
 * được Epic VÀ sửa được cả dự án cũ lẫn dự án mới, dự án mới cùng space và còn chỗ. Kiểm hết TRƯỚC khi ghi → lỗi thì dữ liệu không đổi.
 * Rời dự án cũ theo luật chung (releaseFromProject); chỉ tiêu của dự án cũ mất ở Epic (cascade theo liên kết) và ở Story / Task con.
 * Một transaction.
 */
export async function setEpicProject(input: { epicId: string; projectId: string | null }): Promise<void> {
  const session = await requireAuth();
  const data = parseInput(epicProjectSchema, input);
  const epic = await assertWorkItemAccess(session, data.epicId, "edit");
  const type = epic.typeId ? await db.workItemType.findUnique({ where: { id: epic.typeId }, select: { name: true } }) : null;
  if (type?.name !== EPIC_TYPE_NAME) throw new ActionError("Chỉ Epic mới chọn được dự án — Story / Task theo dự án của Epic cha");
  const existing = await db.spaceProjectEpic.findUnique({ where: { workItemId: epic.id }, select: { projectId: true } });
  const fromId = existing?.projectId ?? null;
  if (fromId === data.projectId) return;
  const [from, to] = await Promise.all([
    fromId ? loadEpicProject(session, fromId) : null,
    data.projectId ? loadEpicProject(session, data.projectId) : null,
  ]);
  if (to) {
    if (to.project.spaceId !== epic.spaceId) throw new ActionError("Dự án không thuộc space của Epic");
    await assertGroupRoom(to.project.id);
  }
  try {
    await db.$transaction(async (tx) => {
      if (from) {
        const { count } = await tx.spaceProjectEpic.deleteMany({ where: { workItemId: epic.id, projectId: from.project.id } });
        if (count === 0) throw new ActionError("Epic vừa được đổi dự án ở nơi khác — tải lại trang rồi chọn lại");
        await releaseFromProject(tx, { OR: [{ id: epic.id }, { parentId: epic.id }] }, session.user.id);
      }
      await dropChildTargetsOutside(tx, epic.id, to?.project.id ?? null);
      if (to) {
        await dropLinkToDeletedProject(tx, epic.id);
        await appendGroup(to.project.id, epic.id, tx);
      }
    });
  } catch (err) {
    if (isPrismaCode(err, "P2002")) throw new ActionError("Epic vừa được gắn vào dự án khác — tải lại trang rồi chọn lại");
    if (isPrismaCode(err, "P2003")) throw new ActionError("Dự án vừa bị xoá — tải lại trang rồi chọn lại");
    throw err;
  }
  if (to) await markBotLinkedEpic(epic.id, session.user.id);
  // fromId !== projectId nên luôn có ít nhất 1 dự án (cùng space với Epic).
  const spaceId = (to ?? from)?.project.spaceId;
  if (spaceId) changed(spaceId, true);
}

/**
 * Đổi thứ tự nhóm: đổi chỗ với nhóm kề trên / dưới mà người xem THẤY (nhóm bị ẩn theo security level giữ nguyên chỗ). Đã ở
 * đầu / cuối → không làm gì.
 */
export async function moveProjectGroup(input: { projectId: string; epicId: string; direction: "up" | "down" }): Promise<void> {
  const session = await requireAuth();
  const data = parseInput(z.strictObject({ projectId: idSchema, epicId: idSchema, direction: z.enum(["up", "down"]) }), input);
  const { project } = await loadEditableProject(session, data.projectId);
  const links = await db.spaceProjectEpic.findMany({ where: { projectId: project.id }, select: { workItemId: true, sortOrder: true }, orderBy: [...GROUP_ORDER] });
  const all = links.map((l) => l.workItemId);
  if (!all.includes(data.epicId)) throw new ActionError(GROUP_NOT_IN_PROJECT);
  const visible = await visibleIds(session, all);
  const moved = moveInOrder(all.filter((id) => visible.has(id)), data.epicId, data.direction);
  if (!moved) return;
  let next = 0;
  const order = all.map((id) => (visible.has(id) ? moved[next++] : id));
  await db.$transaction(
    order.flatMap((workItemId, sortOrder) =>
      links[sortOrder].workItemId === workItemId && links[sortOrder].sortOrder === sortOrder
        ? []
        : [db.spaceProjectEpic.update({ where: { workItemId }, data: { sortOrder } })],
    ),
  );
  changed(project.spaceId);
}

// ---------- Việc ----------

const taskSchema = z.strictObject({
  projectId: idSchema,
  epicId: idSchema,
  title: z.string().trim().min(1, "Nhập tên việc").max(WORK_ITEM_TITLE_MAX, `Tên việc tối đa ${WORK_ITEM_TITLE_MAX} ký tự`),
  typeId: idSchema.nullish(),
  assigneeId: idSchema.nullish(),
  deadline: ymdSchema.nullish(),
  // OGS-84 — mục "Thêm thông tin" như hộp Tạo nhanh; createWorkItem kiểm giá trị (trạng thái + PIC / lý do, link, thành viên).
  ...quickCreateExtraShape,
  // OGS-335 — ô Lặp lại (khối của form "+ Tạo nhanh"); luật: normalizeRecurrence, lưu cùng giao dịch tạo việc (saveTaskRecurrence).
  recurrence: recurrenceInputSchema.optional(),
  remindBefore: z.enum(REMIND_BEFORE).optional(),
});

/** Thêm 1 việc (con trực tiếp của Epic nhóm, sản phẩm của dự án) qua createWorkItem — kiểm quyền tạo / người được giao ở đó. */
export async function addProjectTask(input: AddProjectTaskInput): Promise<{ id: string }> {
  const session = await requireAuth();
  const data = parseInput(taskSchema, input);
  const { project } = await loadEditableProject(session, data.projectId);
  const link = await db.spaceProjectEpic.findUnique({ where: { workItemId: data.epicId }, select: { projectId: true } });
  if (link?.projectId !== project.id) throw new ActionError(GROUP_NOT_IN_PROJECT);
  const isEpic = await db.workItem.count({ where: { id: data.epicId, workItemType: { name: EPIC_TYPE_NAME } } });
  if (isEpic === 0) throw new ActionError("Mục này không còn là epic — không thêm việc được");
  const types = await db.workItemType.findMany({ where: { spaceId: project.spaceId }, select: { id: true, name: true }, orderBy: { sortOrder: "asc" } });
  let typeId = defaultTaskTypeId(types);
  if (data.typeId) {
    const picked = types.find((t) => t.id === data.typeId);
    if (!picked || picked.name === EPIC_TYPE_NAME || NON_TASK_TYPE_NAMES.includes(picked.name)) throw new ActionError("Loại việc không hợp lệ");
    typeId = picked.id;
  }
  // OGS-335: có lặp → việc gốc luôn có hạn (ngày đã chọn / hôm nay, 17:00) để hiện ở ô ngày trên Lịch tuần ngay từ lần tạo.
  const repeating = !!data.recurrence && data.recurrence.kind !== "none";
  const due = repeating ? recurringStartDue(data.deadline, vnToday()) : null;
  const normalized = due ? normalizeRecurrence(data.recurrence, due.deadline) : null;
  if (normalized && !normalized.ok) throw new ActionError(normalized.error);
  const rule = normalized?.ok ? normalized.rule : null;
  const remindBefore: RemindBefore = data.remindBefore ?? "none";
  const remindAuto = rule && !data.remindAt && remindBefore !== "none" && due ? remindAtOf(remindBefore, { deadlineAt: due.deadlineAt, deadline: due.deadline }) : null;
  const fields = {
    title: data.title,
    spaceId: project.spaceId,
    parentId: data.epicId,
    typeId: typeId ?? undefined,
    assigneeId: data.assigneeId ?? undefined,
    ...(due ? { deadline: due.deadline, deadlineAt: due.deadlineAt } : { deadline: data.deadline ?? undefined }),
    productId: project.productId ?? undefined,
    status: data.status,
    priority: data.priority,
    estimate: data.estimate,
    collaboratorIds: data.collaboratorIds,
    freelancerIds: data.freelancerIds,
    reviewerId: data.reviewerId,
    inputLinks: data.inputLinks,
    resultLinks: data.resultLinks,
    blockedReason: data.blockedReason,
    remindUserIds: remindAuto && !data.remindUserIds?.length ? [data.assigneeId || session.user.id] : data.remindUserIds,
    remindAt: data.remindAt || remindAuto?.toISOString() || undefined,
  };
  if (!rule) {
    const item = await createWorkItem(fields);
    changed(project.spaceId, true);
    return { id: item.id };
  }
  // Như createWorkItem (kiểm quyền → ghi → thông báo) + lưu quy tắc lặp trong cùng giao dịch ghi việc.
  const plan = await planWorkItemCreate(session, fields);
  const item = await db.$transaction(async (tx) => {
    const written = await writeWorkItem(tx, plan);
    await saveTaskRecurrence(tx, written, rule, remindBefore);
    return written;
  });
  await finishWorkItemCreate(plan, item);
  changed(project.spaceId, true);
  return { id: item.id };
}

// ---------- Chỉ tiêu ----------

const targetsSchema = z.strictObject({
  projectId: idSchema,
  baseIds: targetBaseIdsSchema,
  targets: targetRowsSchema,
});

/**
 * Thay cả bộ chỉ tiêu: có id = sửa (giữ số thực tế), không id = thêm, dòng cũ không gửi lên = xoá — chỉ xoá dòng có trong
 * `baseIds` (các dòng hộp sửa đã nạp lúc mở), nên chỉ tiêu người khác vừa thêm trong lúc đó không mất. Phần ghi dùng chung với API agent.
 */
export async function saveProjectTargets(input: { projectId: string; targets: ProjectTargetInput[]; baseIds?: string[] }): Promise<void> {
  const session = await requireAuth();
  const data = parseInput(targetsSchema, input);
  const { project } = await loadEditableProject(session, data.projectId);
  await applyProjectTargets({ projectId: project.id, targets: data.targets, baseIds: data.baseIds, updatedById: session.user.id });
  changed(project.spaceId);
}

const actualSchema = z.strictObject({
  projectId: idSchema,
  targetId: idSchema,
  actual: z.number({ error: "Số thực tế phải là số" }).min(0, "Số thực tế không âm").max(NUMBER_MAX, "Số quá lớn").nullable(),
});

/** Nhập số thực tế của 1 chỉ tiêu (null = xoá số đã nhập). */
export async function setProjectTargetActual(input: { projectId: string; targetId: string; actual: number | null }): Promise<void> {
  const session = await requireAuth();
  const data = parseInput(actualSchema, input);
  const { project } = await loadEditableProject(session, data.projectId);
  const { count } = await db.spaceProjectTarget.updateMany({
    where: { id: data.targetId, projectId: project.id },
    data: { actual: data.actual, updatedById: session.user.id },
  });
  if (count === 0) throw new ActionError("Chỉ tiêu không tồn tại hoặc đã bị xoá");
  changed(project.spaceId);
  revalidatePath(`/spaces/${project.spaceId}/timeline`); // khối Mục tiêu trên tab Timeline
}
