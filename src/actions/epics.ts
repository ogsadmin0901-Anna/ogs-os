"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { EPIC_TYPE_NAME, ensureEpicType } from "@/lib/epic-type";
import { createWorkItem } from "@/actions/work-items";
import { setEpicGoal } from "@/actions/goal-epics";
import { canViewGoalsUser, requireGoalViewer } from "@/lib/goal-access";
import { ActionError } from "@/lib/action-error";
import { normalizeWorkItemTitle } from "@/lib/work-item-title";
import { parseDateOnly, DATE_ONLY_ERROR, isDateOrderValid } from "@/lib/date-only";
import { vnDateOnly } from "@/lib/vn-time";
import { IN_DELIVERY, IN_DISCOVERY } from "@/lib/intake";
import { writeWithEditApproval } from "@/lib/projects/plan-edit-approve";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import {
  assertCanEditWorkItem,
  assertId,
  assertOptionalId,
  assertOptionalSpaceMemberUser,
  assertSpaceAccess,
  loadVisibleWorkItem,
  readableWorkItemWhere,
  WORK_ITEM_NOT_FOUND,
} from "@/lib/authz";
import { WORK_ITEM_STATUSES } from "@/lib/work-item-status";
import { inTransaction, patchTouchesReminder, syncWorkReminders } from "@/lib/work-reminder";

/** Cột @db.Date → "YYYY-MM-DD" (như activityValue của work-items.ts). */
const ymdOfDate = (value: Date) => value.toISOString().slice(0, 10);

/**
 * Epics are WorkItems with workItemType.name = "Epic".
 * These actions are convenience wrappers that filter work items by type.
 * Quyền (docs/AUTHZ.md): xem = thành viên space + security level; tạo = "create"; sửa = "edit"; xoá = "delete" — sửa /
 * xoá epic của mình (tạo / được giao / phụ trách) chỉ cần quyền "của mình".
 */

/** Epic: mọi trạng thái trừ Bị chặn (Bị chặn cần lý do — dành cho task, OGS-35). */
const EPIC_STATUSES = new Set<string>(WORK_ITEM_STATUSES.filter((s) => s !== "BLOCKED"));
const EPIC_OUTPUT_MAX = 5000;
const EPIC_PRIORITIES = new Set(["HIGH", "MEDIUM", "LOW", "CRITICAL"]);
const DESCRIPTION_MAX = 200_000;

export async function getEpics(filters?: {
  status?: string;
  productId?: string;
  goalId?: string;
  spaceId?: string;
  /** Gồm cả Epic / việc PO đề xuất chưa duyệt (trang dự án, ô chọn Epic của panel việc mở thẳng). Mặc định ẩn. */
  includeProposals?: boolean;
}) {
  const session = await requireAuth();
  const conditions: Prisma.WorkItemWhereInput[] = [
    { workItemType: { name: EPIC_TYPE_NAME } },
    // Thành viên space + security level (không phải thành viên → không thấy epic nào của space đó).
    readableWorkItemWhere(session),
  ];
  // Epic PO đề xuất chưa duyệt không phải việc thật (lib/projects/plan-visibility.ts); tiến độ chỉ đếm việc thật.
  const proposals = filters?.includeProposals === true;
  if (!proposals) conditions.push(visibleWorkWhere());
  const childWhere: Prisma.WorkItemWhereInput = proposals ? IN_DELIVERY : { AND: [IN_DELIVERY, visibleWorkWhere()] };
  if (filters?.status) conditions.push({ status: enumField(filters.status, EPIC_STATUSES, "Trạng thái") as "TODO" });
  if (filters?.productId) conditions.push({ productId: assertId(filters.productId, "productId") });
  if (filters?.goalId) conditions.push({ goalId: assertId(filters.goalId, "goalId") });
  if (filters?.spaceId) conditions.push({ spaceId: assertId(filters.spaceId, "spaceId") });

  const [rows, canViewGoals] = await Promise.all([db.workItem.findMany({
    where: { AND: conditions },
    include: {
      product: { select: { id: true, name: true } },
      goal: { select: { id: true, title: true } },
      assignee: { select: { id: true, name: true, avatarUrl: true } },
      workItemType: { select: { id: true, name: true, icon: true, color: true } },
      // Tiến độ / số việc của epic chỉ tính việc đã quyết định làm (đề xuất ở Discovery / Không làm không tính).
      _count: { select: { children: { where: childWhere } } },
      children: { where: childWhere, select: { status: true } },
    },
    orderBy: [{ backlogOrder: "asc" }, { createdAt: "desc" }],
  }), canViewGoalsUser(session.user.id)]);
  // OGS-267: goal gắn trên epic là dữ liệu mục tiêu công ty — chỉ CEO; người khác không nhận tên goal (lọc theo goalId vẫn chạy như cũ).
  return canViewGoals ? rows : rows.map((row) => ({ ...row, goal: null }));
}

