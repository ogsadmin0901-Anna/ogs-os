"use server";

import { workViewWhere } from "@/lib/tasks/work-view-model";
import { idsInWorkView } from "@/lib/tasks/work-view-server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { getAgentAssigneeIds } from "@/lib/work-kind/work-kind-server";
import { staffCanSeeWork } from "@/lib/work-kind/work-kind-model";
import { cached, invalidateCache } from "@/lib/cache";
import { nextSprintFor } from "@/lib/sprint-carryover";
import { ActionError } from "@/lib/action-error";
import { isSimpleSpaceType } from "@/lib/space-types";
import { parseInput } from "@/lib/validations/goal";
import { DATE_ONLY_ERROR, dateOnlyPatch, isDateOrderValid, parseDateOnly } from "@/lib/date-only";
import { vnDateFromYMD } from "@/lib/vn-time";
import { vnToday } from "@/lib/calendar-time";
import { BULK_SPRINT_MAX } from "@/lib/sprint-plan";
import { SPRINT_PRODUCT_GOAL_MAX_LENGTH, sprintProductGoalsSchema, type SprintProductGoalInput } from "@/lib/sprint-product-goals";
import type { SprintDetail } from "@/lib/sprint-detail";
import {
  assertOptionalSameSpaceFk,
  assertSpaceAccess,
  assertSprintAccess,
  assertWorkItemAccess,
  canAccessSpace,
  isId,
  isSystemAdmin,
  securityLevelWhere,
} from "@/lib/authz";
import { IN_DELIVERY, INTAKE_CONFLICT } from "@/lib/intake";
import { writeWithEditApproval } from "@/lib/projects/plan-edit-approve";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { assertInDelivery } from "@/lib/intake-guard";
import { OPEN_STATUS } from "@/lib/work-item-status";

// Quyền (docs/AUTHZ.md, vai trò của space — docs/SPACE-ROLES.md): đọc = thành viên space; tạo / sửa / bắt đầu / hoàn thành
// sprint = "sprint.manage" (Thành viên mặc định có); đưa item vào sprint = "issue.edit" trên item; xoá sprint =
// "sprint.delete" (mặc định Owner / Quản lý).
// Không bao giờ đưa object client vào `data` của Prisma — chỉ ghi trường đã kiểm.

const DATE_ORDER_ERROR = "Ngày kết thúc phải sau ngày bắt đầu";

const sprintFields = {
  name: z.string().trim().min(1, "Tên sprint bắt buộc").max(100, "Tên sprint tối đa 100 ký tự"),
  goal: z.string().max(5000, "Mục tiêu sprint quá dài").nullish(),
  startDate: dateOnlyPatch,
  endDate: dateOnlyPatch,
};

const createSprintSchema = z.object({ ...sprintFields, spaceId: z.string() });

/** Ngày BẮT BUỘC "YYYY-MM-DD" → Date UTC-midnight (cùng cách lưu với dateOnlyPatch). */
const requiredDateOnly = z.string().transform((value, ctx): Date => {
  const date = parseDateOnly(value);
  if (!date) {
    ctx.addIssue({ code: "custom", message: DATE_ONLY_ERROR });
    return z.NEVER;
  }
  return date;
});

const bulkCreateSprintsSchema = z.object({
  spaceId: z.string(),
  sprints: z
    .array(z.object({ name: sprintFields.name, startDate: requiredDateOnly, endDate: requiredDateOnly }).strict())
    .min(1, "Chưa chọn sprint nào")
    .max(BULK_SPRINT_MAX, `Tối đa ${BULK_SPRINT_MAX} sprint mỗi lần`),
});

/** strict: key lạ (vd `workItems: { deleteMany: {} }`, `spaceId`, `status`) → bị từ chối, không lọt vào Prisma. */
const updateSprintSchema = z
  .object({
    name: sprintFields.name.optional(),
    goal: sprintFields.goal,
    startDate: dateOnlyPatch,
    endDate: dateOnlyPatch,
    /** Có → THAY toàn bộ goal theo sản phẩm của sprint (mảng rỗng = xoá hết). */
    productGoals: sprintProductGoalsSchema.optional(),
  })
  .strict();

