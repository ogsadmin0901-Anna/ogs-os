"use server";

import { customerViewWhere, withMinimalCustomerContext } from "@/lib/tasks/work-view-model";
import { closePipelineOnDone, closePipelinesOnDone } from "@/lib/agent/close-on-done";
import { syncFeedbackThreadForWorkItems } from "@/lib/feedback-thread";
import { STAGE_SELECT, stageOfRow } from "@/lib/work-stage-select";
import { revalidatePath } from "next/cache";
import type { Prisma, WorkItemIntake, WorkItemStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { parentCloseOffer } from "@/lib/parent-close";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { canViewGoalsUser } from "@/lib/goal-access";
import { assertResolveGate, BUG_TYPE_NAME_FILTER } from "@/lib/bug-rules";
import { ActionError } from "@/lib/action-error";
import { TASK_REVIEW_MSG } from "@/lib/task-review-model";
import { normalizeWorkItemTitle } from "@/lib/work-item-title";
import {
  assertId,
  assertIdArray,
  assertOptionalId,
  assertOptionalSameSpaceFk,
  assertOptionalSpaceMemberUser,
  assertFinTaskWritable,
  assertOwnedBulkAccess,
  assertSameSpaceFk,
  assertSubtaskAccess,
  assertWorkItemAccess,
  canAccessSpace,
  isId,
  isOwnedBy,
  listReadableSpaceIds,
  loadVisibleWorkItem,
  readableWorkItemWhere,
  WORK_ITEM_NOT_FOUND,
  type AccessibleWorkItem,
} from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";
import {
  bulkStatusSchema,
  hrFinDecisionSchema,
  createSubtaskSchema,
  kanbanMoveSchema,
  moveLossReasonSchema,
  specHtmlSchema,
  updateSubtaskSchema,
  updateWorkItemSchema,
  wonProjectSchema,
  type UpdateWorkItemInput,
} from "@/lib/validations/work-item";
import { deliveryWriteBlocker, IN_DELIVERY, type DeliveryPatch } from "@/lib/intake";
import {
  assertProductId,
  finishWorkItemCreate,
  nextTaskNumber,
  planWorkItemCreate,
  typeNameOf,
  withoutIntakeFields,
  writeWorkItem,
  type CreateWorkItemData,
} from "@/lib/work-item-create";
import { assertInDelivery, rethrowIntakeConflict } from "@/lib/intake-guard";
import { assertApprovalOwnershipChange } from "@/lib/agent/code-review";
import { logSubtaskChanges } from "@/lib/subtask-activity";
import { managerForCreate, managerForUpdate } from "@/lib/work-item-manager";
import { RISK_FLAG_FIELD, RISK_FLAG_TYPE_DENIED, RISK_NOTE_FIELD, riskFlagHistoryValue, riskFlagPatch, usesRiskFlag, type RiskFlagWrite } from "@/lib/work-item-risk-model";
import { currentAgentUserId } from "@/lib/agent/context";
import { isSystemAdmin } from "@/lib/permissions";
import { assertNoNewAgents, getAgentUserIds } from "@/lib/system-users-server";
import { assertFreelancerIds, freelancerViewsOf } from "@/lib/freelancers/freelancer-server";
import { syncLeadMilestones } from "@/lib/crm/lead-stage";
import { assertDealLossReason, dealUpdatePatch, isDealType, planWonDealProject, runWonDealProject } from "@/lib/crm/deal-server";
import { cleanText } from "@/lib/crm/deal-model";
import { deadlineWrite, formatDeadlineFull } from "@/lib/crm/customer-work-model";
import { approvingEditFields, planStateActivity, planStateOnParentChange, toPlanItemState, type PlanItemState } from "@/lib/projects/plan-item";
import { releaseFromProject } from "@/lib/projects/plan-leave";
import { dropItemTargetsOutside, projectIdOfEpic } from "@/lib/projects/work-item-targets";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { privateWriteError } from "@/lib/private-work-model";
import { isPrivacyAgentCaller } from "@/lib/private-work";
import { notifyTaskChange } from "@/lib/notifications/task-notify";
import { schedulePush } from "@/lib/google/os-push";
import { isSelf } from "@/lib/tasks/fin-creator-model";
import { isFinCreatorSpace } from "@/lib/tasks/fin-creator-server";
import {
  approveOnHumanEdit,
  finishEditApproval,
  isPendingPlanState,
  proposalsChangedBy,
  writeWithEditApproval,
  type EditApprovalOutcome,
} from "@/lib/projects/plan-edit-approve";
// Số id tối đa của 1 thao tác backlog (bulk / kéo thả / sắp xếp) — dùng chung với xoá nhiều việc.
import { BACKLOG_IDS_MAX } from "@/lib/backlog-limits";
import { assertSpaceMemberIds, assertStatusGate, statusGateErrorOf } from "@/lib/work-item-status-gate";
import { SUBTASK_STATUSES, isClosedStatus } from "@/lib/work-item-status";
import { nextBlockedReason, patchTouchesStatusGate } from "@/lib/work-item-status-model";
import { inTransaction, patchTouchesReminder, syncWorkReminders, syncWorkRemindersMany } from "@/lib/work-reminder";
import { staffVisibleWorkWhereFor } from "@/lib/work-kind/work-kind-server";
import {
  assertHrFinPeopleChange,
  assertNoAgentOnHrFin,
  hrFinFieldsData,
  isHrFinSpace,
  spaceTypeOf,
  type HrFinFieldsData,
} from "@/lib/hr-fin/hr-fin-server";
import { HR_FIN_MSG, isHrFinSpaceType, type HrFinDecision } from "@/lib/hr-fin/hr-fin-model";
import { KANBAN_MSG, kanbanMoveCheck, kanbanNeedsApproval } from "@/lib/my-work-v3-model";
import { isDirectApprovalMove, taskReviewLockErrorOf } from "@/lib/task-review-gate";
import { finishTaskDecision, prepareTaskDecision, recordDirectCeoApproval, undoTaskDecision, type TaskDecisionInput } from "@/lib/task-approval-server";
import { loadCreationSource } from "@/lib/work-item-source";

// Quyền: docs/AUTHZ.md. Mọi action kiểm quyền bằng @/lib/authz ngay sau requireAuth(), input client đi qua whitelist
// zod (@/lib/validations/work-item) — không spread input vào Prisma, mọi FK phải thuộc đúng space của item.

/** Số subtask tối đa trong 1 lần sắp xếp. */
const SUBTASK_REORDER_MAX = 500;
const SPRINT_COMPLETED = "Sprint đã hoàn thành — không chuyển việc vào được";

type Tx = Prisma.TransactionClient;

const BULK_ITEM_SELECT = {
  id: true,
  spaceId: true,
  reporterId: true,
  assigneeId: true,
  ownerId: true,
  backlogOrder: true,
  area: true,
} satisfies Prisma.WorkItemSelect;
type BulkItem = Prisma.WorkItemGetPayload<{ select: typeof BULK_ITEM_SELECT }>;

const REORDER_OTHERS_DENIED =
  "Bạn chỉ kéo đổi chỗ được việc của mình — đổi thứ tự việc của người khác cần quyền “Sửa việc của người khác”";

const ownersOf = (item: BulkItem) => [item.reporterId, item.assigneeId, item.ownerId];

/** Mọi id là item người gọi XEM được và cùng 1 space. spaceId null chỉ khi ADMIN thao tác item không thuộc space nào. */
async function loadBulkItems(session: AuthSession, ids: string[]): Promise<{ spaceId: string | null; items: BulkItem[] }> {
  const items = await db.workItem.findMany({
    where: { AND: [{ id: { in: ids } }, readableWorkItemWhere(session)] },
    select: BULK_ITEM_SELECT,
  });
  if (items.length !== ids.length) throw new ActionError(WORK_ITEM_NOT_FOUND);
  const spaceIds = [...new Set(items.map((item) => item.spaceId))];
  if (spaceIds.length !== 1) throw new ActionError("Các mục phải thuộc cùng một space");
  return { spaceId: spaceIds[0], items };
}

/**
 * Bulk (đổi trạng thái / chuyển sprint nhiều việc): mọi id xem được, cùng 1 space, và có "Sửa việc của người khác" HOẶC
 * mọi việc là của mình (tạo / được giao / phụ trách) + "Sửa việc của mình" — không thì OTHERS_ITEMS_DENIED.
 * Trả spaceId (null chỉ khi ADMIN thao tác item không thuộc space nào — readableWorkItemWhere, không cần kiểm thêm).
 */
async function assertCanEditIds(session: AuthSession, ids: string[]): Promise<string | null> {
  if (ids.length === 0) return null;
  const { spaceId, items } = await loadBulkItems(session, ids);
  // OGS-201: CEO chỉ xem / duyệt việc FIN — đổi trạng thái / sprint hàng loạt cũng bị chặn.
  assertFinTaskWritable(session, items.map((item) => item.area));
  if (spaceId) await assertOwnedBulkAccess(session, spaceId, "issue.edit", items.map(ownersOf));
  return spaceId;
}

/** Việc của người khác trong `orderedIds` vẫn theo đúng thứ tự cũ (backlogOrder không giảm) → chỉ việc của mình đổi chỗ. */
function othersKeepOrder(userId: string, orderedIds: string[], byId: ReadonlyMap<string, BulkItem>): boolean {
  let last = Number.NEGATIVE_INFINITY;
  for (const id of orderedIds) {
    const item = byId.get(id);
    if (!item || isOwnedBy(userId, ...ownersOf(item))) continue;
    if (item.backlogOrder < last) return false;
    last = item.backlogOrder;
  }
  return true;
}

/**
 * Kéo thả xếp hạng (ghi lại backlogOrder 0..n-1 cho CẢ danh sách `orderedIds`) + chuyển `moveIds` sang sprint khác.
 * Mọi id xem được, cùng 1 space. Việc được chuyển: như assertCanEditIds (từng việc). Thứ tự: có "Sửa việc của người
 * khác" → tuỳ ý; chỉ có "của mình" → việc của người khác phải giữ nguyên thứ tự tương đối (chỉ việc của mình đổi chỗ),
 * không thì REORDER_OTHERS_DENIED.
 */
async function assertCanReorder(session: AuthSession, orderedIds: string[], moveIds: string[] = []): Promise<string | null> {
  const ids = [...new Set([...moveIds, ...orderedIds])];
  if (ids.length === 0) return null;
  const { spaceId, items } = await loadBulkItems(session, ids);
  if (!spaceId) return null;
  assertFinTaskWritable(session, items.map((item) => item.area));
  const moving = new Set(moveIds);
  await assertOwnedBulkAccess(session, spaceId, "issue.edit", items.filter((item) => moving.has(item.id)).map(ownersOf));
  if (await canAccessSpace(session, spaceId, "issue.edit")) return spaceId;
  const byId = new Map(items.map((item) => [item.id, item]));
  if (!othersKeepOrder(session.user.id, orderedIds, byId)) throw new ActionError(REORDER_OTHERS_DENIED);
  return spaceId;
}

/** Sprint đích của thao tác chuyển việc: cùng space, chưa hoàn thành. */
async function assertOpenSprint(spaceId: string | null, sprintId: string): Promise<string> {
  const id = await assertSameSpaceFk(spaceId, "sprint", sprintId);
  const sprint = await db.sprint.findUnique({ where: { id }, select: { status: true } });
  if (sprint?.status === "COMPLETED") throw new ActionError(SPRINT_COMPLETED);
  return id;
}

/**
 * Luật Discovery của 1 lần updateWorkItem: item chưa ACCEPTED không được xếp sprint / gắn version / rời TO DO / đổi sang
 * loại không ở Discovery được → ActionError. Trả true khi patch ghi các trường đó (item ACCEPTED): câu UPDATE phải kèm
 * IN_DELIVERY để không ghi lên item vừa bị "Đưa về Discovery" cùng lúc.
 */
async function assertDeliveryPatch(current: { intake: WorkItemIntake }, patch: UpdateWorkItemInput): Promise<boolean> {
  const delivery: DeliveryPatch = { sprintId: patch.sprintId, releaseId: patch.releaseId, status: patch.status, typeId: patch.typeId };
  const nextType = patch.typeId
    ? await db.workItemType.findUnique({ where: { id: patch.typeId }, select: { name: true } })
    : null;
  const blocker = deliveryWriteBlocker(current, delivery, nextType?.name);
  if (blocker) throw new ActionError(blocker);
  return deliveryWriteBlocker({ intake: "PROPOSED" }, delivery, nextType?.name) !== null;
}

export async function getWorkItems(filters?: {
  status?: string;
  parentId?: string;
  spaceId?: string;
  sprintId?: string | null;
  excludeEpics?: boolean;
  /** Gồm cả việc PO đề xuất chưa duyệt (chỉ trang dự án — nơi duyệt). Mặc định ẩn. */
  includeProposals?: boolean;
  /**
   * OGS-118: danh sách việc (Backlog / Bảng / Timeline) — nhân viên không phải Admin không nhận việc của agent, trừ việc họ là Người
   * phụ trách / người duyệt (src/lib/work-kind). Mặc định không lọc (trang dự án, báo cáo… giữ như cũ).
   */
  staffAgentFilter?: boolean;
}) {
  const session = await requireAuth();
  // Xem được = security level + thành viên space (ADMIN: mọi space). Người ngoài space không thấy gì.
  // Chỉ việc đã quyết định làm (Backlog / Pipeline / Releases / Timeline / Reports) — đề xuất nằm ở tab Discovery. Việc PO đề xuất chưa
  // duyệt (chờ duyệt / cần sửa / đã bỏ) không phải việc thật → ẩn, trừ trang dự án (lib/projects/plan-visibility.ts).
  const and: Prisma.WorkItemWhereInput[] = [readableWorkItemWhere(session), IN_DELIVERY];
  if (filters?.includeProposals !== true) and.push(visibleWorkWhere());
  if (filters?.spaceId !== undefined) {
    if (!(await canAccessSpace(session, filters.spaceId))) return [];
    and.push({ spaceId: filters.spaceId });
  }
  if (filters?.status) and.push({ status: parseInput(bulkStatusSchema, filters.status) });
  if (filters?.parentId) and.push({ parentId: assertId(filters.parentId, "parentId") });
  const sprintId = assertOptionalId(filters?.sprintId, "sprintId"); // null = chưa vào sprint nào (backlog)
  if (sprintId !== undefined) and.push({ sprintId });
  if (filters?.excludeEpics) and.push({ workItemType: { isNot: { name: "Epic" } } });
  if (filters?.staffAgentFilter) and.push(await staffVisibleWorkWhereFor(session));

  const rows = await db.workItem.findMany({
    where: { AND: and },
    include: {
      // Giai đoạn (Chờ duyệt / Chờ phát hành…) tính từ nhãn ai:* + lần gộp — lib/work-stage-model.ts; bỏ khỏi kết quả sau khi tính.
      ...STAGE_SELECT,
      // product của epic cha = sản phẩm "thực" của Task/Story (bộ lọc Sản phẩm của Backlog).
      parent: { select: { id: true, title: true, product: { select: { id: true, name: true } } } },
      assignee: { select: { id: true, name: true, avatarUrl: true } },
      manager: { select: { id: true, name: true, avatarUrl: true } },
      release: { select: { id: true, name: true } },
      workItemType: { select: { id: true, name: true, icon: true, color: true } },
      stage: { select: { id: true, name: true, color: true, phase: true } },
      customer: { select: { id: true, name: true, company: true } },
      product: { select: { id: true, name: true } },
      goal: { select: { id: true, title: true } },
      _count: { select: { subtasks: true } },
      subtasks: {
        include: {
          assignee: { select: { id: true, name: true, avatarUrl: true } },
          reporter: { select: { id: true, name: true, avatarUrl: true } },
          manager: { select: { id: true, name: true, avatarUrl: true } },
        },
        orderBy: [{ order: "asc" }, { createdAt: "asc" }],
      },
    },
    orderBy: { backlogOrder: "asc" },
  });
  // OGS-267: goal của epic chỉ CEO thấy — người khác không nhận tên goal.
  const canViewGoals = await canViewGoalsUser(session.user.id);
  // `workStage` (không phải `stage` — tên đó là bước pipeline CRM của deal).
  return rows.map(({ labels, merges, ...row }) => ({
    ...row,
    goal: canViewGoals ? row.goal : null,
    workStage: stageOfRow({ status: row.status, labels, merges }),
  }));
}

/**
 * Người xem mở được hồ sơ MỌI khách của việc không (khách của Deal + khách gắn). false → panel chỉ hiện tên khách + Nhãn dạng chữ
 * thường, không link, ẩn khối Deal (OGS-174 mục 7). Việc không có khách → true.
 */
async function customerOpenableOf(session: AuthSession, workItemId: string, customerId: string | null): Promise<boolean> {
  if (session.user.workScope.kind === "all") return true;
  const links = await db.crmCustomerWorkItem.findMany({ where: { workItemId }, select: { customerId: true } });
  const ids = [...new Set([...(customerId ? [customerId] : []), ...links.map((l) => l.customerId)])];
  if (ids.length === 0) return true;
  const openable = await db.crmCustomer.count({ where: { AND: [{ id: { in: ids } }, customerViewWhere(session.user.workScope)] } });
  return openable === ids.length;
}

/** Work item đầy đủ cho panel / trang chi tiết. Không có hoặc không xem được → null (cùng 1 kết quả). */
export async function getWorkItem(id: string) {
  const session = await requireAuth();
  if (!isId(id)) return null;
  const readable = readableWorkItemWhere(session);
  // Bug / test case (link, test case gắn kèm): chỉ của space người xem đọc được, hoặc không thuộc space nào.
  const readableSpaces = await listReadableSpaceIds(session);
  const qms = readableSpaces === "ALL" ? {} : { OR: [{ spaceId: null }, { spaceId: { in: readableSpaces } }] };
  const item = await db.workItem.findFirst({
    where: { AND: [{ id }, readable] },
    include: {
      parent: { select: { id: true, title: true, taskNumber: true, taskCode: true, workItemType: { select: { name: true, color: true } }, product: { select: { id: true, name: true } } } },
      // Item con / link: chỉ những item người xem cũng xem được (security level + thành viên space).
      // Item con (tiến độ epic): chỉ việc đã quyết định làm — đề xuất đếm riêng ở tab Discovery.
      children: {
        where: { AND: [readable, IN_DELIVERY] },
        select: { id: true, title: true, status: true, priority: true, points: true, taskNumber: true, taskCode: true,
          assignee: { select: { id: true, name: true, avatarUrl: true } },
          workItemType: { select: { id: true, name: true, icon: true, color: true } } },
        orderBy: { backlogOrder: "asc" },
      },
      goal: { select: { id: true, title: true } },
      assignee: { select: { id: true, name: true, avatarUrl: true } },
      reporter: { select: { id: true, name: true, avatarUrl: true } },
      manager: { select: { id: true, name: true, avatarUrl: true } },
      // OGS-311: người trong OS đang được chờ (tên hiện tại; bị xoá → dùng tên đã lưu waitingForName).
      waitingForUser: { select: { id: true, name: true } },
      sprint: { select: { id: true, name: true } },
      release: { select: { id: true, name: true } },
      workItemType: { select: { id: true, name: true, icon: true, color: true } },
      linkedBug: { select: { id: true, status: true, severity: true, environment: true } },
      stage: { select: { id: true, name: true, color: true, phase: true } },
      customer: { select: { id: true, name: true, company: true } },
      affectsVersion: { select: { id: true, name: true } },
      activities: {
        include: { user: { select: { id: true, name: true, avatarUrl: true } } },
        orderBy: { createdAt: "desc" },
        take: 50,
      },
      subtasks: {
        include: {
          assignee: { select: { id: true, name: true, avatarUrl: true } },
          reporter: { select: { id: true, name: true, avatarUrl: true } },
          manager: { select: { id: true, name: true, avatarUrl: true } },
        },
        orderBy: [{ order: "asc" }, { createdAt: "asc" }],
      },
      testCases: {
        where: qms,
        select: { id: true, tcNumber: true, title: true, status: true, product: { select: { name: true } } },
        orderBy: { title: "asc" },
      },
      labels: { select: { id: true, name: true, color: true } },
      linksFrom: {
        where: {
          AND: [
            { OR: [{ targetWorkItemId: null }, { targetWorkItem: readable }] },
            { OR: [{ targetBugId: null }, { targetBug: qms }] },
            { OR: [{ targetTestCaseId: null }, { targetTestCase: qms }] },
          ],
        },
        include: {
          targetWorkItem: { select: { id: true, title: true, status: true, taskNumber: true, taskCode: true, workItemType: { select: { name: true, color: true } }, space: { select: { id: true, name: true, key: true } } } },
          targetBug: { select: { id: true, title: true, status: true, severity: true, space: { select: { id: true, name: true } } } },
          targetTestCase: { select: { id: true, title: true, status: true, space: { select: { id: true, name: true } } } },
        },
      },
      linksTo: {
        where: { source: readable },
        include: {
          source: { select: { id: true, title: true, status: true, taskNumber: true, taskCode: true, workItemType: { select: { name: true, color: true } }, space: { select: { id: true, name: true, key: true } } } },
        },
      },
      customFieldValues: {
        include: { customField: { select: { id: true, name: true, type: true, options: true } } },
      },
    },
  });
  if (!item) return null;
  // OGS-132: ngữ cảnh "form gọn" (Task của staff / space Clients) cho mọi màn mở panel — lib/work-item-compact-form-model.ts.
  const [space, agentIds, freelancers, collaborators, customerOpenable, canViewGoals, creationSource] = await Promise.all([
    item.spaceId ? db.space.findUnique({ where: { id: item.spaceId }, select: { type: true, key: true } }) : null,
    getAgentUserIds(),
    // OGS-145: freelancer làm Người phối hợp (kể cả đã ẩn — việc cũ vẫn hiện tên).
    freelancerViewsOf(item.freelancerIds, { userId: session.user.id, isAdmin: isSystemAdmin(session) }),
    // Người phối hợp hiện tại (tên / avatar) — ô chọn vẫn hiện người không còn trong danh sách chọn (vd Agent đã gán ở space không phải OGS).
    item.collaboratorIds.length
      ? db.user.findMany({ where: { id: { in: item.collaboratorIds } }, select: { id: true, name: true, avatarUrl: true } })
      : Promise.resolve([]),
    // OGS-174: việc của khách ngoài phạm vi (Staff được giao việc của khách team khác) → panel chỉ hiện ngữ cảnh tối thiểu.
    customerOpenableOf(session, item.id, item.customerId),
    // OGS-267: goal của epic (ô Goal + lịch sử đổi goal) chỉ CEO thấy.
    canViewGoalsUser(session.user.id),
    // OGS-348: dòng "Nguồn tạo" (người tạo trên OS / Claude / ChatGPT / Kết nối AI / Agent) ở cuối chi tiết việc.
    loadCreationSource(item),
  ]);
  const compactContext: WorkItemCompactContext = {
    spaceType: space?.type ?? null,
    spaceKey: space?.key ?? null,
    assigneeIsAgent: !!item.assignee && agentIds.has(item.assignee.id),
    agentUserIds: [...agentIds],
    viewerIsSystemAdmin: isSystemAdmin(session),
  };
  // OGS-175: chỉ người tạo thấy / đổi ô "Riêng tư" trên panel.
  const extra = { compactContext, freelancers, collaborators, customerOpenable, viewerIsCreator: item.reporterId === session.user.id, canViewGoals, creationSource };
  // OGS-267: không phải CEO → bỏ goal + dòng lịch sử đổi goal (tên goal) ngay ở máy chủ.
  const goalSafe = canViewGoals ? item : { ...item, goal: null, activities: item.activities.filter((a) => a.field !== "goal") };
  // OGS-174 mục 7: khách ngoài phạm vi → bỏ trường Deal / tài chính ngay ở máy chủ (không chỉ ẩn ở giao diện).
  const shown = customerOpenable ? goalSafe : withMinimalCustomerContext(goalSafe);
  if (!shown.parent) return { ...shown, ...extra };
  // Item cha bị security level ẩn với người xem → không lộ tiêu đề.
  const parentVisible = await db.workItem.count({ where: { AND: [{ id: shown.parent.id }, readable] } });
  return parentVisible > 0 ? { ...shown, ...extra } : { ...shown, parent: null, ...extra };
}

/** Ngữ cảnh form gọn của 1 việc (OGS-132): loại space, người làm hiện tại có phải agent, người xem có phải Admin hệ thống. */
export interface WorkItemCompactContext {
  spaceType: string | null;
  /** Mã space (OGS-152: Task ở space khác "OGS" luôn form gọn). */
  spaceKey: string | null;
  assigneeIsAgent: boolean;
  /** Id các bot AI (đổi người làm trên panel → biết ngay người mới có phải agent, kể cả màn không đánh dấu isAgent). */
  agentUserIds: string[];
  viewerIsSystemAdmin: boolean;
}

/** Epic đang gắn goal bị đổi sang loại khác Epic → trả goalId cần gỡ (goal chỉ gắn với Epic). */
async function goalToUnlinkOnTypeChange(
  current: { goalId: string | null; typeId: string | null },
  nextTypeId: string | null | undefined,
): Promise<string | null> {
  if (!current.goalId || nextTypeId === undefined || nextTypeId === current.typeId) return null;
  if (!nextTypeId) return current.goalId;
  const nextType = await db.workItemType.findUnique({ where: { id: nextTypeId }, select: { name: true } });
  return nextType?.name === EPIC_TYPE_NAME ? null : current.goalId;
}

async function logGoalUnlinked(workItemId: string, userId: string, goalId: string) {
  const goal = await db.goal.findUnique({ where: { id: goalId }, select: { title: true } });
  await db.taskActivity
    .create({ data: { workItemId, userId, field: "goal", oldValue: goal?.title?.slice(0, 500) ?? null, newValue: null } })
    .catch(() => {});
  revalidatePath("/goals");
  revalidatePath(`/goals/${goalId}`);
}

export async function createWorkItem(data: CreateWorkItemData) {
  const session = await requireAuth();
  // Kiểm (chỉ đọc) → ghi trong 1 transaction → automation / thông báo. Tách bước: src/lib/work-item-create.ts (OGS-65).
  const plan = await planWorkItemCreate(session, data);
  const item = await db.$transaction((tx) => writeWorkItem(tx, plan));
  await finishWorkItemCreate(plan, item);
  return item;
}

/** Dự án của Epic `parentId` (null = không có cha / cha không gắn dự án). */
const projectIdOfParent = projectIdOfEpic;

/** plan_state mới khi việc đổi cha (null = không đổi). Người gọi là bot = đang chạy trong route agent (kể cả bot ADMIN). */
async function planStateForMove(
  current: { parentId: string | null; planState: string | null; discoveryProjectId: string | null },
  nextParentId: string | null,
): Promise<{ from: PlanItemState | null; to: PlanItemState | null } | null> {
  if (nextParentId === current.parentId) return null;
  const [fromProjectId, toProjectId] = await Promise.all([projectIdOfParent(current.parentId), projectIdOfParent(nextParentId)]);
  const from = toPlanItemState(current.planState);
  const to = planStateOnParentChange({
    state: from,
    isBot: currentAgentUserId() !== undefined,
    fromProjectId,
    toProjectId,
    discoveryProjectId: current.discoveryProjectId,
  });
  return to === from ? null : { from, to };
}

/** plan_state cho việc bot tạo dưới `parentId`: de-xuat khi cha là Epic gắn dự án, còn lại null. */
/** Cột @db.Date → "YYYY-MM-DD" cho activity log (so sánh / hiển thị ổn định); giá trị khác → chuỗi. */
function activityValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value);
}

