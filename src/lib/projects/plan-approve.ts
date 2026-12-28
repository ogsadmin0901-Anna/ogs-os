import "server-only";
import { Prisma } from "@prisma/client";
import { readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { IN_DELIVERY } from "@/lib/intake";
import { AI_LABEL_PREFIX, AI_STATE_META, AI_STATES, currentAiState } from "@/lib/agent/pipeline";
import { isPlanStarted, STUCK_ACTIVITY_ARGS, stuckFromOf } from "@/lib/agent/direct-assign";
import { planStateActivity, toPlanItemState, type BulkApproveItem, type PlanItemState, type PlanReviewAction } from "@/lib/projects/plan-item";
import { PLAN_BOT_ASSIGNED_WHERE } from "@/lib/projects/plan-coverage";
import { OPEN_STATUS } from "@/lib/work-item-status";

// Ghi 1 lượt duyệt việc PO đề xuất (luật thuần ở plan-item.ts) — DÙNG CHUNG cho nút Duyệt / Góp ý / Bỏ / Khôi phục trên trang dự án
// (src/actions/project-plan.ts reviewPlanItems) và "người duyệt sửa / giao việc chờ duyệt = Duyệt" (plan-edit-approve.ts). Mọi hàm chạy
// trong transaction của người gọi (đã khoá dòng).
//   Duyệt US / Task GIAO CHO BOT (chưa DONE, chưa có nhãn ai:*) → gắn "ai:spec-san-sang" để Agent Dev
//   nhận làm. Giao người / chưa giao → chỉ đổi plan_state. Duyệt Epic = chỉ khung Epic; US con đã duyệt trước đó (khi Epic bị Bỏ rồi Khôi
//   phục, hoặc chờ Epic) thì lúc này mới chuyển cho Agent Dev. Việc PO đã gắn "Cần người" lúc đề xuất: duyệt xong giữ nhãn, không chuyển
//   Agent Dev, người gọi báo người cần xử lý (notifyNeedsHuman) SAU khi transaction xong (`stuck`).

const READY = AI_STATES.SPEC_READY;
/** Field lịch sử việc (task_activity) khi đổi nhãn dây chuyền AI — work-item-activity hiện là "AI". */
const AI_STATE_FIELD = "aiState";

/**
 * Việc sẽ chuyển cho Agent Dev khi được duyệt: con trực tiếp của Epic dự án (không phải Epic), đã duyệt, Epic cha không còn bị giữ
 * (null / da-duyet), chưa DONE, chưa có nhãn ai:* nào, GIAO CHO BOT (PLAN_BOT_ASSIGNED_WHERE). Việc giao
 * người / chưa giao không gắn ai:spec-san-sang: Agent Dev không nhận nhầm việc không phải code.
 */
function readyItemsWhere(session: AuthzSession, projectId: string): Prisma.WorkItemWhereInput {
  return {
    AND: [
      readableWorkItemWhere(session),
      IN_DELIVERY,
      {
        parent: {
          is: {
            AND: [
              readableWorkItemWhere(session),
              { projectGroup: { is: { projectId } }, workItemType: { is: { name: EPIC_TYPE_NAME } } },
              { OR: [{ planState: null }, { planState: "da-duyet" }] },
            ],
          },
        },
      },
      { planState: "da-duyet" },
      { NOT: { workItemType: { is: { name: EPIC_TYPE_NAME } } } },
      { status: OPEN_STATUS },
      { labels: { none: { name: { startsWith: AI_LABEL_PREFIX } } } },
      PLAN_BOT_ASSIGNED_WHERE,
    ],
  };
}

/** Gắn "ai:spec-san-sang" cho các việc `scope` hợp readyItemsWhere (nhãn tạo trong từng space nếu chưa có) + 1 dòng lịch sử mỗi việc. */
async function markSpecReady(
  tx: Prisma.TransactionClient,
  session: AuthzSession,
  projectId: string,
  scope: Prisma.WorkItemWhereInput,
): Promise<number> {
  const items = await tx.workItem.findMany({ where: { AND: [scope, readyItemsWhere(session, projectId)] }, select: { id: true, spaceId: true } });
  const bySpace = new Map<string, string[]>();
  for (const item of items) {
    if (!item.spaceId) continue;
    bySpace.set(item.spaceId, [...(bySpace.get(item.spaceId) ?? []), item.id]);
  }
  for (const [spaceId, itemIds] of bySpace) {
    const label = await tx.label.upsert({
      where: { spaceId_name: { spaceId, name: READY } },
      create: { spaceId, name: READY, color: AI_STATE_META[READY].color },
      update: {},
      select: { id: true },
    });
    await tx.label.update({ where: { id: label.id }, data: { workItems: { connect: itemIds.map((id) => ({ id })) } } });
  }
  const marked = [...bySpace.values()].flat();
  if (marked.length > 0) {
    await tx.taskActivity.createMany({
      data: marked.map((workItemId) => ({ workItemId, userId: session.user.id, field: AI_STATE_FIELD, oldValue: null, newValue: READY })),
    });
  }
  return marked.length;
}

/** Cột cần để áp luật duyệt cho 1 việc (factsOf) + báo "Cần người". */
export const PLAN_ITEM_SELECT = {
  id: true,
  title: true,
  taskNumber: true, taskCode: true,
  planState: true,
  parentId: true,
  space: { select: { key: true } },
  workItemType: { select: { name: true } },
  labels: { where: { name: { startsWith: AI_LABEL_PREFIX } }, select: { name: true } },
  // Nhãn ngay trước lần "Cần người" gần nhất — việc PO gắn Cần người lúc lên plan chưa tính là đã vào làm (isPlanStarted).
  activities: STUCK_ACTIVITY_ARGS,
  parent: { select: { planState: true } },
} satisfies Prisma.WorkItemSelect;

export type PlanItemRow = Prisma.WorkItemGetPayload<{ select: typeof PLAN_ITEM_SELECT }>;

/** Mã việc (KEY-12) hoặc tên. */
/** OGS-331: nhãn người dùng thấy — TASK-####, chưa có → tên việc (không KEY-n). */
export const planItemLabel = (r: PlanItemRow): string => r.taskCode ?? r.title;

const aiStateOf = (r: PlanItemRow) => currentAiState(r.labels.map((l) => l.name));

/** Dữ kiện cho luật duyệt (reviewTransition / partitionApprovals). */
export function planItemFacts(r: PlanItemRow): BulkApproveItem {
  const state = toPlanItemState(r.planState);
  return {
    id: r.id,
    label: planItemLabel(r),
    state,
    started: isPlanStarted({ aiState: aiStateOf(r), planState: state, stuckFrom: stuckFromOf(r.activities) }),
    isEpic: r.workItemType?.name === EPIC_TYPE_NAME,
    parentId: r.parentId,
    parentState: toPlanItemState(r.parent?.planState),
  };
}

export interface PlannedReview {
  id: string;
  from: PlanItemState | null;
  to: PlanItemState;
  isEpic: boolean;
}

export interface StuckItem {
  id: string;
  code: string;
}

export interface AppliedReview {
  applied: PlannedReview[];
  /** Số việc vừa chuyển cho Agent Dev (gắn ai:spec-san-sang). */
  toAgentDev: number;
  /** Việc vừa duyệt mà PO gắn "Cần người" lúc đề xuất — người gọi báo SAU khi transaction xong. */
  stuck: StuckItem[];
}

/**
 * Ghi các thay đổi plan_state đã qua luật của 1 dự án: câu UPDATE có điều kiện (plan_state = cũ — lượt khác vừa đổi thì bỏ qua), lịch
 * sử, rồi khi Duyệt: chuyển việc giao bot cho Agent Dev + gom việc "Cần người". `rows` = dòng PLAN_ITEM_SELECT của các việc trong
 * `planned`. `historyNote` nối vào dòng lịch sử (vd "người sửa việc").
 */
export async function applyPlanReview(
  tx: Prisma.TransactionClient,
  session: AuthzSession,
  input: {
    projectId: string;
    action: PlanReviewAction;
    planned: readonly PlannedReview[];
    rows: ReadonlyMap<string, PlanItemRow>;
    now: Date;
    note?: string;
    historyNote?: string;
  },
): Promise<AppliedReview> {
  const applied: PlannedReview[] = [];
  for (const p of input.planned) {
    const { count } = await tx.workItem.updateMany({
      where: { id: p.id, planState: p.from },
      data: {
        planState: p.to,
        planReviewedById: session.user.id,
        planReviewedAt: input.now,
        ...(input.action === "changes" && { planNote: input.note }),
      },
    });
    if (count > 0) applied.push(p);
  }
  if (applied.length > 0) {
    await tx.taskActivity.createMany({
      data: applied.map((p) => planStateActivity(p.id, session.user.id, p.from, p.to, input.historyNote)),
    });
  }
  let toAgentDev = 0;
  const stuck: StuckItem[] = [];
  if (input.action === "approve" && applied.length > 0) {
    const storyIds = applied.filter((p) => !p.isEpic).map((p) => p.id);
    const epicIds = applied.filter((p) => p.isEpic).map((p) => p.id);
    toAgentDev = await markSpecReady(tx, session, input.projectId, { OR: [{ id: { in: storyIds } }, { parentId: { in: epicIds } }] });
    for (const id of storyIds) {
      const r = input.rows.get(id);
      if (r && aiStateOf(r) === AI_STATES.NEEDS_HUMAN && !planItemFacts(r).started) stuck.push({ id, code: planItemLabel(r) });
    }
  }
  return { applied, toAgentDev, stuck };
}

/** Khoá dòng các việc (như transitionTask) — bot sửa / nhận việc cùng lúc thì lượt duyệt đọc lại trạng thái mới. */
export async function lockWorkItems(tx: Prisma.TransactionClient, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await tx.$queryRaw`SELECT id FROM work_item WHERE id IN (${Prisma.join([...ids])}) FOR UPDATE`;
}