/** Mã các security level user là thành viên — để lọc item trong dữ liệu cache dùng chung cho mọi người. */
async function memberSecurityLevelIds(userId: string): Promise<Set<string>> {
  const rows = await db.securityLevelMember.findMany({ where: { userId }, select: { securityLevelId: true } });
  return new Set(rows.map((row) => row.securityLevelId));
}

export async function getSprints(spaceId: string) {
  const session = await requireAuth();
  if (!(await canAccessSpace(session, spaceId))) return [];
  const sprints = await cached(`sprints:${spaceId}:v6`, 30, () =>
    db.sprint.findMany({
      where: { spaceId },
      include: {
        productGoals: {
          select: { productId: true, goal: true, product: { select: { name: true } } },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        },
        workItems: {
          // Việc PO đề xuất chưa duyệt không tính vào sprint (lib/projects/plan-visibility.ts) — duyệt xong tự hiện đúng sprint PO đặt.
          where: visibleWorkWhere(),
          select: {
            id: true, title: true, status: true, priority: true, points: true, taskNumber: true, taskCode: true, securityLevelId: true,
            // OGS-118: lọc việc agent cho nhân viên sau khi đọc cache (Người phụ trách / người duyệt vẫn thấy).
            assigneeId: true, managerId: true, reviewerId: true, planReviewedById: true,
            assignee: { select: { id: true, name: true, avatarUrl: true } },
            // Loại việc — trang Sprints mở danh sách việc ngay trên thẻ sprint (owner 2026-11-05).
            workItemType: { select: { id: true, name: true, icon: true, color: true } },
          },
        },
      },
      orderBy: { createdAt: "asc" },
    }),
  );
  // OGS-118: nhân viên không phải Admin chỉ thấy việc agent mà họ phụ trách / duyệt — cache dùng chung nên lọc SAU khi đọc cache.
  const viewer = { userId: session.user.id, isAdmin: isSystemAdmin(session) };
  const agentIds = viewer.isAdmin ? new Set<string>() : await getAgentAssigneeIds();
  const staffFiltered = agentIds.size
    ? sprints.map((s) => ({ ...s, workItems: s.workItems.filter((w) => staffCanSeeWork(viewer, agentIds, w)) }))
    : sprints;
  // OGS-174: bảng quyền V6.3 (vai trò × Không gian) — cache dùng chung nên lọc SAU khi đọc (1 query theo id; CEO / Admin / bot bỏ qua).
  const inView = await idsInWorkView(session.user.workScope, staffFiltered.flatMap((s) => s.workItems.map((w) => w.id)));
  const roleFiltered = staffFiltered.map((s) => ({ ...s, workItems: s.workItems.filter((w) => inView.has(w.id)) }));
  // Cache dùng chung → lọc security level theo người xem SAU khi đọc cache (item có level chỉ thành viên level thấy).
  if (!roleFiltered.some((s) => s.workItems.some((w) => w.securityLevelId))) return roleFiltered;
  const levels = await memberSecurityLevelIds(session.user.id);
  return roleFiltered.map((s) => ({
    ...s,
    workItems: s.workItems.filter((w) => !w.securityLevelId || levels.has(w.securityLevelId)),
  }));
}

export async function getSprint(id: string) {
  const session = await requireAuth();
  if (!isId(id)) return null;
  const owner = await db.sprint.findUnique({ where: { id }, select: { spaceId: true } });
  if (!owner || !(await canAccessSpace(session, owner.spaceId))) return null;
  return db.sprint.findUnique({
    where: { id },
    include: {
      workItems: {
        where: { AND: [securityLevelWhere(session.user.id), workViewWhere(session.user.workScope), visibleWorkWhere()] },
        include: {
          assignee: { select: { id: true, name: true, avatarUrl: true } },
          parent: { select: { id: true, title: true } },
          _count: { select: { subtasks: true } },
        },
        orderBy: { backlogOrder: "asc" },
      },
    },
  });
}

