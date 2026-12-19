import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import { ActionError } from "@/lib/action-error";
import { assertWorkItemAccess } from "@/lib/authz";
import { isId } from "@/lib/ids";
import type { AuthSession } from "@/lib/require-auth";
import { parseInput } from "@/lib/validations/goal";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { PROJECT_NOT_IN_CLIENTS } from "@/lib/crm/customer-task-target-model";
import { createSubItem, updateSubItem, updateWorkItem } from "@/actions/work-items";
import { finishProjectDefaultEpic, planProjectDefaultEpic, writeProjectDefaultEpic } from "@/lib/projects/project-default-epic";
import { PROJECT_NOT_FOUND, PROJECT_NOT_LINKED, PROJECT_SPACE_MISMATCH, INVALID_TIME, assertService, assertTeam, privateLevelId } from "@/lib/tasks/create-task-core";
import { loadTaskTarget, type TaskTarget } from "@/lib/tasks/task-core-read";
import { TASK_AREA_MSG, WORK_AREAS, areaOfSpace, targetProblem, type WorkAreaValue } from "@/lib/tasks/task-area-model";

// OGS-171 — sửa việc (PATCH /api/v1/tasks/:id) và tạo việc con (POST /api/v1/tasks/:id/subtasks).
//  - Trường thường (tên, mô tả, trạng thái, ưu tiên, PIC, phối hợp, hạn, dự án → Epic cha) đi qua updateWorkItem: cùng luật trạng thái,
//    lịch sử, thông báo, automation như màn chi tiết.
//  - Trường đích (khách, nhãn, dịch vụ, start_at, source_of_growth, group, team, riêng tư) kiểm ở đây rồi ghi 1 giao dịch.
//  - Không đổi được Không gian. Việc Clients cũ chưa có Nhãn: không bắt chọn Nhãn, trừ khi đổi khách (mục 9). Đổi khách → bỏ dự án,
//    dịch vụ (trừ khi gửi kèm giá trị mới — như form, AC2).
//  - Việc con dùng bảng việc con đang có: không có cột đích, đọc của việc cha (G6) — không tính vào bộ đếm việc chính.

const id = z.string().min(1).max(64);

export const taskPatchSchema = z
  .strictObject({
    area: z.enum(WORK_AREAS),
    title: z.string(),
    description: z.string().nullable(),
    status: z.string().max(20),
    priority: z.string().max(20),
    assigneeId: id.nullable(),
    collaboratorIds: z.array(z.string().max(64)).max(60),
    deadline: z.string().max(10).nullable(),
    deadlineAt: z.string().max(40).nullable(),
    customerId: id,
    brandId: id.nullable(),
    projectId: id.nullable(),
    serviceId: id.nullable(),
    startAt: z.string().max(40).nullable(),
    sourceOfGrowth: z.string().trim().max(200).nullable(),
    group: z.string().trim().max(200).nullable(),
    teamId: id.nullable(),
    isPrivate: z.boolean(),
  })
  .partial();

function instantOrNull(raw: string | null | undefined): Date | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === "") return null;
  const at = new Date(raw);
  if (Number.isNaN(at.getTime())) throw new ActionError(INVALID_TIME);
  return at;
}