export async function getEpic(id: string) {
  const session = await requireAuth();
  // Không có / không xem được (thành viên space + security level) → cùng 1 câu WORK_ITEM_NOT_FOUND.
  const visible = await loadVisibleWorkItem(session, id);
  const [epic, canViewGoals] = await Promise.all([db.workItem.findUnique({
    where: { id: visible.id },
    include: {
      product: { select: { id: true, name: true } },
      goal: { select: { id: true, title: true } },
      assignee: { select: { id: true, name: true, avatarUrl: true } },
      workItemType: { select: { id: true, name: true, icon: true, color: true } },
      // _count.children = số mục CÒN Ở DISCOVERY (Cần quyết định / Tiếp theo / Để sau) người xem thấy được → link
      // "+N trong Discovery" của panel epic.
      _count: { select: { children: { where: { AND: [readableWorkItemWhere(session), IN_DISCOVERY] } } } },
      // Việc con = việc đã vào Backlog (Làm ngay); mục còn ở Discovery / Không làm chỉ ở tab Discovery.
      children: {
        where: { AND: [readableWorkItemWhere(session), IN_DELIVERY] },
        include: {
          assignee: { select: { id: true, name: true, avatarUrl: true } },
          workItemType: { select: { id: true, name: true, color: true } },
          _count: { select: { subtasks: true } },
          subtasks: { select: { status: true } },
        },
        orderBy: { backlogOrder: "asc" },
      },
    },
  }), canViewGoalsUser(session.user.id)]);
  if (!epic) return null;
  // OGS-267: không phải CEO → không gửi goal, panel epic ẩn ô Goal (canViewGoals).
  return { ...epic, goal: canViewGoals ? epic.goal : null, canViewGoals };
}

export async function createEpic(data: {
  title: string;
  description?: string;
  priority?: string;
  startDate?: string;
  endDate?: string;
  productId?: string;
  goalId?: string;
  assigneeId?: string;
  spaceId: string;
}) {
  const session = await requireAuth();

  // Kiểm quyền TRƯỚC khi tạo loại Epic (ensureEpicType ghi DB).
  const spaceId = await assertSpaceAccess(session, data.spaceId, "create");

  // "Tạo epic trong goal" (timeline): kiểm TRƯỚC khi tạo để không sinh epic mồ côi khi gắn goal thất bại.
  const goalId = data.goalId ? assertId(data.goalId, "goalId") : null;
  if (goalId) {
    await requireGoalViewer();
    const goal = await db.goal.findUnique({ where: { id: goalId }, select: { id: true } });
    if (!goal) throw new ActionError("Goal không tồn tại");
    // Gắn goal = sửa epic; epic vừa tạo là CỦA MÌNH (reporter) → đủ "Sửa việc của mình" (setEpicGoal kiểm lại theo epic).
    await assertSpaceAccess(session, spaceId, "issue.edit_own");
  }

  const epicType = await ensureEpicType(spaceId);
  // Đi qua createWorkItem để epic có taskNumber (EXC-n), reporter, automation/notification như item khác.
  // Chỉ chuyển các trường của epic (không spread input của client).
  const epic = await createWorkItem({
    title: data.title,
    description: data.description,
    startDate: data.startDate,
    endDate: data.endDate,
    productId: data.productId,
    assigneeId: data.assigneeId,
    spaceId,
    typeId: epicType.id,
    priority: data.priority ?? "MEDIUM",
  });
  if (goalId) await setEpicGoal(epic.id, goalId); // cùng đường với gắn tay: kiểm Epic-only + ghi activity
  return epic;
}

