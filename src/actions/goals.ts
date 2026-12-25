"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { requirePermission } from "@/lib/rbac/require";
import {
  assertId,
  canViewGoalsUser,
  getGoalAccess,
  getGoalGrants,
  requireGoalDeleter,
  requireGoalEditor,
  requireGoalViewer,
} from "@/lib/goal-access";
import { canEditKeyResult, canWriteGoalNotes, goalAccessMap, type GoalGrants } from "@/lib/goal-rules";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { deleteOrphanGoalFiles } from "@/lib/goal-files";
import { createGoalSchema, parseInput, updateGoalSchema } from "@/lib/validations/goal";
import type {
  GoalDetailData,
  GoalKrItem,
  GoalListNode,
  GoalPickerOption,
} from "@/lib/goal-types";
import { ActionError } from "@/lib/action-error";
import { humanUserWhere } from "@/lib/system-users";
import { prepareBizWrite, syncGoalProjects } from "@/lib/ceo/goal-business-server";
import { CEO_PATH } from "@/lib/ceo/ceo-overview-model";

// Goal NHẬP TAY (kiểu Jira): không engine tự tính, không rollup. Trạng thái/điểm đổi qua update (phần 2).

const PERSON = { select: { id: true, name: true, avatarUrl: true } } as const;
/** Đếm epic gắn goal mà NGƯỜI XEM thấy được (bỏ epic thuộc security level họ không thuộc) — khớp tab Epic. */
function epicCount(userId: string) {
  return {
    workItems: {
      where: {
        workItemType: { name: EPIC_TYPE_NAME },
        OR: [{ securityLevelId: null }, { securityLevel: { members: { some: { userId } } } }],
      },
    },
  } satisfies Prisma.GoalCountOutputTypeSelect;
}
const KR_SELECT = {
  id: true,
  goalId: true,
  title: true,
  description: true,
  status: true,
  score: true,
  startDate: true,
  endDate: true,
  lastUpdateAt: true,
  targetValue: true,
  currentValue: true,
  owner: PERSON,
} as const;

// Chặn đệ quy vô hạn nếu data lỗi (cycle) — updateGoal đã chặn tạo cycle.
const MAX_TREE_DEPTH = 12;

type KrRow = Prisma.GoalKeyResultGetPayload<{ select: typeof KR_SELECT }>;

/** KR kèm cờ `canEdit` của người xem (goal-rules.ts: sửa được goal chứa KR, hoặc PIC của KR có goals.edit_own). */
function krItems(rows: KrRow[], userId: string, grants: GoalGrants, goalEditable: boolean): GoalKrItem[] {
  return rows.map((kr) => ({
    ...kr,
    canEdit: canEditKeyResult(grants, userId, { ownerId: kr.owner?.id ?? null }, goalEditable),
  }));
}

function revalidateGoal(id?: string) {
  revalidatePath("/goals");
  if (id) revalidatePath(`/goals/${id}`);
}

/** {id,title,status,parentId} cho picker (goal cha, gắn epic...). Không được xem Goals (OGS-267: chỉ CEO) → [] (picker trống, trang khác vẫn chạy). */
export async function getGoalOptions(): Promise<GoalPickerOption[]> {
  const session = await requireAuth();
  if (!(await canViewGoalsUser(session.user.id))) return [];
  return db.goal.findMany({
    select: { id: true, title: true, status: true, parentId: true },
    orderBy: { title: "asc" },
  });
}

