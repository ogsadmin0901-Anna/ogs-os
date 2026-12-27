"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { canViewGoalsUser } from "@/lib/goal-access";
import { ActionError } from "@/lib/action-error";
import { normalizeWorkItemTitle } from "@/lib/work-item-title";
import { changeDiscoveryProject, loadDiscoveryInfo } from "@/lib/discovery-info";
import { proposalDescriptionHtml } from "@/lib/intake-brief";
import { parseInput } from "@/lib/validations/goal";
import {
  assertIdArray,
  assertOptionalSameSpaceFk,
  assertWorkItemAccess,
  assertSameSpaceFk,
  assertSpaceAccess,
  getSpaceAccess,
  loadVisibleWorkItem,
  readableWorkItemWhere,
  workItemDeniedReason,
  type AuthzSession,
} from "@/lib/authz";
import { canViewProjectId, readableProjectIds } from "@/lib/projects/project-access";
import { PROJECT_PRIVATE_MESSAGE } from "@/lib/projects/project-visibility";
import {
  ACCEPTED_RECENT_DAYS,
  availableIntakeActions,
  canBeProposed,
  DISCOVERY_LIST_MAX,
  DISCOVERY_SECTIONS,
  DISCOVERY_SPACE_TYPE,
  emptyIntakeCounts,
  INTAKE_BULK_MAX,
  INTAKE_CONFLICT,
  INTAKE_ITEM_SELECT,
  INTAKE_TRANSITIONS,
  intakeItemKey,
  isStampedDecision,
  PROPOSE_TYPE_DENIED,
  RANKED_SECTIONS,
  sendBackBlocker,
  type DiscoveryItems,
  type DiscoveryLists,
  type IntakeItem,
  type DiscoverySection,
  type IntakeCounts,
  type IntakeDecisionInfo,
  type IntakeDecisionResult,
  type ProposeWorkItemResult,
} from "@/lib/intake";
import {
  DISCOVERY_FILTER_NONE,
  discoveryFiltersSchema,
  intakeDecisionSchema,
  proposeWorkItemSchema,
  type DiscoveryFiltersInput,
  type IntakeDecisionInput,
  type ProposeWorkItemInput,
} from "@/lib/validations/intake";
import {
  acceptedRecentSince,
  applyCustomFieldDefaults,
  countStartedSubtasks,
  countTimeBlocks,
  decisionRowKey,
  discoverySectionWhere,
  hideInvisibleParents,
  loadDecisionTargets,
  nextSpaceTaskNumber,
  runIntakeEffects,
  topProposedBacklogOrder,
} from "@/lib/intake-access";
import {
  acceptProjectPlan,
  assertDecisionAllowed,
  assertHumanDecider,
  decisionActivities,
  decisionData,
  decisionGuard,
  placeDecidedItems,
} from "@/lib/intake-decide";
import { managerForCreate } from "@/lib/work-item-manager";

// Tab Discovery của space SCRUM: đề xuất User Story (intake PROPOSED), quyết định Làm ngay / Tiếp theo / Để sau /
// Không làm / Mở lại / Đưa về.
// Luật thuần: @/lib/intake. Quyền (docs/AUTHZ.md, docs/SPACE-ROLES.md): đề xuất = "issue.create" của space; quyết định =
// "issue.decide" của space (vai trò — mặc định Owner / Quản lý / Thành viên); xếp hạng / đổi Epic = sửa item (của mình:
// "issue.edit_own", của người khác: "issue.edit");
// đọc = thành viên + security level. Thiết kế: docs/discovery-intake.md.

const DISCOVERY_SCRUM_ONLY = "Discovery chỉ có ở space Scrum";
/** Transaction quyết định hàng loạt (≤ 100 item, ~4 query) — rộng hơn mặc định 5 s vì DB dev ở xa. */
const DECISION_TX_TIMEOUT_MS = 15_000;

function revalidateSpace(spaceId: string): void {
  // "layout": cả badge tab Discovery ở layout lẫn mọi trang con (Backlog, Discovery, Timeline…).
  revalidatePath(`/spaces/${spaceId}`, "layout");
}

async function spaceTypeAndKey(spaceId: string): Promise<{ type: string; key: string }> {
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { type: true, key: true } });
  if (!space) throw new ActionError("Space không tồn tại");
  return space;
}

