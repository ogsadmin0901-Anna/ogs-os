"use server";

import { closePipelineOnDone, closePipelinesOnDone } from "@/lib/agent/close-on-done";
import { STAGE_SELECT, stageOfRow } from "@/lib/work-stage-select";
import { revalidatePath } from "next/cache";
import type { Prisma, WorkItemIntake } from "@prisma/client";
import { db } from "@/lib/db";
import { completeParentIfChecklistDone } from "@/lib/work-item-auto-done";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { assertResolveGate, BUG_TYPE_NAME_FILTER, isBugWorkItemTypeName } from "@/lib/bug-rules";
import { ActionError } from "@/lib/action-error";
import { normalizeWorkItemTitle } from "@/lib/work-item-title";
import {
  assertId,
  assertIdArray,
  assertOptionalId,
  assertOptionalSameSpaceFk,
  assertOptionalSpaceMemberUser,
  assertOwnedBulkAccess,
  assertSameSpaceFk,
  assertSpaceAccess,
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
  createSubtaskSchema,
  createWorkItemSchema,
  moveLossReasonSchema,
  specHtmlSchema,
  updateSubtaskSchema,
  updateWorkItemSchema,
  type UpdateWorkItemInput,
} from "@/lib/validations/work-item";
import { deliveryWriteBlocker, IN_DELIVERY, INTAKE_FIELDS, type DeliveryPatch } from "@/lib/intake";
import { assertInDelivery, rethrowIntakeConflict } from "@/lib/intake-guard";
import { assertApprovalOwnershipChange } from "@/lib/agent/code-review";
import { logSubtaskChanges } from "@/lib/subtask-activity";
import { managerForCreate, managerForUpdate } from "@/lib/work-item-manager";
import { RISK_FLAG_FIELD, RISK_FLAG_TYPE_DENIED, RISK_NOTE_FIELD, riskFlagHistoryValue, riskFlagPatch, usesRiskFlag, type RiskFlagWrite } from "@/lib/work-item-risk-model";
import { currentAgentUserId } from "@/lib/agent/context";
import { syncLeadMilestones } from "@/lib/crm/lead-stage";
import { assertDealLossReason, dealCreatePlan, dealUpdatePatch, isDealType, nextDealCode } from "@/lib/crm/deal-server";
import { cleanText } from "@/lib/crm/deal-model";
import { deadlineWrite, formatDeadlineFull } from "@/lib/crm/customer-work-model";
import { vnDateFromYMD } from "@/lib/vn-time";
import { vnToday } from "@/lib/calendar-time";
import { approvingEditFields, botCreatedPlanState, planStateActivity, planStateOnParentChange, toPlanItemState, type PlanItemState } from "@/lib/projects/plan-item";
import { releaseFromProject } from "@/lib/projects/plan-leave";
import { dropItemTargetsOutside, projectIdOfEpic } from "@/lib/projects/work-item-targets";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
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

// Quyền: docs/AUTHZ.md. Mọi action kiểm quyền bằng @/lib/authz ngay sau requireAuth(), input client đi qua whitelist
// zod (@/lib/validations/work-item) — không spread input vào Prisma, mọi FK phải thuộc đúng space của item.

/** Số subtask tối đa trong 1 lần sắp xếp. */
const SUBTASK_REORDER_MAX = 500;
const SPRINT_COMPLETED = "Sprint đã hoàn thành — không chuyển việc vào được";

type Tx = Prisma.TransactionClient;

/**
 * Số KEY-n tiếp theo của space (WorkItem và Subtask dùng chung 1 dãy). Khoá advisory theo space trong transaction
 * của lần tạo → 2 lần tạo đồng thời không lấy trùng số (Subtask không có unique (space, taskNumber) để bắt P2002).
 */