/** Epic xem được + quyền `level` trên space của nó. */
async function requireEpicAccess(id: unknown, level: "edit" | "delete") {
  const session = await requireAuth();
  const epic = await loadVisibleWorkItem(session, id);
  const type = epic.typeId
    ? await db.workItemType.findUnique({ where: { id: epic.typeId }, select: { name: true } })
    : null;
  if (type?.name !== EPIC_TYPE_NAME) throw new ActionError(WORK_ITEM_NOT_FOUND);
  await assertCanEditWorkItem(session, epic, level);
  return epic;
}

/**
 * Ngày của epic: "YYYY-MM-DD" (năm 2000–2100). Tương thích ngược: chuỗi ISO có giờ (plan-detail gửi toISOString() của
 * 00:00 giờ máy) → ngày lịch VN của thời điểm đó. undefined giữ nguyên, null / "" xoá ngày.
 */
const ISO_INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
function epicDate(value: unknown): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const ymd = parseDateOnly(value);
  if (ymd) return ymd;
  if (typeof value === "string" && ISO_INSTANT_RE.test(value)) {
    const instant = new Date(value);
    if (!Number.isNaN(instant.getTime())) {
      const day = vnDateOnly(instant);
      const ymdOfDay = day.toISOString().slice(0, 10);
      const checked = parseDateOnly(ymdOfDay);
      if (checked) return checked;
    }
  }
  throw new ActionError(DATE_ONLY_ERROR);
}

function enumField(value: unknown, allowed: Set<string>, label: string): string {
  if (typeof value !== "string" || !allowed.has(value)) throw new ActionError(`${label} không hợp lệ`);
  return value;
}