/** Epic cha của đề xuất: cùng space, người gọi xem được, và đúng là Epic. Trả kèm sản phẩm của Epic (null nếu chưa gắn). */
async function assertEpicParent(
  session: AuthzSession,
  spaceId: string,
  parentId: string | null,
): Promise<{ id: string; productId: string | null } | null> {
  const id = await assertOptionalSameSpaceFk(spaceId, "workItem", parentId, { visibleTo: session.user.id, label: "Epic" });
  if (!id) return null;
  const parent = await db.workItem.findUnique({ where: { id }, select: { productId: true, workItemType: { select: { name: true } } } });
  if (parent?.workItemType?.name !== "Epic") throw new ActionError("Item cha của User Story phải là một Epic");
  return { id, productId: parent.productId };
}

async function assertProduct(productId: string | null): Promise<string | null> {
  if (!productId) return null;
  const product = await db.product.findUnique({ where: { id: productId }, select: { id: true } });
  if (!product) throw new ActionError("Sản phẩm không tồn tại");
  return product.id;
}

/** Dự án gắn sẵn cho mục Discovery: phải thuộc cùng space (như changeDiscoveryProject / createDiscoveryForAgent). */
async function assertDiscoveryProject(
  session: AuthzSession,
  spaceId: string,
  projectId: string | null,
): Promise<{ id: string; name: string; productId: string | null } | null> {
  if (!projectId) return null;
  const project = await db.spaceProject.findFirst({ where: { id: projectId, spaceId }, select: { id: true, name: true, productId: true } });
  if (!project) throw new ActionError("Dự án không thuộc space này");
  // Dự án Riêng tư người gọi không xem được (EXC-1788) → không gắn được.
  if (!(await canViewProjectId(session, project.id))) throw new ActionError(PROJECT_PRIVATE_MESSAGE);
  return project;
}

/**
 * Tạo User Story ở Discovery (intake PROPOSED, status TODO, ưu tiên mặc định, reporter = người gọi, không sprint / version).
 * Quyền "create" của space; chỉ space SCRUM và loại qua canBeProposed. Không chạy automation / SLA / thông báo — các việc
 * đó chạy khi Làm ngay (decideIntake ACCEPT). Thứ tự: ĐẦU danh sách "Cần quyết định".
 * Mô tả = mỗi dòng 1 đoạn <p> (escape). Epic có sản phẩm → sản phẩm theo Epic. `discoveryProjectId` (tuỳ chọn) = ô Dự án của mục (cùng
 * space; ghi lịch sử "discoveryProject" như createDiscoveryForAgent).
 */
export async function proposeWorkItem(input: ProposeWorkItemInput): Promise<ProposeWorkItemResult> {
  const session = await requireAuth();
  const data = parseInput(proposeWorkItemSchema, input);
  const spaceId = await assertSpaceAccess(session, data.spaceId, "create");
  const space = await spaceTypeAndKey(spaceId);
  if (space.type !== DISCOVERY_SPACE_TYPE) throw new ActionError(DISCOVERY_SCRUM_ONLY);

  const typeId = await assertSameSpaceFk(spaceId, "workItemType", data.typeId);
  const type = await db.workItemType.findUnique({ where: { id: typeId }, select: { name: true } });
  if (!canBeProposed(type?.name, space.type)) throw new ActionError(PROPOSE_TYPE_DENIED);
  const [epic, chosenProductId, project] = await Promise.all([
    assertEpicParent(session, spaceId, data.parentId),
    assertProduct(data.productId),
    assertDiscoveryProject(session, spaceId, data.discoveryProjectId),
  ]);
  const parentId = epic?.id ?? null;
  const productId = epic?.productId ?? chosenProductId ?? project?.productId ?? null;
  const title = normalizeWorkItemTitle(data.title);
  const description = proposalDescriptionHtml(data.description);
  // Người phụ trách mặc định = người đề xuất (chưa giao ai) — work-item-manager-model.ts.
  const managerId = await managerForCreate(session, { spaceId, typeName: type?.name ?? null, assigneeId: null, parentId, explicit: undefined });

  const item = await db.$transaction(async (tx) => {
    const taskNumber = await nextSpaceTaskNumber(tx, spaceId);
    const backlogOrder = await topProposedBacklogOrder(tx, spaceId);
    const created = await tx.workItem.create({
      data: {
        title,
        spaceId,
        taskNumber,
        backlogOrder,
        typeId,
        parentId,
        productId,
        description,
        status: "TODO",
        reporterId: session.user.id,
        managerId,
        intake: "PROPOSED",
        discoveryProjectId: project?.id ?? null,
      },
      select: { id: true, taskNumber: true },
    });
    await applyCustomFieldDefaults(tx, created.id, spaceId, typeId);
    await tx.taskActivity.createMany({
      data: [
        { workItemId: created.id, userId: session.user.id, field: "intake", oldValue: null, newValue: "PROPOSED" },
        ...(project ? [{ workItemId: created.id, userId: session.user.id, field: "discoveryProject", oldValue: null, newValue: project.name }] : []),
      ],
    });
    return created;
  });

  revalidateSpace(spaceId);
  return { id: item.id, key: intakeItemKey(space.key, item.taskNumber), spaceId };
}