// deliveryDate = Mốc bàn giao của Epic (log đổi hạn mốc — OGS-66).
const TRACKED_FIELDS = ["status", "priority", "assigneeId", "reporterId", "managerId", "parentId", "sprintId", "estimate", "deadline", "deliveryDate", "points", "title", "stageId"] as const;

/** Patch đã whitelist → data Prisma: FK phải thuộc đúng space của item, người được giao / báo cáo là thành viên space. */
/**
 * Người làm mới của bản sửa: phải là thành viên space (người ngoài không xem được việc → báo lỗi, không lưu). OGS-235: người có nhóm Tài
 * chính sửa việc Finance mình tạo ở space HR & FIN mình không là thành viên → được giao lại cho chính mình.
 */
async function assigneeOfPatch(session: AuthSession, item: AccessibleWorkItem, assigneeId: unknown): Promise<string | null | undefined> {
  if (
    typeof assigneeId === "string" &&
    isSelf(session.user.id, assigneeId) &&
    item.reporterId === session.user.id &&
    item.area === "FINANCE" &&
    (await isFinCreatorSpace(session, item.spaceId))
  ) {
    return assigneeId;
  }
  return assertOptionalSpaceMemberUser(item.spaceId, assigneeId, "Người được giao");
}

async function workItemUpdateData(
  session: AuthSession,
  item: AccessibleWorkItem,
  patch: UpdateWorkItemInput,
): Promise<Prisma.WorkItemUncheckedUpdateInput> {
  const { spaceId } = item;
  if (patch.parentId && patch.parentId === item.id) throw new ActionError("Không thể đặt mục làm cha của chính nó");
  const [typeId, parentId, sprintId, releaseId, affectsVersionId, stageId, customerId, productId, assigneeId, reporterId, leadSourceId, leadById] =
    await Promise.all([
      assertOptionalSameSpaceFk(spaceId, "workItemType", patch.typeId),
      assertOptionalSameSpaceFk(spaceId, "workItem", patch.parentId, { visibleTo: session.user.id, label: "Item cha" }),
      assertOptionalSameSpaceFk(spaceId, "sprint", patch.sprintId),
      assertOptionalSameSpaceFk(spaceId, "release", patch.releaseId),
      assertOptionalSameSpaceFk(spaceId, "release", patch.affectsVersionId, { label: "Affects version" }),
      assertOptionalSameSpaceFk(spaceId, "crmPipelineStage", patch.stageId),
      assertOptionalSameSpaceFk(spaceId, "crmCustomer", patch.customerId),
      assertProductId(patch.productId),
      assigneeOfPatch(session, item, patch.assigneeId),
      assertOptionalSpaceMemberUser(spaceId, patch.reporterId, "Người báo cáo"),
      assertOptionalSameSpaceFk(spaceId, "crmLeadSource", patch.leadSourceId),
      assertOptionalSpaceMemberUser(spaceId, patch.leadById, "Người khai thác"),
    ]);
  const dealDates = await dealDatePatch(item.id, patch);
  // Deal (OGS-60): trường deal, luật Lost khi đổi stage, stageChangedAt, người phụ trách deal theo người được giao.
  const dealFields = await dealUpdatePatch(db, item.id, spaceId, patch, { stageId, assigneeId, typeId });
  const managerId = await managerOfPatch(session, item, patch, assigneeId);
  const riskFlag = await riskFlagData(item.id, patch);
  // Người phối hợp / freelancer đang có trên việc (OGS-145): Agent / freelancer đã ẩn gắn từ trước vẫn giữ được, chỉ chặn chọn mới.
  const people = patch.collaboratorIds !== undefined || patch.freelancerIds !== undefined
    ? await db.workItem.findUnique({ where: { id: item.id }, select: { collaboratorIds: true, freelancerIds: true } })
    : null;
  const [collaboratorIds, remindUserIds, reviewerId, freelancerIds] = await Promise.all([
    assertSpaceMemberIds(spaceId, patch.collaboratorIds, "Người phối hợp"),
    assertSpaceMemberIds(spaceId, patch.remindUserIds, "Người được nhắc"),
    assertOptionalSpaceMemberUser(spaceId, patch.reviewerId, "Người duyệt"),
    // undefined = không gửi → không ghi đè (lưu qua mobile / API agent giữ nguyên freelancer).
    assertFreelancerIds(patch.freelancerIds, people?.freelancerIds ?? []),
    // OGS-145: space không phải OGS → không chọn Agent MỚI làm Người làm / Người phối hợp.
    assertNoNewAgents(spaceId, [...(patch.collaboratorIds ?? []), assigneeId], [...(people?.collaboratorIds ?? []), item.assigneeId], session),
  ]);
  // OGS-148: việc HR & FIN không giao cho bot AI; Kỳ / Nhóm / Link tài liệu chỉ ở space HR & FIN (định dạng kiểm ở hrFinFieldsData).
  await assertNoAgentOnHrFin(spaceId, [assigneeId, reviewerId]);
  const hrFinFields = await hrFinPatchData(item.id, spaceId, patch);
  // Đổi giờ nhắc / người nhắc → nhắc lại theo giờ mới (lib/work-item-reminder.ts).
  const remindReset = patch.remindAt !== undefined || patch.remindUserIds !== undefined ? { remindSentAt: null } : {};
  // Liệt kê TƯỜNG MINH (patch đã qua whitelist zod; FK / người đã kiểm cùng space ở trên).
  return {
    title: patch.title === undefined ? undefined : normalizeWorkItemTitle(patch.title),
    description: patch.description, status: patch.status, priority: patch.priority, points: patch.points,
    estimate: patch.estimate, timeSpent: patch.timeSpent, timeRemaining: patch.timeRemaining,
    deadline: patch.deadline, startDate: patch.startDate, endDate: patch.endDate,
    typeId, parentId, sprintId, releaseId, affectsVersionId, assigneeId, reporterId, managerId, productId, stageId, customerId,
    atRisk: riskFlag?.atRisk, riskNote: riskFlag?.riskNote,
    dealValue: patch.dealValue, quantity: patch.quantity, currency: patch.currency, probability: patch.probability,
    paymentDate: patch.paymentDate, installDate: patch.installDate,
    profit: patch.profit, leadSourceId, leadById,
    referrerName: patch.referrerName === undefined ? undefined : patch.referrerName?.trim() || null,
    leadDate: patch.leadDate,
    ...dealDates,
    ...dealFields,
    severity: patch.severity, environment: patch.environment, stepsToReproduce: patch.stepsToReproduce,
    rootCause: patch.rootCause, solution: patch.solution, expectedSolveDate: patch.expectedSolveDate,
    // OGS-35 — blockedReason ghi ở updateWorkItem (phụ thuộc trạng thái sau khi lưu).
    collaboratorIds, freelancerIds, remindUserIds, reviewerId, ...remindReset,
    inputLinks: patch.inputLinks, resultLinks: patch.resultLinks, remindAt: patch.remindAt,
    epicOutput: patch.epicOutput === undefined ? undefined : patch.epicOutput?.trim() || null,
    deliveryDate: patch.deliveryDate,
    ...hrFinFields,
    isPrivate: patch.isPrivate,
  };
}

