"use server";

import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { parseInput } from "@/lib/validations/goal";
import { ActionError } from "@/lib/action-error";
import { getSpaceAccess, readableWorkItemWhere, type SpaceAccessInfo } from "@/lib/authz";
import { IN_DELIVERY } from "@/lib/intake";
import { hasProjectsSpaceType } from "@/lib/space-types";
import { OPEN_STATUS } from "@/lib/work-item-status";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { readableProjectIds, readableProjectWhere } from "@/lib/projects/project-access";
import { displayCode, legacyCode } from "@/lib/work-item-task-code";
import { loadDepartmentParents } from "@/lib/hr/queries";
import { withDescendants } from "@/lib/hr/hr-model";
import { addDays, weekRange, type Ymd } from "@/lib/calendar-time";
import {
  buildWorkload,
  CAPACITY_INVALID,
  normalizeWeekStart,
  validateCapacity,
  workloadDueIso,
  type WorkloadResult,
} from "@/lib/projects/workload-model";

// Tab "Workload" của space (OGS-79, spec 02.4): tải việc theo PIC lấy thẳng từ việc gốc + năng lực tuần (User.weeklyCapacityHours).
// Luật: lib/projects/workload-model.ts. Quyền:
//  - Xem: ai xem được tab Projects của space (thành viên space Scrum / ADMIN). Chỉ đếm việc người xem đọc được (readableWorkItemWhere —
//    security level), bỏ việc PO đề xuất chưa duyệt / còn ở Discovery. Tên dự án chỉ hiện khi người xem xem được dự án đó.
//  - Sửa năng lực: "Sửa việc của người khác" (issue.edit) trong space = sửa được mọi dự án của space. Người khác chỉ xem.

const idSchema = z.string().trim().min(1).max(40);
const optionalId = z.union([idSchema, z.literal("")]).nullish();
/** Số việc tối đa nạp cho 1 lần tính. */
const WORKLOAD_TASKS_MAX = 5000;
const NOT_PROJECT_SPACE = "Space này không có mục Dự án";
const NO_EDIT_CAPACITY = "Bạn không có quyền sửa năng lực";

export interface WorkloadOption {
  id: string;
  name: string;
}

export interface WorkloadFilterOptions {
  projects: WorkloadOption[];
  teams: WorkloadOption[];
  canEditCapacity: boolean;
}

export interface WorkloadData extends WorkloadResult {
  weekStart: Ymd;
}

function assertProjectSpace(access: SpaceAccessInfo): void {
  if (!hasProjectsSpaceType(access.spaceType)) throw new ActionError(NOT_PROJECT_SPACE);
}

const canEditCapacity = (access: SpaceAccessInfo): boolean => access.canEdit;