/** Cây goal cho trang /goals: goal cha → goal con, KR treo dưới goal. Query nhẹ, không tính toán. */
export async function getGoalTree(): Promise<GoalListNode[]> {
  const session = await requireGoalViewer();
  const userId = session.user.id;
  const [goals, grants] = await Promise.all([
    db.goal.findMany({
      select: {
        id: true,
        title: true,
        status: true,
        score: true,
        parentId: true,
        createdById: true,
        startDate: true,
        endDate: true,
        updatedAt: true,
        lastUpdateAt: true,
        owner: PERSON,
        product: { select: { id: true, name: true } },
        keyResults: { select: KR_SELECT, orderBy: { sortOrder: "asc" } },
        _count: { select: epicCount(userId) },
      },
      orderBy: { createdAt: "asc" },
    }),
    getGoalGrants(userId),
  ]);
  // Cờ sửa / xoá từng goal ("của mình" = PIC / người tạo; goal không có ai → theo goal cha) — 1 lần cho cả cây.
  const access = goalAccessMap(
    userId,
    grants,
    goals.map((g) => ({ id: g.id, parentId: g.parentId, ownerId: g.owner?.id ?? null, createdById: g.createdById })),
  );

  const nodes = new Map<string, GoalListNode>();
  for (const g of goals) {
    const { canEdit, canDelete } = access.get(g.id) ?? { canEdit: false, canDelete: false };
    nodes.set(g.id, {
      id: g.id,
      title: g.title,
      status: g.status,
      score: g.score,
      owner: g.owner,
      product: g.product,
      parentId: g.parentId,
      startDate: g.startDate,
      endDate: g.endDate,
      updatedAt: g.updatedAt,
      lastUpdateAt: g.lastUpdateAt,
      epicCount: g._count.workItems,
      keyResults: krItems(g.keyResults, userId, grants, canEdit),
      children: [],
      canEdit,
      canDelete,
    });
  }
  const roots: GoalListNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    if (parent && parent !== node) parent.children.push(node);
    else roots.push(node);
  }
  return roots;
}

/** Tên goal cho breadcrumb ("Goals › <tên>"). Không được xem Goals (OGS-267: chỉ CEO) → null. */
export async function getGoalTitle(id: string): Promise<string | null> {
  const session = await requireAuth();
  if (!(await canViewGoalsUser(session.user.id))) return null;
  const g = await db.goal.findUnique({ where: { id: assertId(id) }, select: { title: true } });
  return g?.title ?? null;
}

/** Chi tiết 1 goal (trang /goals/[id]). */
export async function getGoalDetail(id: string): Promise<GoalDetailData | null> {
  const session = await requireGoalViewer();
  const g = await db.goal.findUnique({
    where: { id: assertId(id) },
    select: {
      id: true,
      title: true,
      description: true,
      status: true,
      score: true,
      startDate: true,
      endDate: true,
      indicatorType: true,
      difficulty: true,
      createdAt: true,
      updatedAt: true,
      lastUpdateAt: true,
      owner: PERSON,
      createdBy: PERSON,
      product: { select: { id: true, name: true } },
      parent: { select: { id: true, title: true, status: true } },
      children: {
        select: { id: true, title: true, status: true, score: true, endDate: true, owner: PERSON },
        orderBy: { createdAt: "asc" },
      },
      keyResults: { select: KR_SELECT, orderBy: { sortOrder: "asc" } },
      _count: { select: epicCount(session.user.id) },
    },
  });
  if (!g) return null;
  const userId = session.user.id;
  const access = await getGoalAccess(session, g.id);
  const { _count, ...rest } = g;
  const ownsKr = rest.keyResults.some((kr) => kr.owner?.id === userId);
  return {
    ...rest,
    keyResults: krItems(rest.keyResults, userId, access.grants, access.canEdit),
    epicCount: _count.workItems,
    canEdit: access.canEdit,
    canDelete: access.canDelete,
    canWriteNotes: canWriteGoalNotes(access.grants, access.canEdit, ownsKr),
  };
}

/** Meeting + action plan + file đính kèm của goal (các phần được giữ từ bản cũ). */
export async function getGoalWorkspace(goalId: string) {
  await requireGoalViewer();
  const id = assertId(goalId);
  const [meetings, actionItems, attachments] = await Promise.all([
    db.goalMeeting.findMany({
      where: { goalId: id },
      orderBy: { scheduledAt: "desc" },
      include: {
        createdBy: { select: { id: true, name: true } },
        attendees: { include: { user: PERSON } },
        actionItems: { where: { goalId: id }, include: { assignee: PERSON } },
      },
    }),
    db.goalActionItem.findMany({
      where: { goalId: id },
      orderBy: { createdAt: "desc" },
      include: { assignee: PERSON },
    }),
    db.attachment.findMany({
      where: { goalId: id },
      orderBy: { createdAt: "desc" },
      include: { uploadedBy: { select: { name: true } } },
    }),
  ]);
  return { meetings, actionItems, attachments };
}