/** Trường HR & FIN của bản sửa (OGS-148) — chỉ đọc loại space / kỳ hiện tại khi bản sửa có đụng tới. */
async function hrFinPatchData(workItemId: string, spaceId: string | null, patch: UpdateWorkItemInput): Promise<HrFinFieldsData> {
  if (patch.periodType === undefined && patch.periodKey === undefined && patch.opsGroup === undefined && patch.docUrl === undefined) return {};
  const [spaceType, row] = await Promise.all([
    spaceTypeOf(spaceId),
    db.workItem.findUnique({ where: { id: workItemId }, select: { periodType: true, periodKey: true } }),
  ]);
  return hrFinFieldsData(spaceType, patch, row ?? undefined);
}

/**
 * Cờ rủi ro + mô tả (EXC-1553, EXC-1786) chỉ cho Story / Task — loại sau bản sửa (gửi kèm typeId → loại mới).
 * Gắn cờ / sửa mô tả bắt buộc mô tả 1–500 ký tự; gỡ cờ xoá mô tả (lib/work-item-risk-model.ts riskFlagPatch). null = không đụng cờ.
 */
async function riskFlagData(workItemId: string, patch: UpdateWorkItemInput): Promise<RiskFlagWrite | null> {
  if (patch.atRisk === undefined && patch.riskNote === undefined) return null;
  const row = await db.workItem.findUnique({ where: { id: workItemId }, select: { typeId: true, atRisk: true } });
  if (!row) throw new ActionError(WORK_ITEM_NOT_FOUND);
  if (!usesRiskFlag(await typeNameOf(patch.typeId ?? row.typeId))) throw new ActionError(RISK_FLAG_TYPE_DENIED);
  const result = riskFlagPatch(row, patch);
  if (!result.ok) throw new ActionError(result.error);
  return result.data;
}