/** Ô lọc của tab: dự án người xem xem được trong space, team = phòng ban đang hoạt động trên Sơ đồ tổ chức (HR). */
export async function getWorkloadFilterOptions(spaceId: string): Promise<WorkloadFilterOptions> {
  const session = await requireAuth();
  const id = parseInput(idSchema, spaceId);
  const access = await getSpaceAccess(session, id);
  assertProjectSpace(access);
  const [projects, teams] = await Promise.all([
    db.spaceProject.findMany({
      where: { AND: [await readableProjectWhere(session), { spaceId: id }] },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    db.hrDepartment.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
  ]);
  return { projects, teams, canEditCapacity: canEditCapacity(access) };
}

/** Người thuộc phòng `teamId` hoặc phòng con (phòng chính hoặc kiêm nhiệm) — cùng cách lọc Team của Tổng quan CEO. */
async function teamUserIds(teamId: string): Promise<Set<string>> {
  const parents = await loadDepartmentParents();
  if (!parents.has(teamId)) throw new ActionError("Team không tồn tại");
  const deptIds = [...withDescendants([teamId], parents)];
  const rows = await db.employee.findMany({
    where: { userId: { not: null }, OR: [{ departmentId: { in: deptIds } }, { secondaryDepartments: { some: { departmentId: { in: deptIds } } } }] },
    select: { userId: true },
  });
  return new Set(rows.flatMap((r) => (r.userId ? [r.userId] : [])));
}

const getSchema = z.strictObject({
  spaceId: idSchema,
  weekStart: z.string().trim().max(10).nullish(),
  projectId: optionalId,
  teamId: optionalId,
});

/** Cột @db.Date của ngày `ymd`. */
const dbDate = (ymd: Ymd): Date => new Date(`${ymd}T00:00:00.000Z`);

/** Bảng Workload của space theo tuần / dự án / team. */
export async function getWorkload(input: z.input<typeof getSchema>): Promise<WorkloadData> {
  const session = await requireAuth();
  const data = parseInput(getSchema, input);
  const access = await getSpaceAccess(session, data.spaceId);
  assertProjectSpace(access);
  const now = new Date();
  const weekStart = normalizeWeekStart(data.weekStart, now);
  const { to } = weekRange(weekStart);

  const and: Prisma.WorkItemWhereInput[] = [
    readableWorkItemWhere(session),
    visibleWorkWhere(),
    IN_DELIVERY,
    { spaceId: access.spaceId, status: OPEN_STATUS },
    // Loại việc: thu hẹp ở DB, quyết định cuối ở model (isWorkloadTypeName).
    {
      workItemType: {
        OR: [
          { name: { equals: "story", mode: "insensitive" } },
          { name: { equals: "task", mode: "insensitive" } },
          { name: { contains: "bug", mode: "insensitive" } },
        ],
      },
    },
    // Bỏ việc có hạn sau tuần (model lọc chính xác phần "trước tuần mà chưa quá hạn").
    {
      OR: [
        { deadlineAt: { lt: to } },
        { deadlineAt: null, deadline: { lte: dbDate(addDays(weekStart, 6)) } },
        { deadlineAt: null, deadline: null },
      ],
    },
  ];
  if (data.projectId) {
    const readable = await readableProjectIds(session, [data.projectId]);
    const inSpace = readable.has(data.projectId)
      ? await db.spaceProject.count({ where: { id: data.projectId, spaceId: access.spaceId } })
      : 0;
    if (inSpace === 0) throw new ActionError("Dự án không tồn tại hoặc bạn không có quyền xem");
    // Việc con trực tiếp của Epic thuộc dự án (giống tab Tiến độ — OGS-66).
    and.push({ parent: { projectGroup: { projectId: data.projectId } } });
  }
  const team = data.teamId ? await teamUserIds(data.teamId) : null;
  if (team) and.push({ assigneeId: { in: [...team] } });

  const rows = await db.workItem.findMany({
    where: { AND: and },
    select: {
      id: true, title: true, status: true, spaceId: true, taskCode: true, taskNumber: true, estimate: true, deadline: true, deadlineAt: true,
      workItemType: { select: { name: true } },
      assignee: { select: { id: true, name: true } },
      space: { select: { key: true } },
      parent: { select: { projectGroup: { select: { project: { select: { id: true, name: true } } } } } },
    },
    orderBy: { id: "asc" },
    take: WORKLOAD_TASKS_MAX,
  });
  if (rows.length === WORKLOAD_TASKS_MAX) console.warn(`[workload] space ${access.spaceId} vượt trần ${WORKLOAD_TASKS_MAX} việc — chỉ tính ${WORKLOAD_TASKS_MAX} việc đầu`);

  const projectOf = (r: (typeof rows)[number]) => r.parent?.projectGroup?.project ?? null;
  const readableProjects = await readableProjectIds(session, rows.map((r) => projectOf(r)?.id));
  const assigneeIds = [...new Set(rows.flatMap((r) => (r.assignee ? [r.assignee.id] : [])))];
  const capacityRows = assigneeIds.length
    ? await db.user.findMany({ where: { id: { in: assigneeIds } }, select: { id: true, weeklyCapacityHours: true } })
    : [];
  const capacities = new Map(capacityRows.map((u) => [u.id, u.weeklyCapacityHours === null ? null : u.weeklyCapacityHours.toNumber()]));

  const result = buildWorkload(
    rows.map((r) => {
      const project = projectOf(r);
      return {
        id: r.id,
        spaceId: r.spaceId,
        code: displayCode(r, legacyCode(r.space?.key, r.taskNumber)),
        title: r.title,
        status: r.status,
        typeName: r.workItemType?.name ?? null,
        assignee: r.assignee,
        estimate: r.estimate,
        due: workloadDueIso(r),
        projectName: project && readableProjects.has(project.id) ? project.name : null,
      };
    }),
    { weekStart, now, teamUserIds: team, capacities },
  );
  return { ...result, weekStart };
}

const capacitySchema = z.strictObject({
  spaceId: idSchema,
  userId: idSchema,
  hours: z.number().nullable(),
});

/** Lưu năng lực tuần (giờ) của 1 người; null = xoá (về "—"). Trả số đã lưu. */
export async function setWeeklyCapacity(input: z.input<typeof capacitySchema>): Promise<{ userId: string; hours: number | null }> {
  const session = await requireAuth();
  const data = parseInput(capacitySchema, input);
  const access = await getSpaceAccess(session, data.spaceId);
  assertProjectSpace(access);
  if (!canEditCapacity(access)) throw new ActionError(NO_EDIT_CAPACITY);
  const checked = validateCapacity(data.hours);
  if (!checked.ok) throw new ActionError(CAPACITY_INVALID);
  // Chỉ người của space: thành viên, hoặc đang được giao việc trong space (vd đã rời space nhưng còn việc).
  const [member, assigned] = await Promise.all([
    db.spaceMember.findFirst({ where: { spaceId: access.spaceId, userId: data.userId }, select: { userId: true } }),
    db.workItem.findFirst({ where: { spaceId: access.spaceId, assigneeId: data.userId }, select: { id: true } }),
  ]);
  if (!member && !assigned) throw new ActionError("Người này không thuộc space");
  await db.user.update({ where: { id: data.userId }, data: { weeklyCapacityHours: checked.value } });
  return { userId: data.userId, hours: checked.value };
}
