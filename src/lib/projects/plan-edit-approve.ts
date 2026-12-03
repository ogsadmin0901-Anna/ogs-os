import "server-only";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { invalidateCache } from "@/lib/cache";
import type { AuthzSession } from "@/lib/authz";
import { notifyNeedsHuman } from "@/lib/agent/needs-human-notify";
import { approvingEditFields, EDIT_APPROVAL_NOTE, editApproval, toPlanItemState } from "@/lib/projects/plan-item";
import { isAgentCaller, isPlanReviewer } from "@/lib/projects/plan-review";
import { applyPlanReview, lockWorkItems, PLAN_ITEM_SELECT, planItemFacts, type PlannedReview, type PlanItemRow, type StuckItem } from "@/lib/projects/plan-approve";

// "Người sửa / giao việc chờ duyệt = Duyệt" (owner 2026-11-18, luật thuần editApproval ở plan-item.ts). Người duyệt của dự án (PIC / admin,
// người thật — isPlanReviewer) sửa 1 trường APPROVING_EDIT_FIELDS của việc PO đề xuất đang chờ duyệt / cần sửa qua thao tác thường (form
// việc, đổi sprint, đổi trạng thái…) → việc thành da-duyet trong CÙNG transaction với câu sửa, đúng như bấm Duyệt (applyPlanReview: ghi
// người duyệt, lịch sử "Đã duyệt — người sửa việc", chuyển Agent Dev khi giao bot, báo "Cần người"). Epic cha còn chờ duyệt → duyệt luôn
// Epic nếu người sửa duyệt được Epic, không thì giữ nguyên. Người không có quyền duyệt sửa → chỉ ghi phần sửa như cũ. Bot không bao giờ.

/** plan_state chờ người duyệt — chỉ những việc này mới có thể được duyệt khi sửa. */
export const PENDING_PLAN_STATES = ["de-xuat", "can-sua"] as const;

export function isPendingPlanState(state: string | null | undefined): boolean {
  return state === "de-xuat" || state === "can-sua";
}

const ROW_SELECT = {
  ...PLAN_ITEM_SELECT,
  spaceId: true,
  projectGroup: { select: { projectId: true, project: { select: { ownerId: true } } } },
} satisfies Prisma.WorkItemSelect;

type EditRow = Prisma.WorkItemGetPayload<{ select: typeof ROW_SELECT }>;

export interface EditApprovalOutcome {
  /** Id việc (gồm Epic cha) vừa duyệt. */
  approvedIds: string[];
  stuck: StuckItem[];
  spaceIds: string[];
}

const NOTHING: EditApprovalOutcome = { approvedIds: [], stuck: [], spaceIds: [] };

/** Người gọi là người duyệt của dự án `projectId` (nhớ theo lượt). */
function reviewerCheck(session: AuthzSession): (project: EditRow["projectGroup"]) => Promise<boolean> {
  const cache = new Map<string, Promise<boolean>>();
  return (group) => {
    if (!group) return Promise.resolve(false);
    const hit = cache.get(group.projectId);
    if (hit) return hit;
    const next = isPlanReviewer(session, { ownerId: group.project.ownerId });
    cache.set(group.projectId, next);
    return next;
  };
}

/** Việc cần duyệt khi người gọi sửa `item` (Epic cha trước nếu phải duyệt kèm) + dự án của chúng; null = không duyệt. */
async function decideEditApproval(
  item: EditRow,
  parent: EditRow | undefined,
  canReview: (group: EditRow["projectGroup"]) => Promise<boolean>,
): Promise<{ projectId: string; rows: EditRow[] } | null> {
  const facts = planItemFacts(item);
  const group = facts.isEpic ? item.projectGroup : (parent?.projectGroup ?? null);
  if (!group) return null;
  const plan = editApproval({
    state: facts.state,
    isEpic: facts.isEpic,
    parentState: toPlanItemState(parent?.planState),
    canReview: await canReview(group),
    canReviewParent: parent ? await canReview(parent.projectGroup ?? group) : false,
    approvingEdit: true,
  });
  if (!plan.approveItem) return null;
  return { projectId: group.projectId, rows: plan.approveParent && parent ? [parent, item] : [item] };
}

/**
 * Gợi ý trên panel việc ("Sửa hoặc giao việc này = duyệt"): người xem sửa trường duyệt-khi-sửa thì việc được duyệt không (chỉ đọc).
 * Việc không chờ duyệt / người xem không duyệt được → false.
 */
export async function editWouldApprove(session: AuthzSession, workItemId: string): Promise<boolean> {
  const item = await db.workItem.findFirst({
    where: { id: workItemId, planState: { in: [...PENDING_PLAN_STATES] } },
    select: ROW_SELECT,
  });
  if (!item || (await isAgentCaller(session))) return false;
  const parent = item.parentId ? await db.workItem.findUnique({ where: { id: item.parentId }, select: ROW_SELECT }) : null;
  return (await decideEditApproval(item, parent ?? undefined, reviewerCheck(session))) !== null;
}

/**
 * Trong transaction của câu sửa (gọi SAU câu sửa — việc giao bot mới được tính khi chuyển Agent Dev): duyệt các việc `ids` mà người gọi
 * vừa sửa trường duyệt-khi-sửa. Người gọi đã lọc `ids` = việc chờ duyệt / cần sửa có trường đổi (approvingEditFields). Trả việc "Cần người"
 * để báo SAU transaction (finishEditApproval).
 */