/** Người phụ trách ghi kèm bản sửa (gửi → đã kiểm; người đổi PIC khi ô trống → tự điền; còn lại giữ nguyên). */
async function managerOfPatch(
  session: AuthSession,
  item: AccessibleWorkItem,
  patch: UpdateWorkItemInput,
  nextAssigneeId: string | null | undefined,
): Promise<string | null | undefined> {
  if (patch.managerId === undefined && nextAssigneeId === undefined) return undefined;
  const row = await db.workItem.findUnique({
    where: { id: item.id },
    select: { managerId: true, assigneeId: true, typeId: true },
  });
  if (!row) throw new ActionError(WORK_ITEM_NOT_FOUND);
  return managerForUpdate(session, {
    spaceId: item.spaceId,
    typeName: await typeNameOf(patch.typeId ?? row.typeId),
    current: { managerId: row.managerId, assigneeId: row.assigneeId },
    patchManager: patch.managerId,
    nextAssigneeId,
    approval: { item },
  });
}

/**
 * Ngày của Deal (T.10-03): Start Date thay "Ngày nhận lead" → sửa Start Date thì ghi đè leadDate (báo cáo lead / phễu /
 * KPI vẫn đọc leadDate). "Ngày cọc" = mốc Won → chỉ sửa được khi deal đang ở stage phase Won (rời Won thì hệ thống xoá).
 */
async function dealDatePatch(workItemId: string, patch: UpdateWorkItemInput): Promise<{ leadDate?: Date; wonAt?: Date }> {
  if (patch.startDate === undefined && patch.wonAt === undefined) return {};
  const row = await db.workItem.findUnique({
    where: { id: workItemId },
    select: { workItemType: { select: { name: true } }, stage: { select: { phase: true } } },
  });
  const isDeal = row?.workItemType?.name === "Deal";
  if (patch.wonAt !== undefined && !isDeal) throw new ActionError("Ngày cọc chỉ dùng cho Deal");
  const out: { leadDate?: Date; wonAt?: Date } = {};
  if (isDeal && patch.startDate) out.leadDate = patch.startDate;
  if (patch.wonAt !== undefined) {
    if (row?.stage?.phase !== "WON") throw new ActionError("Ngày cọc chỉ sửa được khi deal đã ở stage Won (đã cọc)");
    out.wonAt = patch.wonAt;
  }
  return out;
}

export async function updateWorkItem(id: string, data: Record<string, unknown>) {
  const session = await requireAuth();
  // Xem được (security level + thành viên space; item không thuộc space → chỉ ADMIN) + quyền sửa trong space.
  const target = await assertWorkItemAccess(session, id, "edit");
  return applyWorkItemUpdate(session, target, data);
}

/**
 * OGS-349 — Kanban của trang Công việc V3: kéo card / menu đổi trạng thái. Luật (lib/my-work-v3-model.ts kanbanMoveCheck — cùng luật với
 * giao diện, kiểm lại ở máy chủ để gọi thẳng cũng bị từ chối): việc cần duyệt (Người duyệt / HR & FIN / Người duyệt mốc, hoặc đang Chờ
 * duyệt) KHÔNG sang Hoàn thành từ đây — đi luồng Trình / Duyệt · vào Bị chặn bắt buộc lý do (luật trạng thái chung) · việc con chỉ 3 trạng
 * thái. Quyền + mọi luật khác: như sửa việc hiện nay (updateWorkItem / updateSubItem). Không đổi luồng duyệt.
 */
export async function moveKanbanTask(input: { kind: "item" | "subtask"; id: string; status: string; blockedReason?: string | null }) {
  const move = parseInput(kanbanMoveSchema, input);
  if (move.kind === "subtask") {
    if (!(SUBTASK_STATUSES as readonly string[]).includes(move.status)) throw new ActionError(KANBAN_MSG.subtaskStatus);
    const row = await updateSubItem(move.id, { status: move.status });
    return { status: row.status, parentReadyToClose: row.parentReadyToClose };
  }
  const session = await requireAuth();
  const target = await assertWorkItemAccess(session, move.id, "edit");
  const row = await db.workItem.findUnique({
    where: { id: target.id },
    select: { status: true, reviewerId: true, approverId: true, assigneeId: true, space: { select: { type: true } } },
  });
  if (!row) throw new ActionError(WORK_ITEM_NOT_FOUND);
  const agentIds = await getAgentUserIds();
  const needsApproval = kanbanNeedsApproval({
    status: row.status,
    reviewerId: row.reviewerId,
    approverId: row.approverId,
    hrFin: isHrFinSpaceType(row.space?.type),
    assigneeIsAgent: !!row.assigneeId && agentIds.has(row.assigneeId),
  });
  const check = kanbanMoveCheck({ kind: "item", status: row.status, needsApproval }, move.status);
  if (check.kind === "same") return { status: row.status, parentReadyToClose: null };
  if (check.kind === "denied") throw new ActionError(KANBAN_MSG.needsApproval);
  const patch: Record<string, unknown> = { status: move.status };
  if (move.status === "BLOCKED") patch.blockedReason = move.blockedReason?.trim() || null;
  const item = await applyWorkItemUpdate(session, target, patch);
  return { status: item.status, parentReadyToClose: null };
}

/**
 * Duyệt / Trả sửa của duyệt 2 cấp (OGS-153 → OGS-172, lib/task-approval-model.ts). Không đòi quyền sửa việc của space — người duyệt chỉ cần
 * xem được việc + được quyết ở cấp đang chờ (Người duyệt cấp 1 / CEO / Quản trị). prepareTaskDecision ghi dòng task_approvals trong khoá
 * của việc (người bấm sau cùng lúc → "Việc đã thay đổi, tải lại"). Manager duyệt cấp 1 → việc vẫn Chờ duyệt (chờ CEO); CEO duyệt → Hoàn
 * thành; Trả sửa → Đang làm. Đổi trạng thái qua cùng lõi với updateWorkItem (luật trạng thái, lịch sử, Bug liên kết, thông báo,
 * automation), chỉ ghi khi việc còn Chờ duyệt — lỗi thì bỏ dòng duyệt vừa ghi.
 */
export async function decideTaskReview(input: TaskDecisionInput): Promise<{ id: string; status: string; level: number }> {
  const session = await requireAuth();
  const prepared = await prepareTaskDecision(session, input);
  let status: string = prepared.row.status;
  if (prepared.toStatus !== "IN_REVIEW") {
    try {
      const item = await applyWorkItemUpdate(session, prepared.target, { status: prepared.toStatus }, { expectStatus: "IN_REVIEW", approvalRecorded: true });
      status = item.status;
    } catch (err) {
      await undoTaskDecision(prepared);
      throw err;
    }
  }
  await finishTaskDecision(session, prepared);
  return { id: prepared.row.id, status, level: prepared.level };
}

/**
 * Tab Phê duyệt của space HR & FIN (OGS-148 → OGS-172: việc HR & FIN trình thẳng CEO): Duyệt (→ Hoàn thành) / Trả lại (→ Đang làm, bắt
 * buộc lý do). Cùng luật duyệt 2 cấp với chi tiết việc (decideTaskReview) — chỉ CEO / Quản trị, người làm không tự duyệt.
 */
export async function decideHrFinApproval(id: string, decision: HrFinDecision, reason?: string | null) {
  const session = await requireAuth();
  const target = await assertWorkItemAccess(session, id, "read");
  const choice = parseInput(hrFinDecisionSchema, decision);
  if (!(await isHrFinSpace(target.spaceId))) throw new ActionError(HR_FIN_MSG.notHrFinSpace);
  return decideTaskReview({ workItemId: target.id, decision: choice === "approve" ? "approve" : "changes", reason });
}

/**
 * Lõi sửa việc (người gọi đã kiểm quyền trên `target`). KHÔNG export — file "use server" export là thành endpoint.
 * `expectStatus`: chỉ ghi khi việc còn đúng trạng thái này (đua với người khác → TASK_REVIEW_MSG.stale, không ghi đè).
 * `approvalRecorded`: nút Duyệt đã ghi dòng task_approvals — không ghi thêm dòng "CEO chuyển thẳng" (OGS-172).
 */