/**
 * Quyết định cho 1..100 item cùng space (bảng INTAKE_TRANSITIONS):
 *  - ACCEPT (Cần quyết định / Tiếp theo / Để sau → Làm ngay): xuống cuối Backlog; ghi chú tuỳ chọn.
 *  - PLAN_NEXT / PLAN_LATER (đổi giữa Cần quyết định / Tiếp theo / Để sau): xuống cuối mục đích, ghi ai + lúc nào.
 *  - UNPLAN (Tiếp theo / Để sau → Cần quyết định): lên đầu "Cần quyết định".
 *  - DECLINE (→ Không làm): lý do bắt buộc (3–500 ký tự). REOPEN (Không làm → Cần quyết định): xoá lý do (History giữ).
 *  - SEND_BACK (Làm ngay → Cần quyết định): chỉ khi sendBackBlocker = null (kể cả subtask chưa bắt đầu); lên đầu.
 * Quyền: xem được từng item + "issue.decide" trong space (vai trò — mặc định Owner / Quản lý / Thành viên); bot không bao giờ quyết.
 * ACCEPT cần dự án: mục chưa gắn dự án nhận `projectId` (chọn trong hộp quyết); space có dự án mà không chọn → ActionError
 * (acceptProjectBlocker). Mục có dự án → Agent lên plan của dự án nhận (GET /api/agent/v1/discovery?scope=adopt).
 * Optimistic: item nào không còn ở 1 trạng thái `from` (người khác vừa đổi) → ActionError(INTAKE_CONFLICT), cả lô huỷ. Tác dụng phụ
 * chạy sau commit.
 */
export async function decideIntake(input: IntakeDecisionInput): Promise<IntakeDecisionResult> {
  const session = await requireAuth();
  await assertHumanDecider(session);
  const parsed = parseInput(intakeDecisionSchema, input);
  const { decision } = parsed;
  const ids = assertIdArray(parsed.ids, INTAKE_BULK_MAX, "Danh sách mục");
  const note = isStampedDecision(decision) ? parsed.note : null;
  const { spaceId, rows } = await loadDecisionTargets(session, ids);
  await assertDecisionAllowed(decision, rows);
  const accept = await acceptProjectPlan(session, decision, spaceId, rows, parsed.decision === "ACCEPT" ? parsed.projectId : null);

  const now = new Date();
  await db.$transaction(
    async (tx) => {
      const { count } = await tx.workItem.updateMany({
        where: { AND: [{ id: { in: ids } }, decisionGuard(decision)] },
        data: decisionData(decision, session.user.id, note, now),
      });
      if (count !== ids.length) throw new ActionError(INTAKE_CONFLICT);
      if (accept.projectId && accept.assignIds.length > 0) {
        await tx.workItem.updateMany({
          where: { id: { in: accept.assignIds }, discoveryProjectId: null },
          data: { discoveryProjectId: accept.projectId },
        });
        await tx.taskActivity.createMany({
          data: accept.assignIds.map((id) => ({
            workItemId: id, userId: session.user.id, field: "discoveryProject", oldValue: null, newValue: accept.projectName,
          })),
        });
      }
      await placeDecidedItems(tx, decision, spaceId, ids);
      await tx.taskActivity.createMany({ data: decisionActivities(decision, rows, session.user.id, note) });
    },
    { timeout: DECISION_TX_TIMEOUT_MS },
  );

  await runIntakeEffects(decision, { spaceId, actorId: session.user.id, rows, note });
  revalidateSpace(spaceId);
  const to = INTAKE_TRANSITIONS[decision].to;
  return {
    decision,
    spaceId,
    updated: rows.map((row) => ({ id: row.id, key: decisionRowKey(row), intake: to, from: row.intake })),
  };
}

function discoveryFilterWhere(input: DiscoveryFiltersInput | undefined): Prisma.WorkItemWhereInput[] {
  if (!input) return [];
  const f = parseInput(discoveryFiltersSchema, input);
  const and: Prisma.WorkItemWhereInput[] = [];
  if (f.query) and.push({ title: { contains: f.query, mode: "insensitive" } });
  if (f.epicId) and.push({ parentId: f.epicId === DISCOVERY_FILTER_NONE ? null : f.epicId });
  if (f.typeId) and.push({ typeId: f.typeId });
  if (f.assigneeId) and.push({ assigneeId: f.assigneeId === DISCOVERY_FILTER_NONE ? null : f.assigneeId });
  return and;
}