async function nextTaskNumber(tx: Tx, spaceId: string): Promise<number> {
  await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`task-number:${spaceId}`}))`;
  const [items, subtasks] = [
    await tx.workItem.aggregate({ where: { spaceId }, _max: { taskNumber: true } }),
    await tx.subtask.aggregate({ where: { workItem: { spaceId } }, _max: { taskNumber: true } }),
  ];
  return Math.max(items._max.taskNumber ?? 0, subtasks._max.taskNumber ?? 0) + 1;
}

const BULK_ITEM_SELECT = {
  id: true,
  spaceId: true,
  reporterId: true,
  assigneeId: true,
  ownerId: true,
  backlogOrder: true,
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

const INTAKE_FIELD_SET: ReadonlySet<string> = new Set(INTAKE_FIELDS);

/**
 * Cột Discovery (intake, intakeNote…) chỉ ghi qua src/actions/work-item-intake.ts → create / update chung bỏ các key này
 * của client TRƯỚC whitelist zod. Giá trị không phải object để nguyên (parseInput báo lỗi).
 */
function withoutIntakeFields<T>(data: T): T {
  if (!data || typeof data !== "object" || Array.isArray(data)) return data;
  return Object.fromEntries(Object.entries(data).filter(([key]) => !INTAKE_FIELD_SET.has(key))) as T;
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

async function assertProductId(productId: string | null | undefined): Promise<string | null | undefined> {
  if (!productId) return productId;
  const product = await db.product.findUnique({ where: { id: assertId(productId, "Sản phẩm") }, select: { id: true } });
  if (!product) throw new ActionError("Sản phẩm không tồn tại");
  return product.id;
}

export async function getWorkItems(filters?: {
  status?: string;
  parentId?: string;
  spaceId?: string;
  sprintId?: string | null;
  excludeEpics?: boolean;
  /** Gồm cả việc PO đề xuất chưa duyệt (chỉ trang dự án — nơi duyệt). Mặc định ẩn. */
  includeProposals?: boolean;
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
  // `workStage` (không phải `stage` — tên đó là bước pipeline CRM của deal).
  return rows.map(({ labels, merges, ...row }) => ({ ...row, workStage: stageOfRow({ status: row.status, labels, merges }) }));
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
      parent: { select: { id: true, title: true, taskNumber: true, workItemType: { select: { name: true, color: true } }, product: { select: { id: true, name: true } } } },
      // Item con / link: chỉ những item người xem cũng xem được (security level + thành viên space).
      // Item con (tiến độ epic): chỉ việc đã quyết định làm — đề xuất đếm riêng ở tab Discovery.
      children: {
        where: { AND: [readable, IN_DELIVERY] },
        select: { id: true, title: true, status: true, priority: true, points: true, taskNumber: true,
          assignee: { select: { id: true, name: true, avatarUrl: true } },
          workItemType: { select: { id: true, name: true, icon: true, color: true } } },
        orderBy: { backlogOrder: "asc" },
      },
      goal: { select: { id: true, title: true } },
      assignee: { select: { id: true, name: true, avatarUrl: true } },
      reporter: { select: { id: true, name: true, avatarUrl: true } },
      manager: { select: { id: true, name: true, avatarUrl: true } },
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
          targetWorkItem: { select: { id: true, title: true, status: true, taskNumber: true, workItemType: { select: { name: true, color: true } }, space: { select: { id: true, name: true, key: true } } } },
          targetBug: { select: { id: true, title: true, status: true, severity: true, space: { select: { id: true, name: true } } } },
          targetTestCase: { select: { id: true, title: true, status: true, space: { select: { id: true, name: true } } } },
        },
      },
      linksTo: {
        where: { source: readable },
        include: {
          source: { select: { id: true, title: true, status: true, taskNumber: true, workItemType: { select: { name: true, color: true } }, space: { select: { id: true, name: true, key: true } } } },
        },
      },
      customFieldValues: {
        include: { customField: { select: { id: true, name: true, type: true, options: true } } },
      },
    },
  });
  if (!item?.parent) return item;
  // Item cha bị security level ẩn với người xem → không lộ tiêu đề.
  const parentVisible = await db.workItem.count({ where: { AND: [{ id: item.parent.id }, readable] } });
  return parentVisible > 0 ? item : { ...item, parent: null };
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

export async function createWorkItem(data: {
  title: string;
  description?: string;
  typeId?: string;
  status?: string;
  priority?: string;
  points?: number;
  parentId?: string;
  assigneeId?: string;
  /** Người phụ trách: không gửi → tự điền (src/lib/work-item-manager-model.ts), null → để trống. */
  managerId?: string | null;
  /** Bắt buộc (kiểm lúc chạy): item không thuộc space nào chỉ ADMIN xem được nên không cho tạo. */
  spaceId?: string;
  sprintId?: string;
  estimate?: number;
  deadline?: string;
  /** Hạn (ngày giờ) — OGS-61: Date / ISO; có thì ô deadline lấy theo ngày GMT+7. */
  deadlineAt?: string | Date | null;
  startDate?: string;
  endDate?: string;
  productId?: string;
  // CRM/Deal fields
  dealValue?: number;
  currency?: string;
  probability?: number;
  stageId?: string;
  customerId?: string;
  // Khai thác lead (Deal)
  profit?: number | null;
  leadSourceId?: string;
  leadById?: string;
  referrerName?: string | null;
  leadDate?: string;
  // Deal (OGS-60) — chỉ loại Deal; lossReason bắt buộc khi stage thuộc nhóm Lost (Cancel).
  serviceCategoryId?: string | null;
  channel?: "DIRECT" | "PMAX" | "" | null;
  expectedCloseDate?: string | null;
  followUpDate?: string | null;
  nextAction?: string | null;
  quoteUrl?: string | null;
  quoteVersion?: string | null;
  lossReason?: string | null;
  nmvTarget?: number | null;
  approvedBudget?: number | null;
  measureFrom?: string | null;
  measureTo?: string | null;
}) {
  const session = await requireAuth();
  // goalId KHÔNG nhận ở đây: goal chỉ gắn với Epic qua setEpicGoal (kiểm quyền + ghi activity). reporter = người gọi.
  // Luôn tạo thẳng vào Backlog (intake ACCEPTED); đề xuất ở Discovery đi qua proposeWorkItem.
  const input = parseInput(createWorkItemSchema, withoutIntakeFields(data));
  const spaceId = await assertSpaceAccess(session, input.spaceId, "create");
  const title = normalizeWorkItemTitle(input.title);
  const [typeId, parentId, sprintId, stageId, customerId, productId, assigneeId] = await Promise.all([
    assertOptionalSameSpaceFk(spaceId, "workItemType", input.typeId),
    assertOptionalSameSpaceFk(spaceId, "workItem", input.parentId, { visibleTo: session.user.id, label: "Item cha" }),
    assertOptionalSameSpaceFk(spaceId, "sprint", input.sprintId),
    assertOptionalSameSpaceFk(spaceId, "crmPipelineStage", input.stageId),
    assertOptionalSameSpaceFk(spaceId, "crmCustomer", input.customerId),
    assertProductId(input.productId),
    assertOptionalSpaceMemberUser(spaceId, input.assigneeId, "Người được giao"),
  ]);
  const typeName = await typeNameOf(typeId);
  const managerId = await managerForCreate(session, {
    spaceId,
    typeName,
    assigneeId: assigneeId ?? null,
    parentId: parentId ?? null,
    explicit: input.managerId,
  });
  // Deal (OGS-60): stage mặc định Pitching, luật lý do mất, người phụ trách deal; mã DEAL cấp trong transaction bên dưới.
  const deal = await dealCreatePlan(db, { spaceId, isDeal: typeName === "Deal", input, stageId: stageId ?? null, assigneeId: assigneeId ?? null });
  const itemStageId = deal ? deal.stageId : (stageId ?? null);
  const lead = await dealLeadDefaults(session, spaceId, typeId ?? null, customerId ?? null, input);
  // Bot (route agent) tạo việc con của Epic dự án → việc PO đề xuất, chờ người duyệt (lib/projects/plan-item.ts). Ghi cùng lúc tạo để
  // Agent Dev không kịp nhận việc chưa duyệt. Người tạo → null (việc người tạo không bao giờ bị plan chặn).
  const planState = currentAgentUserId() !== undefined && parentId ? await botPlanStateUnder(parentId) : null;

  const item = await db.$transaction(async (tx) => {
    const taskNumber = await nextTaskNumber(tx, spaceId);
    // backlogOrder không có unique → đọc 1 lần là đủ.
    const maxOrder = await tx.workItem.aggregate({ _max: { backlogOrder: true } });
    return tx.workItem.create({
      data: {
        title,
        spaceId,
        taskNumber,
        backlogOrder: (maxOrder._max.backlogOrder ?? 0) + 1,
        reporterId: session.user.id,
        intake: "ACCEPTED",
        description: input.description ?? null,
        typeId: typeId ?? null,
        status: input.status,
        priority: input.priority,
        points: input.points,
        parentId: parentId ?? null,
        assigneeId: assigneeId ?? null,
        managerId,
        sprintId: sprintId ?? null,
        estimate: input.estimate ?? null,
        deadline: input.deadline ?? null,
        // OGS-61: "Hạn (ngày giờ)" ghi luôn ô ngày cũ (ngày GMT+7).
        ...deadlineWrite(null, { deadline: input.deadline, deadlineAt: input.deadlineAt }),
        startDate: input.startDate ?? null,
        endDate: input.endDate ?? null,
        productId: productId ?? null,
        dealValue: input.dealValue ?? null,
        currency: input.currency ?? null,
        probability: input.probability ?? null,
        stageId: itemStageId,
        customerId: customerId ?? null,
        ...lead,
        ...(deal ? { ...deal.data, dealCode: await nextDealCode(tx, spaceId) } : {}),
        planState,
      },
    });
  });
  if (lead.leadDate && itemStageId) await syncLeadMilestones(item.id, itemStageId);

  if (typeId) await applyTypeDefaults(session, item.id, spaceId, typeId, { title, description: input.description ?? null, assigneeId: assigneeId ?? null });

  // Fire events for new work item
  const enterprise = await import("@/lib/enterprise-engine");
  await Promise.all([
    enterprise.runAutomation("work_item_created", spaceId, item.id, {
      status: item.status, priority: item.priority, typeId: item.typeId,
    }).catch(() => {}),
    enterprise.handleSlaStatusChange(item.id, item.status, spaceId, item.typeId, item.priority).catch(() => {}),
    enterprise.emitNotifications("item_created", spaceId, item.id, {
      actorId: session.user.id,
      assigneeId: item.assigneeId,
      reporterId: item.reporterId,
      title: `New work item: ${item.title}`,
      summary: item.title,
    }).catch(() => {}),
  ]);

  revalidatePath("/backlog");
  if (parentId) revalidatePath(`/work-items/${parentId}`);
  revalidatePath(`/spaces/${spaceId}`);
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
async function botPlanStateUnder(parentId: string): Promise<string | null> {
  return botCreatedPlanState((await db.spaceProjectEpic.count({ where: { workItemId: parentId } })) > 0);
}

async function typeNameOf(typeId: string | null | undefined): Promise<string | null> {
  if (!typeId) return null;
  return (await db.workItemType.findUnique({ where: { id: typeId }, select: { name: true } }))?.name ?? null;
}

type DealLeadFields = Partial<{
  profit: number | null; leadSourceId: string | null; leadById: string;
  referrerName: string | null; leadDate: Date; startDate: Date;
}>;

/**
 * Deal (loại "Deal"): field khai thác lead — mặc định Start Date = Ngày nhận lead = hôm nay, Người mang lead về = người tạo,
 * Nguồn lead lấy từ khách (docs/specs/CRM-lead-dashboard.md 6.5). Loại khác → không ghi gì.
 */
async function dealLeadDefaults(
  session: AuthSession,
  spaceId: string,
  typeId: string | null,
  customerId: string | null,
  input: { profit?: number | null; leadSourceId?: string | null; leadById?: string | null; referrerName?: string | null; leadDate?: Date | null; startDate?: Date | null },
): Promise<DealLeadFields> {
  if (!typeId) return {};
  const type = await db.workItemType.findUnique({ where: { id: typeId }, select: { name: true } });
  if (type?.name !== "Deal") return {};
  const [leadSourceId, leadById, customer] = await Promise.all([
    assertOptionalSameSpaceFk(spaceId, "crmLeadSource", input.leadSourceId),
    assertOptionalSpaceMemberUser(spaceId, input.leadById, "Người mang lead về"),
    customerId ? db.crmCustomer.findUnique({ where: { id: customerId }, select: { leadSourceId: true } }) : null,
  ]);
  // Start Date thay "Ngày nhận lead" (T.10-03): 2 cột luôn cùng ngày, mặc định hôm nay.
  const startDate = input.startDate ?? input.leadDate ?? vnDateFromYMD(vnToday());
  return {
    profit: input.profit ?? null,
    leadSourceId: leadSourceId ?? customer?.leadSourceId ?? null,
    leadById: leadById ?? session.user.id,
    referrerName: input.referrerName?.trim() || null,
    leadDate: startDate,
    startDate,
  };
}

/** Sau khi tạo: giá trị mặc định của custom field theo loại + bản ghi Bug cho item loại Bug. */
async function applyTypeDefaults(
  session: AuthSession,
  workItemId: string,
  spaceId: string,
  typeId: string,
  fields: { title: string; description: string | null; assigneeId: string | null },
) {
  const applicableCustomFields = await db.customField.findMany({
    where: {
      spaceId,
      entity: "work_item",
      defaultValue: { not: null },
      OR: [
        { workItemTypes: { none: {} } },
        { workItemTypes: { some: { workItemTypeId: typeId } } },
      ],
    },
    select: { id: true, defaultValue: true },
  });
  if (applicableCustomFields.length > 0) {
    await db.customFieldValue.createMany({
      data: applicableCustomFields
        .filter((f) => f.defaultValue != null)
        .map((f) => ({ customFieldId: f.id, workItemId, value: f.defaultValue as string })),
      skipDuplicates: true,
    });
  }

  // If type is "Bug", auto-create a linked Bug record
  const workItemType = await db.workItemType.findUnique({ where: { id: typeId }, select: { name: true } });
  if (!isBugWorkItemTypeName(workItemType?.name)) return;
  await db.bug.create({
    data: {
      title: fields.title,
      description: fields.description ?? "",
      environment: "BETA",
      severity: "MAJOR",
      status: "NEW",
      spaceId,
      workItemId,
      reporterId: session.user.id,
      assigneeId: fields.assigneeId,
    },
  });
  revalidatePath(`/spaces/${spaceId}/bugs`);
}

/** Cột @db.Date → "YYYY-MM-DD" cho activity log (so sánh / hiển thị ổn định); giá trị khác → chuỗi. */
function activityValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value);
}

const TRACKED_FIELDS = ["status", "priority", "assigneeId", "reporterId", "managerId", "parentId", "sprintId", "estimate", "deadline", "points", "title", "stageId"] as const;

/** Patch đã whitelist → data Prisma: FK phải thuộc đúng space của item, người được giao / báo cáo là thành viên space. */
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
      assertOptionalSpaceMemberUser(spaceId, patch.assigneeId, "Người được giao"),
      assertOptionalSpaceMemberUser(spaceId, patch.reporterId, "Người báo cáo"),
      assertOptionalSameSpaceFk(spaceId, "crmLeadSource", patch.leadSourceId),
      assertOptionalSpaceMemberUser(spaceId, patch.leadById, "Người mang lead về"),
    ]);
  const dealDates = await dealDatePatch(item.id, patch);
  // Deal (OGS-60): trường deal, luật Lost khi đổi stage, stageChangedAt, người phụ trách deal theo người được giao.
  const dealFields = await dealUpdatePatch(db, item.id, spaceId, patch, { stageId, assigneeId, typeId });
  const managerId = await managerOfPatch(session, item, patch, assigneeId);
  const riskFlag = await riskFlagData(item.id, patch);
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
  };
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
    select: { intake: true, status: true, priority: true, assigneeId: true, reporterId: true, managerId: true, parentId: true, sprintId: true, estimate: true, deadline: true, points: true, title: true, stageId: true, rootCause: true, solution: true, expectedSolveDate: true, planState: true, discoveryProjectId: true, description: true, typeId: true, atRisk: true, riskNote: true, deadlineAt: true },
  });
  if (!current) throw new ActionError(WORK_ITEM_NOT_FOUND);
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
  const write = (client: Prisma.TransactionClient | typeof db) =>
    client.workItem.update({ where: guardDelivery ? { id: target.id, ...IN_DELIVERY } : { id: target.id }, data: updateData });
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
      : write(db)
  ).catch(rethrowIntakeConflict);
  const approval = editApproval as EditApprovalOutcome | null;
  const item = approval?.approvedIds.includes(target.id) ? { ...written, planState: "da-duyet" } : written;
  if (approval) await finishEditApproval(approval);
  if (unlinkGoalId) await logGoalUnlinked(target.id, session.user.id, unlinkGoalId);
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
  if (patch.status === "DONE" && current.status !== "DONE") await closePipelineOnDone({ kind: "workItem", id: target.id, spaceId: item.spaceId }, session.user.id);

  // Đổi stage qua form sửa → mốc Qualified / Won / Lost như khi kéo thẻ.
  if (updateData.stageId !== undefined && current.stageId !== item.stageId) await syncLeadMilestones(target.id, item.stageId);

  // Sync linked Bug status when story status changes
  if (patch.status) {
    const linkedBug = await db.bug.findUnique({ where: { workItemId: target.id } });
    if (linkedBug) {
      const statusMap = { TODO: "NEW", IN_PROGRESS: "IN_PROGRESS", DONE: "RESOLVED" } as const;
      const bugStatus = statusMap[patch.status];
      if (bugStatus !== linkedBug.status) {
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
        },
      ).catch(() => {}),
    ]);
  }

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
    select: { id: true, title: true, specHtml: true, taskNumber: true, space: { select: { key: true } } },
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
export async function moveWorkItemToStage(id: string, stageId: string | null, lossReason?: string | null) {
  const session = await requireAuth();
  const target = await assertWorkItemAccess(session, id, "edit");
  const nextStageId = (await assertOptionalSameSpaceFk(target.spaceId, "crmPipelineStage", stageId)) ?? null;
  const reasonInput = parseInput(moveLossReasonSchema, lossReason);
  const current = await db.workItem.findUnique({ where: { id: target.id }, select: { stageId: true, typeId: true, lossReason: true } });
  const dealData: Prisma.WorkItemUncheckedUpdateInput = {};
  if (current && current.stageId !== nextStageId && (await isDealType(db, current.typeId))) {
    const reason = reasonInput === undefined ? current.lossReason : cleanText(reasonInput);
    await assertDealLossReason(db, nextStageId, reason);
    dealData.stageChangedAt = new Date();
    if (reasonInput !== undefined && reason) dealData.lossReason = reason;
  }
  const item = await db.workItem.update({ where: { id: target.id }, data: { stageId: nextStageId, ...dealData } });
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
  // Mọi subtask đã Xong → việc cha tự Xong (owner 2026-11-03).
  if (patch.status === "DONE" && subtask.status !== "DONE") await closePipelineOnDone({ kind: "subtask", id: subtask.id, parentId: workItem.id, spaceId: workItem.spaceId }, session.user.id);
  if (patch.status !== undefined) await completeParentIfChecklistDone(workItem.id);
  revalidatePath(`/work-items/${workItem.id}`);
  return updated;
}

export async function deleteSubItem(id: string) {
  const session = await requireAuth();
  const { subtask, workItem } = await assertSubtaskAccess(session, id, "delete");
  await db.subtask.delete({ where: { id: subtask.id } });
  // Xoá subtask dở cuối cùng → phần còn lại đều Xong → việc cha tự Xong.
  await completeParentIfChecklistDone(workItem.id);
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

export async function bulkUpdateStatusAction(ids: string[], status: string) {
  const session = await requireAuth();
  const itemIds = assertIdArray(ids, BACKLOG_IDS_MAX, "Danh sách work item");
  const nextStatus = parseInput(bulkStatusSchema, status);
  if (itemIds.length === 0) return;
  await assertCanEditIds(session, itemIds);
  // Discovery: item chưa quyết định làm không rời TO DO (WHERE IN_DELIVERY chặn cả lần đua với "Đưa về Discovery";
  // item chưa ACCEPTED luôn ở TO DO nên bỏ qua chúng không làm sai kết quả).
  await assertInDelivery(itemIds, { status: nextStatus });
  // CHỦ ĐÍCH: bulk chỉ đổi status. KHÁC updateWorkItem (single) ở chỗ
  // KHÔNG sync linked Bug status, KHÔNG chạy SLA, KHÔNG emit notification — để tránh
  // N lần side-effect nặng/khó đảm bảo nhất quán trong 1 batch. Nếu cần các side-effect này
  // cho bulk, tách applyStatusSideEffects() dùng chung từ updateWorkItem rồi loop best-effort.
  // Goal nhập tay (Goal v2) → work item KHÔNG còn tác động tới goal.
  // Người duyệt đổi trạng thái việc PO đề xuất chờ duyệt = Duyệt (plan-edit-approve.ts).
  await writeWithEditApproval(session, itemIds, { status: nextStatus }, (client) =>
    client.workItem.updateMany({ where: { id: { in: itemIds }, ...IN_DELIVERY }, data: { status: nextStatus } }),
  );
  if (nextStatus === "DONE") {
    const done = await db.workItem.findMany({ where: { id: { in: itemIds }, status: "DONE" }, select: { id: true, spaceId: true } });
    await closePipelinesOnDone(done, session.user.id);
  }
  revalidatePath("/spaces");
}

// Subtask aliases (subtask is still correct domain term for work item children)
export const createSubtask = createSubItem;
export const updateSubtask = updateSubItem;
export const deleteSubtask = deleteSubItem;