async function applyWorkItemUpdate(
  session: AuthSession,
  target: AccessibleWorkItem,
  data: Record<string, unknown>,
  opts: { expectStatus?: WorkItemStatus; approvalRecorded?: boolean } = {},
) {
  const patch = parseInput(updateWorkItemSchema, withoutIntakeFields(data));
  const updateData = await workItemUpdateData(session, target, patch);
  // Việc đang trong dây chuyền AI: người báo cáo / item cha quyết định ai duyệt code → chỉ người duyệt code hiện tại đổi được.
  await assertApprovalOwnershipChange(session, target, {
    reporterId: updateData.reporterId as string | null | undefined,
    parentId: updateData.parentId as string | null | undefined,
  });

  // Giá trị cũ cho activity log + intake (đọc SAU khi đã kiểm quyền).
  const current = await db.workItem.findUnique({
    where: { id: target.id },
    select: { intake: true, status: true, reviewerId: true, priority: true, assigneeId: true, reporterId: true, managerId: true, parentId: true, sprintId: true, estimate: true, deadline: true, deliveryDate: true, points: true, title: true, stageId: true, rootCause: true, solution: true, expectedSolveDate: true, planState: true, discoveryProjectId: true, description: true, typeId: true, atRisk: true, riskNote: true, blockedReason: true, resultLinks: true, deadlineAt: true, isPrivate: true },
  });
  if (!current) throw new ActionError(WORK_ITEM_NOT_FOUND);
  // OGS-175: Riêng tư — chỉ người tạo bật / tắt; việc Riêng tư chỉ giao cho người tạo (hoặc trống), không đổi người tạo.
  const privateError = privateWriteError({
    actorId: session.user.id,
    actorIsAgent: isPrivacyAgentCaller(),
    before: { isPrivate: current.isPrivate, reporterId: current.reporterId, assigneeId: current.assigneeId },
    after: {
      isPrivate: patch.isPrivate ?? current.isPrivate,
      reporterId: updateData.reporterId !== undefined ? (updateData.reporterId as string | null) : current.reporterId,
      assigneeId: updateData.assigneeId !== undefined ? (updateData.assigneeId as string | null) : current.assigneeId,
    },
  });
  if (privateError) throw new ActionError(privateError);
  // OGS-148: việc HR & FIN — không đổi người làm / người duyệt cùng lúc với duyệt; đang Chờ duyệt chỉ chủ space / Admin đổi người duyệt.
  await assertHrFinPeopleChange({
    spaceId: target.spaceId,
    actor: session,
    current,
    nextStatus: patch.status,
    nextAssigneeId: updateData.assigneeId as string | null | undefined,
    nextReviewerId: updateData.reviewerId as string | null | undefined,
  });
  if (opts.expectStatus && current.status !== opts.expectStatus) throw new ActionError(TASK_REVIEW_MSG.stale);
  // OGS-153 / OGS-172: việc của người đang Chờ duyệt → Hoàn thành chỉ CEO / Quản trị hoặc nút Duyệt (xét người làm ĐANG CÓ).
  if (patch.status !== undefined && patch.status !== current.status) {
    const lockError = await taskReviewLockErrorOf({ fromStatus: current.status, assigneeId: current.assigneeId, toStatus: patch.status, actor: session });
    if (lockError) throw new ActionError(lockError);
  }
  // OGS-35: lý do bị chặn theo trạng thái sau khi lưu + điều kiện trạng thái đích (PIC / lý do / minh chứng).
  const nextStatus = patch.status ?? current.status;
  const blockedReason = nextBlockedReason({ nextStatus, patchReason: patch.blockedReason, currentReason: current.blockedReason });
  if (blockedReason !== undefined) updateData.blockedReason = blockedReason;
  if (patchTouchesStatusGate(patch)) {
    await assertStatusGate({
      workItemId: target.id,
      status: nextStatus,
      assigneeId: updateData.assigneeId !== undefined ? (updateData.assigneeId as string | null) : current.assigneeId,
      blockedReason: blockedReason !== undefined ? blockedReason : current.blockedReason,
      typeId: updateData.typeId !== undefined ? (updateData.typeId as string | null) : current.typeId,
      resultLinks: patch.resultLinks ?? current.resultLinks,
      statusChanged: patch.status !== undefined && patch.status !== current.status,
      // OGS-148: luật duyệt xét người làm / người duyệt ĐANG CÓ trong DB (không theo bản sửa).
      approval: { spaceId: target.spaceId, fromStatus: current.status, assigneeId: current.assigneeId, reviewerId: current.reviewerId, actor: session },
    });
  }
  // OGS-61: "Hạn (ngày giờ)" ↔ ô Hạn (ngày) cũ luôn cùng ngày GMT+7 (lib/crm/customer-work-model.ts deadlineWrite).
  Object.assign(updateData, deadlineWrite(current, { deadline: patch.deadline, deadlineAt: patch.deadlineAt }));
  // Đổi cha (lib/projects/plan-item.ts planStateOnParentChange): bot chuyển việc người tạo VÀO Epic dự án → de-xuat (chờ duyệt), ghi cùng
  // câu update. Việc PO đề xuất RA khỏi mọi dự án (→ null) → ghi bằng luật rời dự án chung (releaseFromProject) trong cùng transaction
  // với câu update: việc chưa duyệt đang giao bot mà chưa ai làm thì bỏ trống người làm — trừ khi người sửa vừa chọn người làm khác.
  const planMove = updateData.parentId !== undefined ? await planStateForMove(current, updateData.parentId as string | null) : null;
  const leavesProject = planMove !== null && planMove.to === null;
  if (planMove && !leavesProject) updateData.planState = planMove.to;
  // Discovery: item chưa ACCEPTED → không sprint / version / rời TO DO / đổi sang loại không đề xuất được.
  const guardDelivery = await assertDeliveryPatch(current, patch);

  // Resolve gate: a story transitioning to DONE maps its linked Bug to RESOLVED
  // (see linked-Bug sync below). Enforce the same root-cause/solution/expected-date
  // requirement as updateBug BEFORE persisting, so the gate can't be bypassed by
  // moving the story instead of the bug. Centralized in @/lib/bug-rules.
  if (patch.status === "DONE") {
    const linkedBug = await db.bug.findUnique({
      where: { workItemId: target.id },
      select: { status: true, rootCause: true, solution: true, expectedSolveDate: true },
    });
    if (linkedBug && linkedBug.status !== "RESOLVED") {
      // Panel chi tiết việc lưu 3 trường vào work item (đồng bộ sang Bug) → lấy của work item, trống thì của Bug.
      assertResolveGate({
        rootCause: patch.rootCause ?? (current.rootCause || linkedBug.rootCause),
        solution: patch.solution ?? (current.solution || linkedBug.solution),
        expectedSolveDate: patch.expectedSolveDate ?? current.expectedSolveDate ?? linkedBug.expectedSolveDate,
      });
    }
  }

  // Goal chỉ gắn / gỡ qua setEpicGoal (Epic-only). Đổi loại khỏi Epic → gỡ goal luôn (ghi activity bên dưới).
  const unlinkGoalId = await goalToUnlinkOnTypeChange(target, updateData.typeId as string | null | undefined);
  if (unlinkGoalId) updateData.goalId = null;
  // Nhắc hạn (OGS-66): đổi hạn / mốc bàn giao / PIC / trạng thái → hủy nhắc cũ + tạo nhắc mới trong CÙNG giao dịch với câu sửa.
  const syncReminders = patchTouchesReminder(updateData as Record<string, unknown>);
  // OGS-142: deal vào nhóm Thắng lần đầu → tự tạo dự án PRJ trong CÙNG giao dịch (tạo lỗi → deal không lưu Thắng). Form / MCP / panel.
  const wonPlan = await planWonDealProject(session, {
    dealId: target.id,
    spaceId: target.spaceId,
    typeId: updateData.typeId !== undefined ? (updateData.typeId as string | null) : current.typeId,
    prevStageId: current.stageId,
    nextStageId: updateData.stageId !== undefined ? (updateData.stageId as string | null) : current.stageId,
    input: patch.wonProject,
  });
  const write = async (client: Prisma.TransactionClient | typeof db) => {
    const where: Prisma.WorkItemWhereUniqueInput = {
      id: target.id,
      ...(guardDelivery ? IN_DELIVERY : {}),
      ...(opts.expectStatus ? { status: opts.expectStatus } : {}),
    };
    const row = await client.workItem.update({ where, data: updateData }).catch((err: unknown) => {
      // Việc vừa bị người khác đổi trạng thái (không còn khớp expectStatus) → không ghi đè.
      if (opts.expectStatus && (err as { code?: unknown } | null)?.code === "P2025") throw new ActionError(TASK_REVIEW_MSG.stale);
      throw err;
    });
    if (syncReminders) await syncWorkReminders(client, target.id);
    if (wonPlan) await runWonDealProject(client as Prisma.TransactionClient, wonPlan);
    return row;
  };
  // Người duyệt sửa việc PO đề xuất đang chờ duyệt / cần sửa (tiêu đề, mô tả, người làm, sprint, điểm, hạn, ước lượng, ưu tiên, loại,
  // trạng thái) = bấm Duyệt, cùng transaction với câu sửa (lib/projects/plan-edit-approve.ts). Việc rời dự án thì không.
  const approvesProposal =
    !leavesProject &&
    isPendingPlanState(current.planState) &&
    approvingEditFields(current, { ...(updateData as Record<string, unknown>), description: patch.description }).length > 0;
  let unassignedOnLeave = false;
  let editApproval: EditApprovalOutcome | null = null;
  const written = await (leavesProject
    ? db.$transaction(async (tx) => {
        const keepAssignee = updateData.assigneeId !== undefined && updateData.assigneeId !== current.assigneeId;
        unassignedOnLeave = (await releaseFromProject(tx, { id: target.id }, session.user.id, { keepAssignee })).unassigned > 0;
        // Form gửi lại đúng người làm cũ (không đổi) → không để câu update giao lại cho bot vừa bị bỏ.
        if (unassignedOnLeave) updateData.assigneeId = undefined;
        return write(tx);
      })
    : approvesProposal
      ? db.$transaction(async (tx) => {
          const row = await write(tx);
          editApproval = await approveOnHumanEdit(tx, session, [target.id]);
          return row;
        })
      : syncReminders || wonPlan
        ? db.$transaction((tx) => write(tx))
        : write(db)
  ).catch(rethrowIntakeConflict);
  const approval = editApproval as EditApprovalOutcome | null;
  const item = approval?.approvedIds.includes(target.id) ? { ...written, planState: "da-duyet" } : written;
  if (approval) await finishEditApproval(approval);
  if (unlinkGoalId) await logGoalUnlinked(target.id, session.user.id, unlinkGoalId);
  // OGS-172: CEO / Quản trị đưa việc Chờ duyệt → Hoàn thành bằng đường khác nút Duyệt (Board, PATCH API, MCP…) → ghi dòng duyệt cấp 2.
  if (!opts.approvalRecorded && isDirectApprovalMove(current.status, item.status)) {
    await recordDirectCeoApproval([{ id: target.id, assigneeId: current.assigneeId }], session.user.id);
  }
  // EXC-1791: đổi / bỏ Epic cha → bỏ chỉ tiêu không thuộc dự án của Epic mới (chỉ tiêu phải thuộc dự án hiện tại của việc).
  if (updateData.parentId !== undefined && updateData.parentId !== current.parentId) {
    await dropItemTargetsOutside(db, target.id, await projectIdOfParent((updateData.parentId as string | null) ?? null));
  }
  if (planMove && !leavesProject) {
    await db.taskActivity.create({ data: planStateActivity(target.id, session.user.id, planMove.from, planMove.to) }).catch(() => {});
  }

  // Log field changes
  for (const field of TRACKED_FIELDS) {
    if (updateData[field] === undefined) continue;
    const oldVal = activityValue(current[field]);
    const newVal = activityValue(item[field]);
    if (oldVal === newVal) continue;
    await db.taskActivity.create({
      data: { workItemId: target.id, userId: session.user.id, field, oldValue: oldVal || null, newValue: newVal || null },
    }).catch(() => {});
  }
  // Hạn (ngày giờ) — OGS-61: lịch sử ghi "dd/MM/yyyy HH:mm" GMT+7 (activityValue chỉ giữ ngày).
  if (updateData.deadlineAt !== undefined && (current.deadlineAt?.getTime() ?? null) !== (item.deadlineAt?.getTime() ?? null)) {
    await db.taskActivity.create({
      data: {
        workItemId: target.id, userId: session.user.id, field: "deadlineAt",
        oldValue: formatDeadlineFull(current.deadlineAt) || null, newValue: formatDeadlineFull(item.deadlineAt) || null,
      },
    }).catch(() => {});
  }
  // Cờ rủi ro: lịch sử ghi chữ "Có rủi ro" / "Không cờ" (nhãn "Cờ rủi ro" ở work-item-activity.tsx).
  if (updateData.atRisk !== undefined && current.atRisk !== item.atRisk) {
    await db.taskActivity.create({
      data: {
        workItemId: target.id, userId: session.user.id, field: RISK_FLAG_FIELD,
        oldValue: riskFlagHistoryValue(current.atRisk), newValue: riskFlagHistoryValue(item.atRisk),
      },
    }).catch(() => {});
  }
  // Mô tả rủi ro (EXC-1786): ghi nội dung cũ → mới; gỡ cờ ghi nội dung cũ → trống (lịch sử vẫn đọc được mô tả cũ).
  if (updateData.riskNote !== undefined && (current.riskNote ?? null) !== (item.riskNote ?? null)) {
    await db.taskActivity.create({
      data: { workItemId: target.id, userId: session.user.id, field: RISK_NOTE_FIELD, oldValue: current.riskNote, newValue: item.riskNote },
    }).catch(() => {});
  }

  // Người chuyển sang Done → đóng dây chuyền agent (nhãn ai:* → ai:xong), agent không nhận lại việc.
  // Hủy cũng là đã đóng (OGS-35) → đóng dây chuyền như Xong.
  if (patch.status && isClosedStatus(patch.status) && !isClosedStatus(current.status)) await closePipelineOnDone({ kind: "workItem", id: target.id, spaceId: item.spaceId }, session.user.id);
  // OGS-326: việc tạo từ góp ý Hoàn thành / mở lại → luồng trả lời góp ý + báo người gửi (web, mobile, Việc của tôi, API v1, MCP, duyệt…).
  if (item.status !== current.status) await syncFeedbackThreadForWorkItems([target.id], session.user.id);

  // Đổi stage qua form sửa → mốc Qualified / Won / Lost như khi kéo thẻ.
  if (updateData.stageId !== undefined && current.stageId !== item.stageId) await syncLeadMilestones(target.id, item.stageId);

  // Sync linked Bug status when story status changes
  if (patch.status) {
    const linkedBug = await db.bug.findUnique({ where: { workItemId: target.id } });
    if (linkedBug) {
      // Chờ duyệt / Bị chặn vẫn là đang xử lý; Hủy không đổi Bug (người QC tự đóng).
      const statusMap = { TODO: "NEW", IN_PROGRESS: "IN_PROGRESS", IN_REVIEW: "IN_PROGRESS", BLOCKED: "IN_PROGRESS", DONE: "RESOLVED", CANCELLED: null } as const;
      const bugStatus = statusMap[patch.status];
      if (bugStatus && bugStatus !== linkedBug.status) {
        await db.bug.update({
          where: { id: linkedBug.id },
          data: bugStatus === "RESOLVED"
            ? { status: bugStatus, resolvedAt: new Date(), resolvedById: session.user.id }
            : { status: bugStatus },
        });
        if (item.spaceId) revalidatePath(`/spaces/${item.spaceId}/bugs`);
      }
    }
  }

  // Sync linked Bug assignee
  if (updateData.assigneeId !== undefined || unassignedOnLeave) {
    await db.bug.updateMany({ where: { workItemId: target.id }, data: { assigneeId: item.assigneeId } });
  }
  // Sync 3 trường xử lý bug sang Bug liên kết (module Bugs / QC đọc từ đó).
  const bugFields = {
    ...(patch.rootCause !== undefined && { rootCause: item.rootCause }),
    ...(patch.solution !== undefined && { solution: item.solution }),
    ...(patch.expectedSolveDate !== undefined && { expectedSolveDate: item.expectedSolveDate }),
  };
  if (Object.keys(bugFields).length > 0) {
    await db.bug.updateMany({ where: { workItemId: target.id }, data: bugFields });
  }

  // OGS-180: thông báo mặc định ở mọi space — đổi người làm → người làm mới; vào Chờ duyệt / đổi người duyệt khi đang Chờ duyệt → người
  // duyệt (OGS-301: việc Tài chính / Nhân sự chờ thẳng CEO → mọi CEO). Người đã nhận không nhận thêm thông báo của luật space cho cùng lần
  // lưu (skipUserIds).
  const notified =
    item.intake === "ACCEPTED"
      ? await notifyTaskChange({
          actor: { id: session.user.id, name: session.user.name },
          item: { id: target.id, spaceId: item.spaceId, title: item.title },
          assign: { prevAssigneeId: current.assigneeId, nextAssigneeId: item.assigneeId },
          review: { prevStatus: current.status, nextStatus: item.status, prevReviewerId: current.reviewerId, nextReviewerId: item.reviewerId },
        })
      : [];

  // Run automation rules + SLA + notifications — chỉ việc đã quyết định làm (sửa đề xuất ở Discovery: không chạy gì;
  // automation / SLA / thông báo chạy lúc Làm ngay).
  if (item.spaceId && item.intake === "ACCEPTED") {
    const enterprise = await import("@/lib/enterprise-engine");
    const trigger = patch.status ? "status_changed" : "field_changed";
    await Promise.all([
      enterprise.runAutomation(trigger, item.spaceId, target.id, {
        status: item.status,
        priority: item.priority,
        assigneeId: item.assigneeId,
        typeId: item.typeId,
      }).catch(() => { /* automation should not block save */ }),
      patch.status
        ? enterprise.handleSlaStatusChange(target.id, item.status, item.spaceId, item.typeId, item.priority).catch(() => {})
        : Promise.resolve(),
      enterprise.emitNotifications(
        trigger,
        item.spaceId,
        target.id,
        {
          actorId: session.user.id,
          assigneeId: item.assigneeId,
          reporterId: item.reporterId,
          title: `${item.title} updated`,
          summary: patch.status ? `Status → ${item.status}` : "Fields updated",
          skipUserIds: notified,
        },
      ).catch(() => {}),
    ]);
  }

  // OGS-217: đổi hạn / tiêu đề / PIC / trạng thái / Riêng tư → sự kiện Google Calendar của PIC (chạy nền, không chặn việc lưu).
  schedulePush([{ kind: "work_item", id: target.id }]);

  revalidatePath("/backlog");
  revalidatePath(`/stories/${target.id}`);
  if (item.spaceId) revalidatePath(`/spaces/${item.spaceId}`);
  return item;
}