const ymd = (date: Date | null): string | null => (date ? date.toISOString().slice(0, 10) : null);

/**
 * Trang chi tiết sprint: thông tin sprint + MỌI việc của sprint — đang ở sprint và đã từng ở rồi chuyển đi (work_item_sprint).
 * Quyền: thành viên space (như getSprints); item có security level chỉ thành viên level thấy. Không có quyền / không có → null.
 */
export async function getSprintDetail(sprintId: string): Promise<SprintDetail | null> {
  const session = await requireAuth();
  if (!isId(sprintId)) return null;
  const owner = await db.sprint.findUnique({ where: { id: sprintId }, select: { spaceId: true } });
  if (!owner || !(await canAccessSpace(session, owner.spaceId))) return null;

  const [sprint, rows] = await Promise.all([
    db.sprint.findUnique({
      where: { id: sprintId },
      select: {
        id: true, name: true, goal: true, status: true, startDate: true, endDate: true, spaceId: true,
        space: { select: { key: true, name: true } },
        productGoals: {
          select: { productId: true, goal: true, product: { select: { name: true } } },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        },
      },
    }),
    db.workItem.findMany({
      where: {
        AND: [
          { OR: [{ sprintId }, { sprintHistory: { some: { sprintId } } }] },
          securityLevelWhere(session.user.id),
          workViewWhere(session.user.workScope),
          visibleWorkWhere(),
        ],
      },
      select: {
        id: true, title: true, status: true, priority: true, points: true, taskNumber: true, taskCode: true, atRisk: true, riskNote: true,
        workItemType: { select: { name: true, icon: true, color: true } },
        assignee: { select: { id: true, name: true, avatarUrl: true } },
        sprint: { select: { id: true, name: true } },
        subtasks: { select: { status: true } },
      },
    }),
  ]);
  if (!sprint) return null;

  // Ngày xong = lần chuyển sang DONE gần nhất (orderBy asc → ghi đè giữ lần cuối).
  const doneIds = rows.filter((row) => row.status === "DONE").map((row) => row.id);
  const doneAt = new Map<string, string>();
  if (doneIds.length > 0) {
    const acts = await db.taskActivity.findMany({
      where: { workItemId: { in: doneIds }, field: "status", newValue: "DONE" },
      select: { workItemId: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    });
    for (const act of acts) doneAt.set(act.workItemId, act.createdAt.toISOString());
  }

  return {
    id: sprint.id,
    name: sprint.name,
    goal: sprint.goal,
    status: sprint.status,
    startDate: ymd(sprint.startDate),
    endDate: ymd(sprint.endDate),
    spaceId: sprint.spaceId,
    spaceName: sprint.space.name,
    productGoals: sprint.productGoals.map((g) => ({ productId: g.productId, productName: g.product.name, goal: g.goal })),
    items: rows.map((row) => ({
      id: row.id,
      key: row.taskCode ?? null,
      taskNumber: row.taskNumber,
      title: row.title,
      status: row.status,
      priority: row.priority,
      points: row.points,
      type: row.workItemType,
      assignee: row.assignee,
      currentSprint: row.sprint,
      atRisk: row.atRisk,
      riskNote: row.riskNote,
      doneAt: doneAt.get(row.id) ?? null,
      subtasks: { done: row.subtasks.filter((s) => s.status === "DONE").length, total: row.subtasks.length },
    })),
  };
}

function sprintsChanged(spaceId: string) {
  invalidateCache(`sprints:${spaceId}`);
  revalidatePath(`/spaces/${spaceId}`);
  revalidatePath(`/spaces/${spaceId}/sprints`);
}

/** OGS-355: space mẫu Đơn giản (SIMPLE — vd General) không có sprint. */
const SIMPLE_NO_SPRINT = "Space mẫu Đơn giản không có sprint";

async function assertSprintSpace(spaceId: string): Promise<void> {
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { type: true } });
  if (isSimpleSpaceType(space?.type)) throw new ActionError(SIMPLE_NO_SPRINT);
}

