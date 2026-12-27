"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { assertId, canViewGoalsUser, requireGoalViewer } from "@/lib/goal-access";
import {
  assertSpaceAccess,
  assertWorkItemAccess,
  canAccessSpace,
  isOwnedBy,
  isSystemAdmin,
  loadVisibleWorkItem,
  readableWorkItemWhere,
  workItemDeniedReason,
  type AuthzSession,
} from "@/lib/authz";
import { getGoalOptions } from "@/actions/goals";
import type { GoalEpicItem, GoalPickerOption, TimelineGoal } from "@/lib/goal-types";
import { ActionError } from "@/lib/action-error";
import { IN_DELIVERY } from "@/lib/intake";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";

// Goal ↔ Epic: 1 epic gắn tối đa 1 goal (WorkItem.goalId), CHỈ epic. Gắn/gỡ = sửa epic
// → ai sửa được epic (thành viên space có "Sửa việc của người khác", hoặc "Sửa việc của mình" khi mình tạo / được giao /
// phụ trách epic; xem được security level; epic không thuộc space → chỉ ADMIN) đều làm được — không theo quyền goal. Danh sách epic chỉ gồm epic người xem ĐỌC được (space mình là thành viên, ADMIN: mọi space)
// — docs/AUTHZ.md. Không tính gì tự động từ epic.

const PERSON = { select: { id: true, name: true, avatarUrl: true } } as const;
const EPIC_ONLY = { workItemType: { name: EPIC_TYPE_NAME } } as const;
const EPIC_SELECT = {
  id: true,
  title: true,
  status: true,
  taskNumber: true,
  startDate: true,
  endDate: true,
  securityLevelId: true,
  // Chủ của epic ("của mình" khi sửa — cùng bộ cột với workItemDeniedReason).
  reporterId: true,
  assigneeId: true,
  ownerId: true,
  space: { select: { id: true, name: true, key: true } },
  assignee: PERSON,
  // "x/y việc xong" chỉ tính việc đã quyết định làm (đề xuất ở Discovery / Không làm, việc PO đề xuất chưa duyệt không tính).
  children: { where: { AND: [IN_DELIVERY, visibleWorkWhere()] as Prisma.WorkItemWhereInput[] }, select: { status: true } },
} as const;

type EpicRow = Prisma.WorkItemGetPayload<{ select: typeof EPIC_SELECT }>;

function toEpicItem(e: EpicRow, canEdit: boolean): GoalEpicItem {
  return {
    id: e.id,
    key: e.space && e.taskNumber ? `${e.space.key}-${e.taskNumber}` : null,
    title: e.title,
    status: e.status,
    space: e.space,
    assignee: e.assignee,
    startDate: e.startDate,
    endDate: e.endDate,
    childTotal: e.children.length,
    childDone: e.children.filter((c) => c.status === "DONE").length,
    canEdit,
  };
}

/**
 * Người gọi sửa được epic nào (cùng luật với setEpicGoal → workItemDeniedReason "edit"): quyền "Sửa việc của người
 * khác" của space, hoặc "Sửa việc của mình" khi mình tạo / được giao / phụ trách epic. Quyền space kiểm 1 lần / space.
 * Epic không thuộc space nào → chỉ ADMIN (người khác cũng không đọc được nó).
 */
async function epicEditChecker(session: AuthzSession, rows: EpicRow[]): Promise<(row: EpicRow) => boolean> {
  const ids = [...new Set(rows.map((r) => r.space?.id).filter((id): id is string => Boolean(id)))];
  const editOthers = new Set<string>();
  const editOwn = new Set<string>();
  await Promise.all(
    ids.map(async (id) => {
      const [others, own] = await Promise.all([
        canAccessSpace(session, id, "edit"),
        canAccessSpace(session, id, "issue.edit_own"),
      ]);
      if (others) editOthers.add(id);
      if (own) editOwn.add(id);
    }),
  );
  const admin = isSystemAdmin(session);
  const uid = session.user.id;
  return (row) => {
    const spaceId = row.space?.id;
    if (!spaceId) return admin;
    return editOthers.has(spaceId) || (editOwn.has(spaceId) && isOwnedBy(uid, row.reporterId, row.assigneeId, row.ownerId));
  };
}

/** Epic đang gắn với goal (tab Epic), nhóm theo space ở client. `canEdit` = được gỡ epic khỏi goal. */
export async function getGoalEpics(goalId: string): Promise<GoalEpicItem[]> {
  const session = await requireGoalViewer();
  const rows = await db.workItem.findMany({
    // Chỉ epic người xem đọc được: security level + thành viên space (ADMIN: mọi space).
    where: { AND: [{ goalId: assertId(goalId, "goalId"), ...EPIC_ONLY }, readableWorkItemWhere(session)] },
    select: EPIC_SELECT,
    orderBy: [{ spaceId: "asc" }, { backlogOrder: "asc" }],
  });
  const canEdit = await epicEditChecker(session, rows);
  return rows.map((r) => toEpicItem(r, canEdit(r)));
}