// Xoá kiểu Jira (subtask xoá theo, item con chỉ gỡ liên kết; quyền xoá việc của mình / của người khác) — xem
// work-item-delete.ts.
export async function deleteWorkItem(id: string) {
  const { deleteWorkItemWithRelations } = await import("@/actions/work-item-delete");
  return deleteWorkItemWithRelations(id);
}

// Save interactive spec HTML
export async function updateWorkItemSpec(id: string, specHtml: string | null) {
  const session = await requireAuth();
  const target = await assertWorkItemAccess(session, id, "edit");
  const html = parseInput(specHtmlSchema, specHtml);
  // Người duyệt sửa spec việc PO đề xuất chờ duyệt = Duyệt (lib/projects/plan-edit-approve.ts).
  const item = await writeWithEditApproval(session, [target.id], { specHtml: html }, (client) =>
    client.workItem.update({ where: { id: target.id }, data: { specHtml: html }, select: { id: true, spaceId: true } }),
  );
  if (item.spaceId) revalidatePath(`/spaces/${item.spaceId}/work-items/${item.id}`);
  return item;
}

// Get only the spec HTML for standalone fullscreen view. Không có / không xem được → null.
export async function getWorkItemSpec(id: string) {
  const session = await requireAuth();
  if (!isId(id)) return null;
  return db.workItem.findFirst({
    where: { AND: [{ id }, readableWorkItemWhere(session)] },
    select: { id: true, title: true, specHtml: true, taskNumber: true, taskCode: true, space: { select: { key: true } } },
  });
}

// Reorder backlog
export async function reorderBacklog(orderedIds: string[]) {
  const session = await requireAuth();
  const ids = assertIdArray(orderedIds, BACKLOG_IDS_MAX, "Danh sách work item");
  if (ids.length === 0) return;
  const spaceId = await assertCanReorder(session, ids);
  await db.$transaction(ids.map((id, index) => db.workItem.update({ where: { id }, data: { backlogOrder: index } })));
  revalidatePath("/backlog");
  // Tab Discovery cũng xếp hạng bằng hàm này → người khác thấy thứ tự mới khi tải lại trang.
  if (spaceId) revalidatePath(`/spaces/${spaceId}`, "layout");
}

// ========== CRM — move WorkItem to stage ==========
/**
 * Kéo deal sang stage khác (Pipeline, kanban tab Deal của khách). Deal vào stage nhóm Lost (Cancel) phải có lý do mất — gửi kèm
 * `lossReason` (hộp thoại lý do) hoặc deal đã có sẵn; thiếu → từ chối, deal giữ stage cũ (OGS-60). Đổi stage ghi stageChangedAt.
 */