export async function createSprint(data: { name: string; goal?: string; startDate?: string; endDate?: string; spaceId: string }) {
  const session = await requireAuth();
  const input = parseInput(createSprintSchema, data);
  const spaceId = await assertSpaceAccess(session, input.spaceId, "sprint.manage");
  await assertSprintSpace(spaceId);
  if (!isDateOrderValid(input.startDate, input.endDate)) throw new ActionError(DATE_ORDER_ERROR);

  const sprint = await db.sprint.create({
    data: {
      name: input.name,
      goal: input.goal ?? null,
      startDate: input.startDate ?? null,
      endDate: input.endDate ?? null,
      spaceId,
    },
  });

  sprintsChanged(spaceId);
  return sprint;
}

/** "Tạo sprint hàng loạt" (theo tháng / quý): cùng quyền với createSprint, tất cả hoặc không (1 transaction). */
export async function bulkCreateSprints(data: { spaceId: string; sprints: { name: string; startDate: string; endDate: string }[] }) {
  const session = await requireAuth();
  const input = parseInput(bulkCreateSprintsSchema, data);
  const spaceId = await assertSpaceAccess(session, input.spaceId, "sprint.manage");
  await assertSprintSpace(spaceId);
  const badOrder = input.sprints.find((s) => !isDateOrderValid(s.startDate, s.endDate));
  if (badOrder) throw new ActionError(`${DATE_ORDER_ERROR} (sprint "${badOrder.name}")`);

  const created = await db.$transaction(
    input.sprints.map((s) =>
      db.sprint.create({
        data: { name: s.name, startDate: s.startDate, endDate: s.endDate, status: "PLANNING", spaceId },
        select: { id: true },
      }),
    ),
  );

  sprintsChanged(spaceId);
  return { count: created.length };
}

export async function updateSprint(
  id: string,
  data: { name?: string; goal?: string | null; startDate?: string | null; endDate?: string | null; productGoals?: SprintProductGoalInput[] },
) {
  const session = await requireAuth();
  const input = parseInput(updateSprintSchema, data);
  const sprint = await assertSprintAccess(session, id, "sprint.manage");
  if (!isDateOrderValid(input.startDate, input.endDate)) throw new ActionError(DATE_ORDER_ERROR);
  const productGoals = input.productGoals;
  if (productGoals?.length) {
    const found = await db.product.count({ where: { id: { in: productGoals.map((row) => row.productId) } } });
    if (found !== productGoals.length) throw new ActionError("Sản phẩm của goal không tồn tại");
  }

  const updated = await db.$transaction(async (tx) => {
    const row = await tx.sprint.update({
      where: { id: sprint.id },
      data: {
        ...(input.name !== undefined && { name: input.name }),
        ...(input.goal !== undefined && { goal: input.goal }),
        ...(input.startDate !== undefined && { startDate: input.startDate }),
        ...(input.endDate !== undefined && { endDate: input.endDate }),
      },
    });
    if (productGoals) {
      await tx.sprintProductGoal.deleteMany({ where: { sprintId: sprint.id, productId: { notIn: productGoals.map((g) => g.productId) } } });
      for (const [sortOrder, { productId, goal }] of productGoals.entries()) {
        await tx.sprintProductGoal.upsert({
          where: { sprintId_productId: { sprintId: sprint.id, productId } },
          create: { sprintId: sprint.id, productId, goal, sortOrder },
          update: { goal, sortOrder },
        });
      }
    }
    return row;
  });
  sprintsChanged(sprint.spaceId);
  if (productGoals) revalidatePath("/calendar");
  return updated;
}

const sprintProductGoalSchema = z
  .object({
    sprintId: z.string().trim().min(1).max(40),
    productId: z.string().trim().min(1, "Thiếu sản phẩm").max(40),
    goal: z.string().max(SPRINT_PRODUCT_GOAL_MAX_LENGTH, "Goal của sản phẩm quá dài"),
  })
  .strict();