/** Đếm 5 mục: 1 groupBy theo intake (trừ Làm ngay) + 1 count "Đã vào Backlog" gần đây. */
async function countSections(base: Prisma.WorkItemWhereInput[], acceptedSince: Date): Promise<IntakeCounts> {
  const [groups, acceptedRecent] = await Promise.all([
    db.workItem.groupBy({ by: ["intake"], where: { AND: [...base, { intake: { not: "ACCEPTED" } }] }, _count: { _all: true } }),
    db.workItem.count({ where: { AND: [...base, discoverySectionWhere("acceptedRecent", acceptedSince)] } }),
  ]);
  const byIntake = new Map(groups.map((group) => [group.intake, group._count._all]));
  return {
    proposed: byIntake.get("PROPOSED") ?? 0,
    next: byIntake.get("NEXT") ?? 0,
    later: byIntake.get("LATER") ?? 0,
    acceptedRecent,
    declined: byIntake.get("DECLINED") ?? 0,
  };
}

const RANK_ORDER: Prisma.WorkItemOrderByWithRelationInput[] = [{ backlogOrder: "asc" }, { createdAt: "asc" }];
const DECIDED_DESC: Prisma.WorkItemOrderByWithRelationInput[] = [{ intakeDecidedAt: { sort: "desc", nulls: "last" } }, { id: "asc" }];

/**
 * Dữ liệu tab Discovery của space SCRUM (thành viên space; security level áp cho từng item):
 *  - proposed / next / later: "Cần quyết định" · "Tiếp theo" · "Để sau", theo backlogOrder (kéo thả xếp hạng bằng
 *    reorderBacklog);
 *  - acceptedRecent: "Đã vào Backlog" trong ACCEPTED_RECENT_DAYS ngày, mới nhất trước, kèm sprint;
 *  - declined: "Không làm", mới nhất trước, kèm lý do.
 * Mỗi mục tối đa DISCOVERY_LIST_MAX dòng; counts là số thật. `filters` (tuỳ chọn) lọc phía server.
 * Space không phải SCRUM → ActionError (trang phải notFound() trước).
 */
export async function getDiscoveryItems(spaceId: string, filters?: DiscoveryFiltersInput): Promise<DiscoveryItems> {
  const session = await requireAuth();
  const access = await getSpaceAccess(session, spaceId);
  const space = await spaceTypeAndKey(access.spaceId);
  if (space.type !== DISCOVERY_SPACE_TYPE) throw new ActionError(DISCOVERY_SCRUM_ONLY);

  const acceptedSince = acceptedRecentSince(ACCEPTED_RECENT_DAYS);
  const base: Prisma.WorkItemWhereInput[] = [
    readableWorkItemWhere(session),
    { spaceId: access.spaceId },
    ...discoveryFilterWhere(filters),
  ];
  const list = async (section: DiscoverySection) => hideInvisibleParents(session, await db.workItem.findMany({
    where: { AND: [...base, discoverySectionWhere(section, acceptedSince)] },
    select: INTAKE_ITEM_SELECT,
    orderBy: RANKED_SECTIONS.has(section) ? RANK_ORDER : DECIDED_DESC,
    take: DISCOVERY_LIST_MAX,
  }));

  const [rows, counts] = await Promise.all([Promise.all(DISCOVERY_SECTIONS.map(list)), countSections(base, acceptedSince)]);
  // Nhãn "Dự án" trên dòng: dự án Riêng tư người xem không có quyền → không hiện tên (EXC-1788 mục 9; việc vẫn hiện — G1).
  const [readableProjects, canViewGoals] = await Promise.all([
    readableProjectIds(session, rows.flat().map((r) => r.discoveryProjectId)),
    canViewGoalsUser(session.user.id),
  ]);
  // OGS-267: goal của Epic cha chỉ CEO thấy.
  const hideGoal = (r: IntakeItem): IntakeItem => (!canViewGoals && r.parent?.goal ? { ...r, parent: { ...r.parent, goal: null } } : r);
  const hideProject = (items: IntakeItem[]): IntakeItem[] =>
    items.map((r) => hideGoal(r.discoveryProject && !readableProjects.has(r.discoveryProject.id) ? { ...r, discoveryProject: null } : r));
  const lists = Object.fromEntries(DISCOVERY_SECTIONS.map((section, i) => [section, hideProject(rows[i])])) as DiscoveryLists;
  // Cờ UI = đúng luật server: quyết định (decideIntake) = "issue.decide"; xếp hạng (reorderBacklog) / đổi Epic = "issue.edit"
  // (mọi việc) hoặc "issue.edit_own" (việc của mình).
  return {
    ...lists,
    counts,
    canEdit: access.canDecide,
    canRank: access.canEdit,
    canRankOwn: access.canEditOwn,
    canCreate: access.canCreate,
  };
}