export async function approveOnHumanEdit(
  tx: Prisma.TransactionClient,
  session: AuthzSession,
  ids: readonly string[],
): Promise<EditApprovalOutcome> {
  if (ids.length === 0 || (await isAgentCaller(session))) return NOTHING;
  await lockWorkItems(tx, ids);
  const items = await tx.workItem.findMany({
    where: { id: { in: [...ids] }, planState: { in: [...PENDING_PLAN_STATES] } },
    select: ROW_SELECT,
  });
  if (items.length === 0) return NOTHING;
  const parentIds = [...new Set(items.flatMap((i) => (i.parentId ? [i.parentId] : [])))];
  await lockWorkItems(tx, parentIds);
  const parents = new Map(
    (await tx.workItem.findMany({ where: { id: { in: parentIds } }, select: ROW_SELECT })).map((p) => [p.id, p]),
  );
  const canReview = reviewerCheck(session);
  // Theo dự án: Epic duyệt trước việc con, mỗi id 1 lần.
  const byProject = new Map<string, { planned: PlannedReview[]; rows: Map<string, PlanItemRow> }>();
  const add = (projectId: string, row: EditRow) => {
    const entry = byProject.get(projectId) ?? { planned: [], rows: new Map<string, PlanItemRow>() };
    byProject.set(projectId, entry);
    if (entry.rows.has(row.id)) return;
    const f = planItemFacts(row);
    entry.rows.set(row.id, row);
    entry.planned.push({ id: row.id, from: f.state, to: "da-duyet", isEpic: f.isEpic });
  };
  const spaceIds = new Set<string>();
  for (const item of items) {
    const parent = item.parentId ? parents.get(item.parentId) : undefined;
    const decision = await decideEditApproval(item, parent, canReview);
    if (!decision) continue;
    for (const row of decision.rows) add(decision.projectId, row);
    if (item.spaceId) spaceIds.add(item.spaceId);
  }
  const now = new Date();
  const approvedIds: string[] = [];
  const stuck: StuckItem[] = [];
  for (const [projectId, { planned, rows }] of byProject) {
    // Epic trước (US con chuyển Agent Dev khi Epic đã duyệt).
    const ordered = [...planned.filter((p) => p.isEpic), ...planned.filter((p) => !p.isEpic)];
    const r = await applyPlanReview(tx, session, { projectId, action: "approve", planned: ordered, rows, now, historyNote: EDIT_APPROVAL_NOTE });
    approvedIds.push(...r.applied.map((p) => p.id));
    stuck.push(...r.stuck);
  }
  return { approvedIds, stuck, spaceIds: approvedIds.length > 0 ? [...spaceIds] : [] };
}

/** Sau transaction: báo việc "Cần người" vừa duyệt (lỗi chỉ ghi log) + làm mới trang dự án / space. */
export async function finishEditApproval(outcome: EditApprovalOutcome): Promise<void> {
  for (const item of outcome.stuck) await notifyNeedsHuman({ workItemId: item.id }, null, item.code, null);
  for (const spaceId of outcome.spaceIds) {
    // Việc vừa duyệt hiện ở sprint PO đã đặt (danh sách sprint có cache 30 giây).
    await invalidateCache(`sprints:${spaceId}`);
    revalidatePath(`/spaces/${spaceId}`, "layout");
  }
}

/**
 * Việc trong `ids` đang chờ duyệt / cần sửa mà `patch` (cùng 1 bản sửa cho mọi việc — đổi sprint / trạng thái hàng loạt) thật sự đổi trường
 * duyệt-khi-sửa. Đọc trước câu sửa — không có việc nào thì người gọi giữ đường ghi cũ (không mở transaction).
 */
export async function proposalsChangedBy(ids: readonly string[], patch: Readonly<Record<string, unknown>>): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await db.workItem.findMany({
    where: { id: { in: [...ids] }, planState: { in: [...PENDING_PLAN_STATES] } },
    select: { id: true, title: true, description: true, specHtml: true, assigneeId: true, sprintId: true, points: true, deadline: true, estimate: true, priority: true, typeId: true, status: true },
  });
  return rows.filter((r) => approvingEditFields(r, patch).length > 0).map((r) => r.id);
}

type WriteClient = Prisma.TransactionClient | typeof db;

/**
 * Ghi 1 bản sửa (`write`) cho các việc `ids` với cùng `patch` (đổi sprint / trạng thái hàng loạt, sửa Epic…): có việc chờ duyệt bị đổi
 * trường duyệt-khi-sửa → ghi + duyệt trong 1 transaction rồi báo / làm mới (finishEditApproval); không thì ghi thẳng như cũ.
 */
export async function writeWithEditApproval<T>(
  session: AuthzSession,
  ids: readonly string[],
  patch: Readonly<Record<string, unknown>>,
  write: (client: WriteClient) => Promise<T>,
): Promise<T> {
  const changed = await proposalsChangedBy(ids, patch);
  if (changed.length === 0) return write(db);
  let outcome: EditApprovalOutcome = NOTHING;
  const result = await db.$transaction(async (tx) => {
    const r = await write(tx);
    outcome = await approveOnHumanEdit(tx, session, changed);
    return r;
  });
  await finishEditApproval(outcome);
  return result;
}