/**
 * Sửa goal của 1 sprint cho 1 sản phẩm ngay ở Calendar → "Theo sản phẩm" (owner 2026-11-03: "cho edit luôn cho tiện").
 * Cùng quyền với Edit Sprint (sprint.manage). Goal trống → bỏ goal của sản phẩm khỏi sprint. Trả goal đã lưu (null = đã bỏ).
 */
export async function setSprintProductGoal(input: { sprintId: string; productId: string; goal: string }): Promise<{ goal: string | null }> {
  const session = await requireAuth();
  const { sprintId, productId, goal: raw } = parseInput(sprintProductGoalSchema, input);
  const sprint = await assertSprintAccess(session, sprintId, "sprint.manage");
  const product = await db.product.findUnique({ where: { id: productId }, select: { id: true } });
  if (!product) throw new ActionError("Sản phẩm không tồn tại (có thể đã bị xoá) — hãy tải lại trang");
  const goal = raw.trim();
  if (goal) {
    const sortOrder = await db.sprintProductGoal.count({ where: { sprintId: sprint.id } });
    await db.sprintProductGoal.upsert({
      where: { sprintId_productId: { sprintId: sprint.id, productId: product.id } },
      create: { sprintId: sprint.id, productId: product.id, goal, sortOrder },
      update: { goal },
    });
  } else {
    await db.sprintProductGoal.deleteMany({ where: { sprintId: sprint.id, productId: product.id } });
  }
  sprintsChanged(sprint.spaceId);
  revalidatePath("/calendar");
  return { goal: goal || null };
}

export async function startSprint(id: string) {
  const session = await requireAuth();
  const sprint = await assertSprintAccess(session, id, "sprint.manage");
  if (sprint.status === "COMPLETED") throw new ActionError("Sprint đã hoàn thành, không bắt đầu lại được");

  // Mỗi space chỉ 1 sprint ACTIVE.
  const activeSprint = await db.sprint.findFirst({
    where: { spaceId: sprint.spaceId, status: "ACTIVE" },
    select: { name: true },
  });
  if (activeSprint) throw new ActionError(`Sprint "${activeSprint.name}" đang chạy. Hoàn thành nó trước.`);

  await db.sprint.update({
    where: { id: sprint.id },
    data: { status: "ACTIVE", startDate: new Date() },
  });

  sprintsChanged(sprint.spaceId);
}

/** Sprint kế tiếp nhận việc chưa xong khi đóng sprint `id` (null = không có → Backlog). */
async function nextSprintId(id: string, spaceId: string): Promise<string | null> {
  const sprints = await db.sprint.findMany({ where: { spaceId }, select: { id: true, status: true, startDate: true, createdAt: true } });
  const current = sprints.find((s) => s.id === id);
  return current ? (nextSprintFor(current, sprints)?.id ?? null) : null;
}