/** Danh sách người dùng + sản phẩm cho picker trong form/chi tiết goal (không gồm tài khoản hệ thống — admin). */
export async function getGoalFormOptions() {
  await requireGoalViewer();
  const [users, products] = await Promise.all([
    db.user.findMany({ where: { locked: false, ...humanUserWhere() }, select: { id: true, name: true, avatarUrl: true }, orderBy: { name: "asc" } }),
    db.product.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return { users, products };
}

export async function createGoal(input: unknown) {
  await requireGoalViewer(); // OGS-267: chỉ CEO — kể cả khi có quyền Tạo goal.
  const session = await requirePermission("goals.create");
  const data = parseInput(createGoalSchema, input);
  if (data.parentId) {
    const parent = await db.goal.findUnique({ where: { id: data.parentId }, select: { id: true } });
    if (!parent) throw new ActionError("Goal cha không tồn tại");
  }
  // OGS-78: bật "Mục tiêu kinh doanh" ngay khi tạo — kiểm quyền CEO + dữ liệu TRƯỚC khi tạo (lỗi thì không tạo goal nửa vời).
  const business = data.business === undefined ? null : await prepareBizWrite(session, null, data.business);
  const goal = await db.$transaction(async (tx) => {
    const created = await tx.goal.create({
      data: {
        title: data.title,
        description: data.description?.trim() ? data.description : null,
        ownerId: data.ownerId ?? session.user.id,
        createdById: session.user.id,
        parentId: data.parentId ?? null,
        productId: data.productId ?? null,
        startDate: data.startDate ?? null,
        endDate: data.endDate ?? null,
      },
      select: { id: true },
    });
    if (business) {
      await tx.goal.update({ where: { id: created.id }, data: business.goal });
      if (business.projectIds) await syncGoalProjects(tx, session, created.id, business.projectIds);
    }
    return created;
  });
  revalidateGoal();
  if (business) revalidatePath(CEO_PATH);
  return goal;
}

/** Chặn vòng lặp: parentId không được là chính goal hoặc con/cháu của goal. */
async function assertNoParentCycle(goalId: string, parentId: string) {
  if (parentId === goalId) throw new ActionError("Goal không thể là cha của chính nó");
  let cursor: string | null = parentId;
  const seen = new Set<string>();
  while (cursor) {
    if (cursor === goalId) throw new ActionError("Không thể đặt: sẽ tạo vòng lặp trong cây goal");
    if (seen.has(cursor) || seen.size > MAX_TREE_DEPTH * 10) break;
    seen.add(cursor);
    const p: { parentId: string | null } | null = await db.goal.findUnique({
      where: { id: cursor },
      select: { parentId: true },
    });
    if (!p) throw new ActionError("Goal cha không tồn tại");
    cursor = p.parentId;
  }
}

export async function updateGoal(id: string, input: unknown) {
  await requireGoalEditor(id); // goals.edit, hoặc goals.edit_own khi là PIC / người tạo
  const data = parseInput(updateGoalSchema, input);
  if (data.parentId) await assertNoParentCycle(id, data.parentId);

  // Ngày mục tiêu chỉ đổi qua update → chỉ cần kiểm ngày bắt đầu mới không sau ngày mục tiêu đang lưu.
  if (data.startDate) {
    const cur = await db.goal.findUnique({ where: { id }, select: { endDate: true } });
    if (cur?.endDate && cur.endDate < data.startDate) throw new ActionError("Ngày bắt đầu phải trước ngày mục tiêu");
  }

  const update = { ...data };
  if (update.description !== undefined && !update.description?.trim()) update.description = null;
  await db.goal.update({ where: { id }, data: update });
  revalidateGoal(id);
}

export async function deleteGoal(id: string) {
  await requireGoalDeleter(id); // goals.delete, hoặc goals.delete_own khi là PIC / người tạo
  const files = await db.attachment.findMany({ where: { goalId: id }, select: { fileUrl: true } });
  await db.goal.delete({ where: { id } }); // cascade: KR, update, note, meeting, action, file, bình luận
  await deleteOrphanGoalFiles(files.map((f) => f.fileUrl)); // file trên R2 không còn ai dùng → xoá luôn
  revalidateGoal();
}