// Field được sửa qua updateEpic (panel epic, kéo thanh timeline, plan). Đổi goal → setEpicGoal (goal-epics.ts).
export async function updateEpic(id: string, data: Record<string, unknown>) {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new ActionError("Dữ liệu không hợp lệ");
  const epic = await requireEpicAccess(id, "edit");
  const updateData: Prisma.WorkItemUncheckedUpdateInput = {};

  if ("title" in data) updateData.title = normalizeWorkItemTitle(data.title);
  if ("description" in data) {
    const description = data.description;
    if (description !== null && (typeof description !== "string" || description.length > DESCRIPTION_MAX)) {
      throw new ActionError("Mô tả không hợp lệ");
    }
    updateData.description = description;
  }
  if ("status" in data) updateData.status = enumField(data.status, EPIC_STATUSES, "Trạng thái") as "TODO";
  if ("priority" in data) updateData.priority = enumField(data.priority, EPIC_PRIORITIES, "Độ ưu tiên") as "MEDIUM";
  if ("assigneeId" in data) {
    const assigneeId = await assertOptionalSpaceMemberUser(epic.spaceId, data.assigneeId);
    if (assigneeId !== undefined) updateData.assigneeId = assigneeId;
  }
  if ("productId" in data) {
    const productId = assertOptionalId(data.productId, "Sản phẩm");
    if (productId && !(await db.product.findUnique({ where: { id: productId }, select: { id: true } }))) {
      throw new ActionError("Sản phẩm không tồn tại");
    }
    if (productId !== undefined) updateData.productId = productId;
  }
  const startDate = epicDate(data.startDate);
  const endDate = epicDate(data.endDate);
  if (!isDateOrderValid(startDate, endDate)) throw new ActionError("Ngày kết thúc phải sau ngày bắt đầu");
  if (startDate !== undefined) updateData.startDate = startDate;
  if (endDate !== undefined) updateData.endDate = endDate;
  // OGS-35: đầu ra + mốc bàn giao của Epic (PIC = assigneeId).
  if ("epicOutput" in data) {
    const output = data.epicOutput;
    if (output !== null && (typeof output !== "string" || output.length > EPIC_OUTPUT_MAX)) throw new ActionError(`Đầu ra tối đa ${EPIC_OUTPUT_MAX} ký tự`);
    updateData.epicOutput = output?.trim() || null;
  }
  const deliveryDate = epicDate(data.deliveryDate);
  if (deliveryDate !== undefined) updateData.deliveryDate = deliveryDate;

  // Log đổi hạn mốc (OGS-66): giá trị cũ đọc trước khi ghi.
  const before = deliveryDate !== undefined
    ? await db.workItem.findUnique({ where: { id: epic.id }, select: { deliveryDate: true } })
    : null;
  // Người duyệt sửa Epic PO đề xuất chờ duyệt (tiêu đề, mô tả, người làm, ưu tiên, trạng thái) = Duyệt (lib/projects/plan-edit-approve.ts).
  // Nhắc hạn mốc (OGS-66): đổi mốc bàn giao / PIC / trạng thái → hủy nhắc cũ + tạo nhắc mới trong cùng giao dịch.
  const session = await requireAuth();
  const syncReminders = patchTouchesReminder(updateData as Record<string, unknown>);
  const updated = await writeWithEditApproval(session, [epic.id], updateData as Record<string, unknown>, (client) =>
    syncReminders
      ? inTransaction(client, async (tx) => {
          const row = await tx.workItem.update({ where: { id: epic.id }, data: updateData });
          await syncWorkReminders(tx, epic.id);
          return row;
        })
      : client.workItem.update({ where: { id: epic.id }, data: updateData }),
  );
  const oldDay = before?.deliveryDate ? ymdOfDate(before.deliveryDate) : "";
  const newDay = updated.deliveryDate ? ymdOfDate(updated.deliveryDate) : "";
  if (before && oldDay !== newDay) {
    await db.taskActivity
      .create({ data: { workItemId: epic.id, userId: session.user.id, field: "deliveryDate", oldValue: oldDay || null, newValue: newDay || null } })
      .catch(() => {});
  }
  revalidatePath(`/spaces/${updated.spaceId}`);
  return updated;
}

// Item con của epic KHÔNG bị xoá — chỉ gỡ liên kết (cùng đường xoá với work item khác).
export async function deleteEpic(id: string) {
  const { deleteWorkItemWithRelations } = await import("@/actions/work-item-delete");
  return deleteWorkItemWithRelations(id, "epic");
}

// Get epics for timeline (with dates)
export async function getEpicsTimeline(productId?: string) {
  const session = await requireAuth();
  const conditions: Prisma.WorkItemWhereInput[] = [
    { workItemType: { name: EPIC_TYPE_NAME } },
    { OR: [{ startDate: { not: null } }, { endDate: { not: null } }] },
    readableWorkItemWhere(session),
    // Epic PO đề xuất chưa duyệt không lên timeline (lib/projects/plan-visibility.ts).
    visibleWorkWhere(),
  ];
  if (productId) conditions.push({ productId: assertId(productId, "productId") });

  return db.workItem.findMany({
    where: { AND: conditions },
    include: {
      product: { select: { id: true, name: true } },
      assignee: { select: { id: true, name: true } },
      children: { where: { AND: [IN_DELIVERY, visibleWorkWhere()] }, select: { status: true } },
    },
    orderBy: { startDate: "asc" },
  });
}