export async function completeSprint(id: string, targetSprintId?: string | null) {
  const session = await requireAuth();
  const sprint = await assertSprintAccess(session, id, "sprint.manage");
  if (sprint.status === "COMPLETED") throw new ActionError("Sprint đã hoàn thành");

  // Sprint nhận item chưa xong: cùng space, chưa hoàn thành, khác sprint đang đóng. Không truyền (undefined) → SPRINT KẾ TIẾP
  // (lib/sprint-carryover.ts — owner 23/11); null → về Backlog.
  const chosen = targetSprintId === undefined ? await nextSprintId(sprint.id, sprint.spaceId) : targetSprintId;
  const targetId = await assertOptionalSameSpaceFk(sprint.spaceId, "sprint", chosen, { label: "Sprint đích" });
  if (targetId) {
    if (targetId === sprint.id) throw new ActionError("Sprint đích phải khác sprint đang hoàn thành");
    const target = await db.sprint.findUnique({ where: { id: targetId }, select: { status: true } });
    if (target?.status === "COMPLETED") throw new ActionError("Sprint đích đã hoàn thành");
  }

  const [items, planned] = await Promise.all([
    // Việc PO đề xuất chưa duyệt không tính vào velocity và không chuyển sang sprint kế (giữ nguyên sprint PO đặt).
    db.workItem.findMany({ where: { AND: [{ sprintId: sprint.id }, visibleWorkWhere()] }, select: { status: true, points: true } }),
    db.sprint.findUnique({ where: { id: sprint.id }, select: { endDate: true } }),
  ]);
  // Snapshot velocity tại thời điểm đóng (committed = tổng points, completed = points DONE).
  const committedPoints = items.reduce((s, w) => s + w.points, 0);
  const completedPoints = items.filter((w) => w.status === "DONE").reduce((s, w) => s + w.points, 0);

  await db.$transaction([
    // Item chưa xong → chuyển sang sprint kế (nếu chọn) hoặc trả về backlog. Item chưa quyết định làm (Discovery — chỉ có
    // khi dữ liệu cũ / ghi đua) không sang sprint kế: luôn về backlog.
    db.workItem.updateMany({
      where: { AND: [{ sprintId: sprint.id, status: OPEN_STATUS, intake: { not: "ACCEPTED" } }, visibleWorkWhere()] },
      data: { sprintId: null },
    }),
    db.workItem.updateMany({
      where: { AND: [{ sprintId: sprint.id, status: OPEN_STATUS, ...IN_DELIVERY }, visibleWorkWhere()] },
      data: { sprintId: targetId ?? null },
    }),
    db.sprint.update({
      where: { id: sprint.id },
      // GIỮ ngày kết thúc đã lên kế hoạch (owner 2026-11-03: đóng sprint sáng thứ 2 từng ghi đè endDate = hôm đó → sprint
      // cũ trùng tuần mới, goal tuần trước hiện ở tuần này). Chưa có ngày kết thúc → hôm nay theo giờ VN.
      data: {
        status: "COMPLETED",
        ...(planned?.endDate ? {} : { endDate: vnDateFromYMD(vnToday()) }),
        committedPoints,
        completedPoints,
      },
    }),
  ]);

  sprintsChanged(sprint.spaceId);
}

export async function deleteSprint(id: string) {
  const session = await requireAuth();
  const sprint = await assertSprintAccess(session, id, "sprint.delete");

  // Item của sprint về backlog (không bị xoá).
  await db.$transaction([
    db.workItem.updateMany({ where: { sprintId: sprint.id }, data: { sprintId: null } }),
    db.sprint.delete({ where: { id: sprint.id } }),
  ]);

  sprintsChanged(sprint.spaceId);
}

// Sprint metrics for charts
export async function getSprintMetrics(spaceId: string) {
  const session = await requireAuth();
  const id = await assertSpaceAccess(session, spaceId, "read");
  const sprints = await db.sprint.findMany({
    where: { spaceId: id },
    include: { workItems: { where: visibleWorkWhere(), select: { status: true, points: true } } },
    orderBy: { createdAt: "asc" },
  });
  return sprints.map((s) => {
    const liveTotal = s.workItems.reduce((sum, st) => sum + st.points, 0);
    const liveDone = s.workItems
      .filter((st) => st.status === "DONE")
      .reduce((sum, st) => sum + st.points, 0);
    // Sprint đã đóng → dùng snapshot (immutable); chưa đóng → tính live.
    const useSnapshot = s.status === "COMPLETED" && s.committedPoints != null;
    return {
      id: s.id,
      name: s.name,
      status: s.status,
      totalPoints: useSnapshot ? (s.committedPoints ?? liveTotal) : liveTotal,
      completedPoints: useSnapshot ? (s.completedPoints ?? 0) : liveDone,
      totalStories: s.workItems.length,
      completedStories: s.workItems.filter((st) => st.status === "DONE").length,
      startDate: s.startDate,
      endDate: s.endDate,
    };
  });
}

/**
 * Burndown THẬT: dựng lại "remaining points" theo ngày từ TaskActivity (sự kiện status→DONE)
 * thay vì nội suy tuyến tính. Trả về { totalPoints, days, series:[{day, remaining, ideal}] }.
 */