export async function updateTaskCore(session: AuthSession, workItemId: string, raw: unknown): Promise<void> {
  const patch = parseInput(taskPatchSchema, raw);
  const target = await assertWorkItemAccess(session, workItemId, "edit");
  const current = await db.workItem.findUniqueOrThrow({
    where: { id: target.id },
    select: {
      id: true,
      area: true,
      spaceId: true,
      brandId: true,
      typeId: true,
      opsGroup: true,
      parentId: true,
      space: { select: { type: true } },
      workItemType: { select: { name: true } },
      parent: { select: { projectGroup: { select: { projectId: true } } } },
      crmCustomerLinks: { select: { customerId: true }, orderBy: { createdAt: "asc" } },
    },
  });
  const area: WorkAreaValue =
    (current.area as WorkAreaValue | null) ??
    areaOfSpace({ spaceType: current.space?.type, opsGroup: current.opsGroup, typeName: current.workItemType?.name });
  if (patch.area && patch.area !== area) throw new ActionError(TASK_AREA_MSG.areaLocked);
  const spaceId = current.spaceId ?? "";

  // ---- Khách → Nhãn ----
  const currentCustomerId = current.crmCustomerLinks[0]?.customerId ?? null;
  const customerChanged = patch.customerId !== undefined && patch.customerId !== currentCustomerId;
  const nextCustomerId = patch.customerId ?? currentCustomerId;
  if (customerChanged) {
    const customer = isId(patch.customerId)
      ? await db.crmCustomer.findFirst({ where: { AND: [{ id: patch.customerId, spaceId }, customerViewWhere(session.user.workScope)] }, select: { id: true } })
      : null;
    if (area !== "CLIENTS") throw new ActionError(TASK_AREA_MSG.customerOnlyClients);
    if (!customer) throw new ActionError(TASK_AREA_MSG.customerNotFound);
  }
  const touchesTarget = customerChanged || patch.brandId !== undefined;
  const nextBrandId = patch.brandId !== undefined ? patch.brandId : customerChanged ? null : current.brandId;
  if (touchesTarget) {
    const brandRow = nextBrandId && isId(nextBrandId)
      ? await db.customerBrand.findUnique({ where: { id: nextBrandId }, select: { customerId: true, archivedAt: true } })
      : null;
    const problem = targetProblem({
      area,
      customerId: area === "CLIENTS" ? nextCustomerId : patch.customerId,
      brandId: nextBrandId,
      brand: brandRow ? { customerId: brandRow.customerId, archived: !!brandRow.archivedAt && nextBrandId !== current.brandId } : null,
      editing: { customerChanged },
    });
    if (problem) throw new ActionError(problem);
  }

  // ---- Dự án (Epic chung) ----
  const currentProjectId = current.parent?.projectGroup?.projectId ?? null;
  const nextProjectId = patch.projectId !== undefined ? patch.projectId : customerChanged ? null : currentProjectId;
  let parentPatch: { parentId: string | null } | null = null;
  if (nextProjectId !== currentProjectId) {
    if (!nextProjectId) parentPatch = { parentId: null };
    else {
      if (!isId(nextProjectId)) throw new ActionError(PROJECT_NOT_FOUND);
      const project = await db.spaceProject.findFirst({
        where: { AND: [await readableProjectWhere(session), { id: nextProjectId }] },
        select: { id: true, name: true, spaceId: true, productId: true },
      });
      if (!project) throw new ActionError(PROJECT_NOT_FOUND);
      if (project.spaceId !== spaceId) throw new ActionError(area === "CLIENTS" ? PROJECT_NOT_IN_CLIENTS : PROJECT_SPACE_MISMATCH);
      if (area === "CLIENTS" && nextCustomerId) {
        const linked = await db.crmCustomerProject.findUnique({
          where: { customerId_projectId: { customerId: nextCustomerId, projectId: project.id } },
          select: { projectId: true },
        });
        if (!linked) throw new ActionError(PROJECT_NOT_LINKED);
      }
      const group = await planProjectDefaultEpic(session, project);
      const epic = await db.$transaction((tx) => writeProjectDefaultEpic(tx, group));
      await finishProjectDefaultEpic(group, epic.created);
      parentPatch = { parentId: epic.epicId };
    }
  }

  // ---- Trường đích khác ----
  const serviceId =
    patch.serviceId !== undefined
      ? await assertService(patch.serviceId, area === "CLIENTS" ? spaceId : null)
      : customerChanged
        ? null
        : undefined;
  const teamId = patch.teamId !== undefined ? await assertTeam(patch.teamId) : undefined;
  const securityLevelId = patch.isPrivate !== undefined ? await privateLevelId(spaceId, session.user.id, patch.isPrivate) : undefined;
  const startAt = instantOrNull(patch.startAt);

  // ---- Ghi: trường thường qua updateWorkItem ----
  const std: Record<string, unknown> = {};
  for (const key of ["title", "description", "status", "priority", "assigneeId", "collaboratorIds", "deadline", "deadlineAt"] as const) {
    if (patch[key] !== undefined) std[key] = patch[key];
  }
  if (parentPatch) Object.assign(std, parentPatch);
  if (Object.keys(std).length > 0) await updateWorkItem(current.id, std);

  const data = {
    ...(touchesTarget ? { brandId: nextBrandId } : {}),
    ...(serviceId !== undefined ? { serviceId } : {}),
    ...(teamId !== undefined ? { teamId } : {}),
    ...(securityLevelId !== undefined ? { securityLevelId } : {}),
    ...(startAt !== undefined ? { startAt } : {}),
    ...(patch.sourceOfGrowth !== undefined ? { sourceOfGrowth: patch.sourceOfGrowth || null } : {}),
    ...(patch.group !== undefined ? { taskGroup: patch.group || null } : {}),
  };
  if (Object.keys(data).length === 0 && !customerChanged) return;
  await db.$transaction(async (tx) => {
    if (Object.keys(data).length > 0) await tx.workItem.update({ where: { id: current.id }, data });
    if (customerChanged && nextCustomerId) {
      await tx.crmCustomerWorkItem.deleteMany({ where: { workItemId: current.id } });
      await tx.crmCustomerWorkItem.create({ data: { customerId: nextCustomerId, workItemId: current.id, createdById: session.user.id } });
    }
  });
}

// ---------- Việc con ----------

export const subtaskCreateSchema = z.strictObject({
  title: z.string(),
  description: z.string().optional(),
  assigneeId: id.optional(),
  priority: z.string().max(20).optional(),
  status: z.string().max(20).optional(),
  deadline: z.string().max(10).optional(),
});

export interface CreatedSubtask {
  id: string;
  code: string | null;
  parentId: string;
  /** Đích đọc từ việc cha (chỉ đọc). */
  target: TaskTarget;
}

/** Tạo việc con dưới 1 việc (cần quyền sửa việc cha — như nút Thêm việc con). Đích lấy của việc cha. */
export async function createSubtaskCore(session: AuthSession, parentId: string, raw: unknown): Promise<CreatedSubtask> {
  const input = parseInput(subtaskCreateSchema, raw);
  const created = await createSubItem({ title: input.title, workItemId: parentId, assigneeId: input.assigneeId });
  const rest: Record<string, unknown> = {};
  for (const key of ["description", "priority", "status", "deadline"] as const) if (input[key] !== undefined) rest[key] = input[key];
  if (Object.keys(rest).length > 0) await updateSubItem(created.id, rest);
  const parent = await db.workItem.findUnique({ where: { id: created.workItemId }, select: { space: { select: { key: true } } } });
  return {
    id: created.id,
    code: parent?.space?.key && created.taskNumber != null ? `${parent.space.key}-${created.taskNumber}` : null,
    parentId: created.workItemId,
    target: await loadTaskTarget(session, created.workItemId),
  };
}