export async function moveWorkItemToStage(id: string, stageId: string | null, lossReason?: string | null, wonProject?: unknown) {
  const session = await requireAuth();
  const target = await assertWorkItemAccess(session, id, "edit");
  const nextStageId = (await assertOptionalSameSpaceFk(target.spaceId, "crmPipelineStage", stageId)) ?? null;
  const reasonInput = parseInput(moveLossReasonSchema, lossReason);
  const wonInput = parseInput(wonProjectSchema, wonProject);
  const current = await db.workItem.findUnique({ where: { id: target.id }, select: { stageId: true, typeId: true, lossReason: true } });
  const dealData: Prisma.WorkItemUncheckedUpdateInput = {};
  if (current && current.stageId !== nextStageId && (await isDealType(db, current.typeId))) {
    const reason = reasonInput === undefined ? current.lossReason : cleanText(reasonInput);
    await assertDealLossReason(db, nextStageId, reason);
    dealData.stageChangedAt = new Date();
    if (reasonInput !== undefined && reason) dealData.lossReason = reason;
  }
  // OGS-142: kéo deal vào nhóm Thắng lần đầu → tự tạo dự án PRJ cùng giao dịch (PIC / Ngày bắt đầu từ hộp chuyển Thắng).
  const wonPlan = current
    ? await planWonDealProject(session, { dealId: target.id, spaceId: target.spaceId, typeId: current.typeId, prevStageId: current.stageId, nextStageId, input: wonInput })
    : null;
  const data = { stageId: nextStageId, ...dealData };
  const item = wonPlan
    ? await db.$transaction(async (tx) => {
        const row = await tx.workItem.update({ where: { id: target.id }, data });
        await runWonDealProject(tx, wonPlan);
        return row;
      })
    : await db.workItem.update({ where: { id: target.id }, data });
  // Ghi lịch sử đổi stage → hiện ở activity của deal và dòng thời gian trang khách hàng.
  if (current && current.stageId !== nextStageId) {
    await db.taskActivity
      .create({ data: { workItemId: target.id, userId: session.user.id, field: "stageId", oldValue: current.stageId, newValue: nextStageId } })
      .catch(() => {});
    await syncLeadMilestones(target.id, nextStageId);
  }
  if (item.spaceId) revalidatePath(`/spaces/${item.spaceId}`);
  return item;
}

// ========== Required field validation ==========
export async function validateRequiredFields(workItemId: string): Promise<{ ok: boolean; missing: string[] }> {
  const session = await requireAuth();
  // Không xem được item → không lộ tên custom field bắt buộc (trả như không thiếu gì).
  const item = await loadVisibleWorkItem(session, workItemId).catch((err: unknown) => {
    if (err instanceof ActionError) return null;
    throw err;
  });
  if (!item?.spaceId || !item.typeId) return { ok: true, missing: [] };
  const [required, values] = await Promise.all([
    db.customField.findMany({
      where: {
        spaceId: item.spaceId,
        entity: "work_item",
        required: true,
        OR: [
          { workItemTypes: { none: {} } },
          { workItemTypes: { some: { workItemTypeId: item.typeId } } },
        ],
      },
      select: { id: true, name: true },
    }),
    db.customFieldValue.findMany({ where: { workItemId: item.id }, select: { customFieldId: true, value: true } }),
  ]);
  const filledIds = new Set(values.filter((v) => v.value).map((v) => v.customFieldId));
  const missing = required.filter((r) => !filledIds.has(r.id)).map((r) => r.name);
  return { ok: missing.length === 0, missing };
}

/** Sắp xếp subtask của MỘT item cha (cần quyền sửa item cha). */
export async function reorderSubtasks(orderedIds: string[]) {
  const session = await requireAuth();
  const ids = assertIdArray(orderedIds, SUBTASK_REORDER_MAX, "Danh sách subtask");
  if (ids.length === 0) return;
  const rows = await db.subtask.findMany({ where: { id: { in: ids } }, select: { workItemId: true } });
  const parentIds = [...new Set(rows.map((row) => row.workItemId))];
  if (rows.length !== ids.length || parentIds.length !== 1) throw new ActionError(WORK_ITEM_NOT_FOUND);
  const parent = await assertWorkItemAccess(session, parentIds[0], "edit");
  await db.$transaction(
    ids.map((id, index) => db.subtask.update({ where: { id, workItemId: parent.id }, data: { order: index } })),
  );
}

/** Atomic: move a set of work items to a sprint AND reorder the destination list. */
export async function moveAndReorderBacklog(
  moveIds: string[],
  destSprintId: string | null,
  orderedIds: string[]
) {
  const session = await requireAuth();
  const move = assertIdArray(moveIds, BACKLOG_IDS_MAX, "Danh sách work item");
  const order = assertIdArray(orderedIds, BACKLOG_IDS_MAX, "Danh sách work item");
  const sprintId = assertOptionalId(destSprintId, "Mã sprint") ?? null;
  // Mọi item (chuyển + sắp xếp) phải xem được, cùng 1 space; việc chuyển sprint sửa được (của mình / có quyền "của người
  // khác"), thứ tự việc người khác chỉ đổi khi có quyền "của người khác"; sprint đích cùng space, chưa hoàn thành.
  const spaceId = await assertCanReorder(session, order, move);
  if (move.length > 0 && sprintId) {
    await assertOpenSprint(spaceId, sprintId);
    // Discovery: chỉ việc đã quyết định làm vào sprint được (sắp xếp thì không giới hạn — tab Discovery xếp hạng đề xuất).
    await assertInDelivery(move, { sprintId });
  }
  if (move.length === 0 && order.length === 0) return;
  const ops = (client: Tx | typeof db) => [
    ...(move.length > 0
      ? [client.workItem.updateMany({ where: { id: { in: move }, ...(sprintId ? IN_DELIVERY : {}) }, data: { sprintId } })]
      : []),
    ...order.map((id, i) => client.workItem.update({ where: { id }, data: { backlogOrder: i } })),
  ];
  // Người duyệt kéo việc PO đề xuất chờ duyệt sang sprint khác = Duyệt (plan-edit-approve.ts) — cùng transaction với câu chuyển + sắp xếp.
  const approving = await proposalsChangedBy(move, { sprintId });
  if (approving.length === 0) {
    // Gộp move + reorder vào 1 batched transaction (1 round-trip thay vì N UPDATE tuần tự).
    await db.$transaction(ops(db));
  } else {
    const outcome = await db.$transaction(async (tx) => {
      await Promise.all(ops(tx));
      return approveOnHumanEdit(tx, session, approving);
    });
    await finishEditApproval(outcome);
  }
  revalidatePath("/backlog");
}

// Link/unlink test cases (test case phải cùng space với work item)
export async function linkTestCase(workItemId: string, testCaseId: string) {
  const session = await requireAuth();
  const item = await assertWorkItemAccess(session, workItemId, "edit");
  const tcId = await assertSameSpaceFk(item.spaceId, "testCase", testCaseId);
  await db.workItem.update({
    where: { id: item.id },
    data: { testCases: { connect: { id: tcId } } },
  });
  revalidatePath(`/work-items/${item.id}`);
}

export async function unlinkTestCase(workItemId: string, testCaseId: string) {
  const session = await requireAuth();
  const item = await assertWorkItemAccess(session, workItemId, "edit");
  await db.workItem.update({
    where: { id: item.id },
    data: { testCases: { disconnect: { id: assertId(testCaseId, "Mã test case") } } },
  });
  revalidatePath(`/work-items/${item.id}`);
}

// Subtasks — checklist của item cha: tạo subtask cần quyền SỬA item cha; sửa / xoá subtask: quyền sửa item cha, hoặc
// "Sửa việc của mình" khi subtask do mình tạo / được giao (assertSubtaskAccess, docs/AUTHZ.md).
export async function createSubItem(data: { title: string; workItemId: string; assigneeId?: string; managerId?: string | null }) {
  const session = await requireAuth();
  const input = parseInput(createSubtaskSchema, data);
  const parent = await assertWorkItemAccess(session, input.workItemId, "edit");
  const title = normalizeWorkItemTitle(input.title);
  const assigneeId = (await assertOptionalSpaceMemberUser(parent.spaceId, input.assigneeId, "Người được giao")) ?? null;
  await assertNoNewAgents(parent.spaceId, [assigneeId], [], session); // OGS-145: Agent chỉ ở space OGS.
  // Người phụ trách: gửi kèm thắng; không gửi → người tạo: PIC là người → PIC, bot / trống → người tạo; bot tạo → PIC dự án / việc cha.
  const managerId = await managerForCreate(session, {
    spaceId: parent.spaceId,
    typeName: null,
    assigneeId,
    parentId: parent.id,
    explicit: input.managerId,
  });

  // Trả kèm assignee/reporter (cùng shape getWorkItem.subtasks) → panel chèn ngay dòng mới, không cần reload.
  const subtask = await db.$transaction(async (tx) => {
    // Subtask dùng chung dãy KEY-n với work item của space.
    const taskNumber = parent.spaceId ? await nextTaskNumber(tx, parent.spaceId) : null;
    const created = await tx.subtask.create({
      data: { title, workItemId: parent.id, assigneeId, managerId, taskNumber, reporterId: session.user.id },
      include: {
        assignee: { select: { id: true, name: true, avatarUrl: true } },
        reporter: { select: { id: true, name: true, avatarUrl: true } },
        manager: { select: { id: true, name: true, avatarUrl: true } },
      },
    });
    // Giao ngay lúc tạo → lịch sử "người đã giao" (agent đọc khi subtask giao cho bot).
    await logSubtaskChanges(tx, created.id, session.user.id, { assigneeId: null, status: created.status }, { assigneeId });
    return created;
  });
  // OGS-180: giao việc con (checklist) cho người khác → thông báo giao việc, mở việc cha.
  await notifyTaskChange({
    actor: { id: session.user.id, name: session.user.name },
    item: { id: subtask.id, spaceId: parent.spaceId, title: subtask.title },
    assign: { prevAssigneeId: null, nextAssigneeId: subtask.assigneeId },
    workItemId: parent.id,
  });
  if (parent.spaceId) revalidatePath(`/spaces/${parent.spaceId}`);
  revalidatePath(`/work-items/${parent.id}`);
  return subtask;
}

export async function updateSubItem(id: string, data: Record<string, unknown>) {
  const session = await requireAuth();
  const { subtask, workItem } = await assertSubtaskAccess(session, id, "edit");
  const patch = parseInput(updateSubtaskSchema, data);
  const [assigneeId, reporterId] = await Promise.all([
    assertOptionalSpaceMemberUser(workItem.spaceId, patch.assigneeId, "Người được giao"),
    assertOptionalSpaceMemberUser(workItem.spaceId, patch.reporterId, "Người báo cáo"),
  ]);
  await assertNoNewAgents(workItem.spaceId, [assigneeId], [subtask.assigneeId], session); // OGS-145: Agent chỉ ở space OGS.
  const managerId = await managerForUpdate(session, {
    spaceId: workItem.spaceId,
    typeName: null,
    current: { managerId: subtask.managerId, assigneeId: subtask.assigneeId },
    patchManager: patch.managerId,
    nextAssigneeId: assigneeId,
    approval: { item: workItem, subtaskId: subtask.id },
  });
  const updated = await db.$transaction(async (tx) => {
    const row = await tx.subtask.update({
      where: { id: subtask.id },
      data: {
        title: patch.title === undefined ? undefined : normalizeWorkItemTitle(patch.title),
        description: patch.description,
        status: patch.status,
        priority: patch.priority,
        estimate: patch.estimate,
        timeSpent: patch.timeSpent,
        timeRemaining: patch.timeRemaining,
        points: patch.points,
        startDate: patch.startDate,
        deadline: patch.deadline,
        assigneeId,
        reporterId,
        managerId,
      },
    });
    // Đổi người làm / trạng thái / người phụ trách → lịch sử subtask (subtask_activity), người bấm.
    await logSubtaskChanges(tx, subtask.id, session.user.id, subtask, { assigneeId, status: patch.status, managerId });
    return row;
  });
  // OGS-180: đổi người làm việc con → thông báo giao việc cho người mới, mở việc cha.
  if (assigneeId !== undefined) {
    await notifyTaskChange({
      actor: { id: session.user.id, name: session.user.name },
      item: { id: subtask.id, spaceId: workItem.spaceId, title: updated.title },
      assign: { prevAssigneeId: subtask.assigneeId, nextAssigneeId: updated.assigneeId },
      workItemId: workItem.id,
    });
  }
  if (patch.status === "DONE" && subtask.status !== "DONE") await closePipelineOnDone({ kind: "subtask", id: subtask.id, parentId: workItem.id, spaceId: workItem.spaceId }, session.user.id);
  // OGS-239: KHÔNG tự đóng việc cha nữa. Việc con cuối cùng vừa Xong → trả cờ để giao diện hỏi "Đóng luôn việc cha?".
  const parentReadyToClose =
    patch.status === undefined ? null : await parentCloseOffer(session, workItem.id, { childBefore: subtask.status, childAfter: updated.status });
  // OGS-217: việc con có hạn → sự kiện Google Calendar của người làm việc con (chạy nền).
  schedulePush([{ kind: "subtask", id: subtask.id }]);
  revalidatePath(`/work-items/${workItem.id}`);
  return { ...updated, parentReadyToClose };
}