export async function getSprintBurndown(sprintId: string) {
  const session = await requireAuth();
  const access = await assertSprintAccess(session, sprintId, "read");
  const sprint = await db.sprint.findUnique({
    where: { id: access.id },
    select: {
      startDate: true,
      endDate: true,
      workItems: { where: visibleWorkWhere(), select: { id: true, points: true, status: true, updatedAt: true } },
    },
  });
  if (!sprint || !sprint.startDate) return null;

  const totalPoints = sprint.workItems.reduce((s, w) => s + w.points, 0);
  const pointsById = new Map(sprint.workItems.map((w) => [w.id, w.points]));
  const doneItemIds = sprint.workItems
    .filter((w) => w.status === "DONE")
    .map((w) => w.id);

  // Ngày item chuyển DONE lần cuối (orderBy asc → set ghi đè giữ lần cuối).
  const doneDayById = new Map<string, number>();
  const DAY = 86_400_000;
  const startIdx = Math.floor(new Date(sprint.startDate).getTime() / DAY);
  if (doneItemIds.length > 0) {
    const acts = await db.taskActivity.findMany({
      where: { workItemId: { in: doneItemIds }, field: "status", newValue: "DONE" },
      select: { workItemId: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    });
    for (const a of acts) {
      doneDayById.set(a.workItemId, Math.floor(a.createdAt.getTime() / DAY));
    }
  }

  const endIdx = Math.floor(
    (sprint.endDate ? new Date(sprint.endDate) : new Date()).getTime() / DAY,
  );
  const days = Math.max(endIdx - startIdx + 1, 1);

  // DONE nhưng KHÔNG có activity status→DONE → gán theo updatedAt (kẹp trong khung sprint),
  // tránh tính cháy từ ngày 0 làm đường burndown tụt ngay đầu sprint.
  const updatedDayById = new Map(
    sprint.workItems.map((w) => [w.id, Math.floor(new Date(w.updatedAt).getTime() / DAY)]),
  );

  const series = [];
  for (let i = 0; i < days; i++) {
    const dayIdx = startIdx + i;
    let burned = 0;
    for (const id of doneItemIds) {
      const dIdx =
        doneDayById.get(id) ??
        Math.max(startIdx, Math.min(endIdx, updatedDayById.get(id) ?? endIdx));
      if (dIdx <= dayIdx) burned += pointsById.get(id) ?? 0;
    }
    const ideal = Math.round((totalPoints - (totalPoints * (i + 1)) / days) * 100) / 100;
    series.push({ day: i + 1, remaining: totalPoints - burned, ideal });
  }

  return { totalPoints, days, series };
}

// Move story to sprint (null = về backlog). Sprint phải cùng space với item.
export async function moveToSprint(workItemId: string, sprintId: string | null) {
  const session = await requireAuth();
  const item = await assertWorkItemAccess(session, workItemId, "edit");
  const targetId = await assertOptionalSameSpaceFk(item.spaceId, "sprint", sprintId);
  if (targetId === undefined) throw new ActionError("Sprint không hợp lệ");
  if (targetId) {
    const target = await db.sprint.findUnique({ where: { id: targetId }, select: { status: true } });
    if (target?.status === "COMPLETED") throw new ActionError("Không thể chuyển việc vào sprint đã hoàn thành");
    // Discovery: chỉ việc đã quyết định làm vào sprint được.
    await assertInDelivery([item.id], { sprintId: targetId });
  }
  // Vào sprint: WHERE IN_DELIVERY → không ghi lên item vừa bị "Đưa về Discovery" cùng lúc.
  // Người duyệt đổi sprint việc PO đề xuất chờ duyệt = Duyệt (lib/projects/plan-edit-approve.ts).
  const { count } = await writeWithEditApproval(session, [item.id], { sprintId: targetId }, (client) =>
    client.workItem.updateMany({
      where: { id: item.id, ...(targetId ? IN_DELIVERY : {}) },
      data: { sprintId: targetId },
    }),
  );
  if (count === 0 && targetId) throw new ActionError(INTAKE_CONFLICT);
  if (item.spaceId) sprintsChanged(item.spaceId);
}