/** Tìm epic CHƯA gắn goal để gắn vào goal (theo tên hoặc mã "APP-12"). Chỉ epic user được sửa. */
export async function searchEpicsToLink(query: string): Promise<GoalEpicItem[]> {
  const session = await requireGoalViewer();
  const q = typeof query === "string" ? query.trim().slice(0, 200) : "";
  const keyMatch = q.match(/^([A-Za-z][A-Za-z0-9]*)-(\d+)$/);
  const filter: Prisma.WorkItemWhereInput = {
    goalId: null,
    ...EPIC_ONLY,
    ...(keyMatch
      ? { taskNumber: Number(keyMatch[2]), space: { key: keyMatch[1].toUpperCase() } }
      : q
        ? { title: { contains: q, mode: "insensitive" } }
        : {}),
  };
  const rows = await db.workItem.findMany({
    where: { AND: [filter, readableWorkItemWhere(session)] },
    select: EPIC_SELECT,
    orderBy: { updatedAt: "desc" },
    take: 60,
  });
  const canEdit = await epicEditChecker(session, rows);
  return rows
    .filter(canEdit)
    .slice(0, 20)
    .map((r) => toEpicItem(r, true));
}

/** Ô "Goal" trên epic: user có xem goal được không (OGS-267: chỉ CEO — không thì ô ẩn hẳn), có sửa epic được không, + danh sách goal để chọn. */
export async function getEpicGoalPickerData(
  epicId: string,
): Promise<{ canView: boolean; canEdit: boolean; goals: GoalPickerOption[] }> {
  const session = await requireAuth();
  if (!(await canViewGoalsUser(session.user.id))) return { canView: false, canEdit: false, goals: [] };
  // Không đọc được epic (ngoài space / security level) → cùng câu "không tồn tại", không lộ gì.
  const epic = await loadVisibleWorkItem(session, epicId);
  const [deniedReason, goals] = await Promise.all([workItemDeniedReason(session, epic, "edit"), getGoalOptions()]);
  return { canView: true, canEdit: deniedReason === null, goals };
}

/** Gắn / gỡ goal cho 1 epic. goalId = null để gỡ. */
export async function setEpicGoal(epicId: string, goalId: string | null) {
  const session = await requireGoalViewer();
  const nextGoalId = goalId === null ? null : assertId(goalId, "goalId");
  // Xem được epic (thành viên space + security level; epic không thuộc space → chỉ ADMIN) VÀ sửa được (edit_issue).
  // Không đọc được → WORK_ITEM_NOT_FOUND (cùng 1 câu với "không tồn tại").
  const item = await assertWorkItemAccess(session, epicId, "edit");
  const epic = await db.workItem.findUnique({
    where: { id: item.id },
    select: {
      id: true,
      spaceId: true,
      goalId: true,
      productId: true,
      workItemType: { select: { name: true } },
      goal: { select: { title: true } },
    },
  });
  if (!epic) throw new ActionError("Epic không tồn tại");
  if (epic.workItemType?.name !== EPIC_TYPE_NAME) throw new ActionError("Chỉ Epic mới gắn được với goal");

  const goal = nextGoalId
    ? await db.goal.findUnique({
        where: { id: nextGoalId },
        select: { id: true, title: true, product: { select: { id: true, name: true } } },
      })
    : null;
  if (nextGoalId && !goal) throw new ActionError("Goal không tồn tại");
  // Epic chưa có sản phẩm → lấy sản phẩm của goal (tab Roadmap lọc sản phẩm theo sản phẩm của epic). Không bao giờ ghi đè
  // sản phẩm đã có; gỡ goal không gỡ sản phẩm.
  const fillProduct = !epic.productId && goal?.product ? goal.product : null;
  if (epic.goalId === nextGoalId && !fillProduct) return;

  await db.workItem.update({
    where: { id: epic.id },
    data: { goalId: nextGoalId, ...(fillProduct ? { productId: fillProduct.id } : {}) },
  });
  const activities = [
    ...(epic.goalId !== nextGoalId
      ? [{ field: "goal", oldValue: epic.goal?.title?.slice(0, 500) ?? null, newValue: goal?.title?.slice(0, 500) ?? null }]
      : []),
    ...(fillProduct ? [{ field: "product", oldValue: null, newValue: fillProduct.name.slice(0, 500) }] : []),
  ];
  await db.taskActivity
    .createMany({ data: activities.map((a) => ({ ...a, workItemId: epic.id, userId: session.user.id })) })
    .catch(() => {});

  revalidatePath("/goals");
  if (epic.goalId) revalidatePath(`/goals/${epic.goalId}`);
  if (nextGoalId) revalidatePath(`/goals/${nextGoalId}`);
  if (epic.spaceId) {
    revalidatePath(`/spaces/${epic.spaceId}`);
    revalidatePath(`/spaces/${epic.spaceId}/timeline`);
    revalidatePath(`/spaces/${epic.spaceId}/roadmap`);
  }
}

/**
 * Goal hiện trên Timeline của space: goal có ≥1 epic (user thấy được) của space này gắn tới.
 * Người ngoài space không đọc được gì của space (ném như assertSpaceAccess). Không được xem Goals (OGS-267: chỉ CEO có goals.view) →
 * canView=false, không trả goal nào (timeline vẫn chạy, ẩn phần goal).
 */
export async function getSpaceTimelineGoals(spaceId: string): Promise<{ canView: boolean; goals: TimelineGoal[] }> {
  const session = await requireAuth();
  const sid = await assertSpaceAccess(session, spaceId, "read");
  if (!(await canViewGoalsUser(session.user.id))) return { canView: false, goals: [] };
  const goals = await db.goal.findMany({
    where: {
      workItems: { some: { AND: [{ spaceId: sid, ...EPIC_ONLY }, readableWorkItemWhere(session)] } },
    },
    select: { id: true, title: true, status: true, score: true, startDate: true, endDate: true, owner: PERSON },
    orderBy: [{ endDate: "asc" }, { title: "asc" }],
  });
  return { canView: true, goals };
}