export async function deleteSubItem(id: string) {
  const session = await requireAuth();
  const { subtask, workItem } = await assertSubtaskAccess(session, id, "delete");
  await db.subtask.delete({ where: { id: subtask.id } });
  schedulePush([{ kind: "subtask", id: subtask.id }]); // OGS-217: xoá sự kiện Google đã đẩy (nếu có).
  // OGS-239: xoá việc con dở cuối cùng không còn tự đóng việc cha.
  revalidatePath(`/work-items/${workItem.id}`);
  if (workItem.spaceId) revalidatePath(`/spaces/${workItem.spaceId}`);
}

// ========== Bug Stories ==========
export async function getBugStories(spaceId: string) {
  const session = await requireAuth();
  if (!(await canAccessSpace(session, spaceId))) return [];
  // Find bug task type for this space
  const bugType = await db.workItemType.findFirst({
    where: { spaceId, name: BUG_TYPE_NAME_FILTER },
    select: { id: true },
  });
  if (!bugType) return [];

  return db.workItem.findMany({
    where: { AND: [readableWorkItemWhere(session), { spaceId, typeId: bugType.id }, visibleWorkWhere()] },
    include: {
      assignee: { select: { id: true, name: true, avatarUrl: true } },
      reporter: { select: { id: true, name: true, avatarUrl: true } },
      product: { select: { id: true, name: true } },
      resolvedBy: { select: { id: true, name: true, avatarUrl: true } },
      workItemType: { select: { id: true, name: true, icon: true, color: true } },
      _count: { select: { comments: true, subtasks: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

// ========== Batch Actions ==========
export async function bulkMoveToSprintAction(ids: string[], sprintId: string | null) {
  const session = await requireAuth();
  const itemIds = assertIdArray(ids, BACKLOG_IDS_MAX, "Danh sách work item");
  const targetSprintId = assertOptionalId(sprintId, "Mã sprint") ?? null;
  if (itemIds.length === 0) return;
  const spaceId = await assertCanEditIds(session, itemIds);
  if (targetSprintId) {
    await assertOpenSprint(spaceId, targetSprintId);
    await assertInDelivery(itemIds, { sprintId: targetSprintId });
  }
  // Người duyệt chuyển sprint việc PO đề xuất chờ duyệt = Duyệt (plan-edit-approve.ts).
  await writeWithEditApproval(session, itemIds, { sprintId: targetSprintId }, (client) =>
    client.workItem.updateMany({
      where: { id: { in: itemIds }, ...(targetSprintId ? IN_DELIVERY : {}) },
      data: { sprintId: targetSprintId },
    }),
  );
  revalidatePath("/spaces");
}

/** Đổi trạng thái hàng loạt (OGS-35): việc nào sai điều kiện trạng thái đích → báo lỗi, không đổi việc nào. */
async function assertBulkStatusGate(session: AuthSession, itemIds: string[], nextStatus: string): Promise<void> {
  const rows = await db.workItem.findMany({
    where: { id: { in: itemIds } },
    select: { id: true, spaceId: true, status: true, assigneeId: true, reviewerId: true, blockedReason: true, typeId: true, resultLinks: true, taskCode: true, title: true },
  });
  for (const row of rows) {
    if (row.status === nextStatus) continue;
    // OGS-153 / OGS-172: khoá Chờ duyệt → Hoàn thành (như updateWorkItem) + luật HR & FIN (OGS-148).
    const error =
      (await taskReviewLockErrorOf({ fromStatus: row.status, assigneeId: row.assigneeId, toStatus: nextStatus, actor: session })) ??
      (await statusGateErrorOf({
        workItemId: row.id, status: nextStatus, assigneeId: row.assigneeId, blockedReason: row.blockedReason, typeId: row.typeId, resultLinks: row.resultLinks, statusChanged: true,
        approval: { spaceId: row.spaceId, fromStatus: row.status, assigneeId: row.assigneeId, reviewerId: row.reviewerId, actor: session },
      }));
    if (error) {
      // OGS-331: câu lỗi người dùng đọc → mã TASK, chưa có thì tên việc (không KEY-n / id).
      const code = row.taskCode ?? `“${row.title}”`;
      throw new ActionError(`${code}: ${error}`);
    }
  }
}

export async function bulkUpdateStatusAction(ids: string[], status: string) {
  const session = await requireAuth();
  const itemIds = assertIdArray(ids, BACKLOG_IDS_MAX, "Danh sách work item");
  const nextStatus = parseInput(bulkStatusSchema, status);
  if (itemIds.length === 0) return;
  await assertCanEditIds(session, itemIds);
  // Discovery: item chưa quyết định làm không rời TO DO (WHERE IN_DELIVERY chặn cả lần đua với "Đưa về Discovery";
  // item chưa ACCEPTED luôn ở TO DO nên bỏ qua chúng không làm sai kết quả).
  await assertInDelivery(itemIds, { status: nextStatus });
  await assertBulkStatusGate(session, itemIds, nextStatus);
  // OGS-172: trạng thái trước khi đổi — ghi lịch sử "→ Chờ duyệt" (mốc vòng duyệt) + dòng duyệt cấp CEO khi CEO chuyển thẳng Hoàn thành.
  const before = await db.workItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, status: true, assigneeId: true } });
  // CHỦ ĐÍCH: bulk chỉ đổi status. KHÁC updateWorkItem (single) ở chỗ
  // KHÔNG sync linked Bug status, KHÔNG chạy SLA, KHÔNG emit notification — để tránh
  // N lần side-effect nặng/khó đảm bảo nhất quán trong 1 batch. Nếu cần các side-effect này
  // cho bulk, tách applyStatusSideEffects() dùng chung từ updateWorkItem rồi loop best-effort.
  // Goal nhập tay (Goal v2) → work item KHÔNG còn tác động tới goal.
  // Người duyệt đổi trạng thái việc PO đề xuất chờ duyệt = Duyệt (plan-edit-approve.ts).
  // Rời Bị chặn → xoá lý do (như updateWorkItem).
  // OGS-180: việc vào Chờ duyệt hàng loạt → báo người duyệt từng việc (trạng thái cũ đọc trước khi đổi).
  const reviewBefore =
    nextStatus === "IN_REVIEW"
      ? await db.workItem.findMany({ where: { id: { in: itemIds }, ...IN_DELIVERY }, select: { id: true, spaceId: true, title: true, status: true, reviewerId: true } })
      : [];
  const data = nextStatus === "BLOCKED" ? { status: nextStatus } : { status: nextStatus, blockedReason: null };
  // Nhắc hạn (OGS-66): Xong / Hủy → hủy nhắc; mở lại → nhắc lại — cùng giao dịch với câu đổi trạng thái.
  await writeWithEditApproval(session, itemIds, { status: nextStatus }, (client) =>
    inTransaction(client, async (tx) => {
      const result = await tx.workItem.updateMany({ where: { id: { in: itemIds }, ...IN_DELIVERY }, data });
      await syncWorkRemindersMany(tx, itemIds, { allClosed: isClosedStatus(nextStatus) });
      return result;
    }),
  );
  if (isClosedStatus(nextStatus)) {
    const done = await db.workItem.findMany({ where: { id: { in: itemIds }, status: nextStatus }, select: { id: true, spaceId: true } });
    await closePipelinesOnDone(done, session.user.id);
  }
  await afterBulkStatusApproval(session, before, nextStatus);
  // OGS-326: góp ý của việc vừa Hoàn thành / mở lại → luồng trả lời + báo người gửi.
  await syncFeedbackThreadForWorkItems(before.filter((row) => row.status !== nextStatus).map((row) => row.id), session.user.id);
  // OGS-217: Xong / Huỷ → xoá sự kiện Google; mở lại còn hạn → tạo lại (chạy nền).
  schedulePush(itemIds.map((id) => ({ kind: "work_item" as const, id })));
  for (const row of reviewBefore) {
    await notifyTaskChange({
      actor: { id: session.user.id, name: session.user.name },
      item: row,
      review: { prevStatus: row.status, nextStatus, prevReviewerId: row.reviewerId, nextReviewerId: row.reviewerId },
    });
  }
  revalidatePath("/spaces");
}

/**
 * OGS-172 sau đổi hàng loạt: việc vừa vào Chờ duyệt → ghi lịch sử trạng thái (vòng duyệt mới tính từ mốc này); việc Chờ duyệt → Hoàn thành
 * (chỉ CEO / Quản trị qua được khoá) → ghi dòng duyệt cấp 2. Chỉ tính việc đã thật sự đổi.
 */
async function afterBulkStatusApproval(session: AuthSession, before: { id: string; status: string; assigneeId: string | null }[], nextStatus: string) {
  const moved = before.filter((row) => row.status !== nextStatus);
  if (moved.length === 0 || (nextStatus !== "IN_REVIEW" && nextStatus !== "DONE")) return;
  const now = await db.workItem.findMany({ where: { id: { in: moved.map((r) => r.id) }, status: nextStatus as WorkItemStatus }, select: { id: true } });
  const changed = new Set(now.map((r) => r.id));
  const rows = moved.filter((r) => changed.has(r.id));
  if (nextStatus === "IN_REVIEW" && rows.length > 0) {
    await db.taskActivity.createMany({
      data: rows.map((r) => ({ workItemId: r.id, userId: session.user.id, field: "status", oldValue: r.status, newValue: "IN_REVIEW" })),
    }).catch(() => {});
  }
  if (nextStatus === "DONE") {
    await recordDirectCeoApproval(rows.filter((r) => isDirectApprovalMove(r.status, "DONE")), session.user.id);
  }
}

// Subtask aliases (subtask is still correct domain term for work item children)
export const createSubtask = createSubItem;
export const updateSubtask = updateSubItem;
export const deleteSubtask = deleteSubItem;