/** Đếm 5 mục (badge tab Discovery ở layout). Thành viên space; space không phải SCRUM → 0 hết. Lọc security level. */
export async function getIntakeCounts(spaceId: string): Promise<IntakeCounts> {
  const session = await requireAuth();
  const sid = await assertSpaceAccess(session, spaceId, "read");
  const space = await spaceTypeAndKey(sid);
  if (space.type !== DISCOVERY_SPACE_TYPE) return emptyIntakeCounts();
  return countSections([readableWorkItemWhere(session), { spaceId: sid }], acceptedRecentSince(ACCEPTED_RECENT_DAYS));
}

/**
 * Trạng thái Discovery của 1 item + các nút người xem bấm được (thanh intake trên panel, menu "Đưa về Discovery").
 * Server quyết định (cùng kiểu getWorkItemDeleteInfo): đếm lịch Calendar, Bug liên kết, quyền "issue.decide".
 * Không có / không xem được → WORK_ITEM_NOT_FOUND.
 */
export async function getIntakeDecisionInfo(workItemId: string): Promise<IntakeDecisionInfo> {
  const session = await requireAuth();
  const item = await loadVisibleWorkItem(session, workItemId);
  const [row, timeBlocks, startedSubtasks, deniedReason] = await Promise.all([
    db.workItem.findUniqueOrThrow({
      where: { id: item.id },
      select: {
        intake: true,
        intakeNote: true,
        intakeDecidedAt: true,
        createdAt: true,
        intakeDecidedBy: { select: { id: true, name: true } },
        reporter: { select: { id: true, name: true } },
        workItemType: { select: { name: true } },
        space: { select: { type: true, key: true } },
        linkedBug: { select: { id: true } },
      },
    }),
    countTimeBlocks([item.id]),
    countStartedSubtasks([item.id]),
    workItemDeniedReason(session, item, "issue.decide"),
  ]);
  const check = {
    intake: row.intake,
    status: item.status,
    sprintId: item.sprintId,
    releaseId: item.releaseId,
    typeName: row.workItemType?.name,
    spaceType: row.space?.type,
    timeBlockCount: timeBlocks.get(item.id) ?? 0,
    hasLinkedBug: row.linkedBug !== null,
    startedSubtaskCount: startedSubtasks.get(item.id) ?? 0,
  };
  const eligible = canBeProposed(check.typeName, check.spaceType);
  const canEdit = deniedReason === null;
  const discovery = await loadDiscoveryInfo(session, item, eligible);
  return {
    id: item.id,
    key: intakeItemKey(row.space?.key, item.taskNumber),
    intake: row.intake,
    note: row.intakeNote,
    decidedAt: row.intakeDecidedAt,
    decidedBy: row.intakeDecidedBy,
    proposedBy: row.reporter,
    proposedAt: row.createdAt,
    eligible,
    canEdit,
    actions: availableIntakeActions(check, canEdit),
    sendBackReason: row.intake === "ACCEPTED" && eligible ? sendBackBlocker(check) : null,
    discovery,
  };
}

/**
 * Ô "Dự án" của mục Discovery (spec 2026-11-10 mục 4.4): dự án mục chấm điểm cho — Agent lên plan của dự án chấm và (khi Làm ngay) đưa
 * vào dự án. Quyền sửa mục; mục đã Làm ngay: chỉ người có quyền quyết + mục đi qua Discovery (changeDiscoveryProject). Đổi dự án xoá điểm
 * PO. `projectId` null = chưa rõ.
 */
export async function setDiscoveryProject(input: { workItemId: string; projectId: string | null }): Promise<void> {
  const session = await requireAuth();
  const item = await assertWorkItemAccess(session, input?.workItemId, "edit");
  const spaceId = item.spaceId;
  if (!spaceId) throw new ActionError("Mục này không thuộc space nào — không dùng Discovery được");
  const projectId = typeof input.projectId === "string" && input.projectId ? input.projectId : null;
  if (await changeDiscoveryProject(session, { ...item, spaceId }, projectId)) revalidateSpace(spaceId);
}
