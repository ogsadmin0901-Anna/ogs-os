import "server-only";
import { db } from "@/lib/db";
import { loadVisibleWorkItem } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { taskCode } from "@/lib/crm/customer-work-model";
import type { WorkAreaValue, WorkWorkspaceValue } from "@/lib/tasks/task-area-model";

// OGS-171 — đọc 1 việc theo cùng 1 bản ghi cho API GET /api/v1/tasks/:id và dòng "Không gian · Khách · Nhãn · Dự án · Dịch vụ" ở chi tiết
// việc / việc con. Kiểm xem được bằng loadVisibleWorkItem (thành viên space + Mức bảo mật + lớp chặn HR & FIN của OGS-148).

export interface TaskRef {
  id: string;
  name: string;
}

export interface TaskTarget {
  area: WorkAreaValue | null;
  workspace: WorkWorkspaceValue | null;
  space: { id: string; name: string; key: string; type: string } | null;
  customer: TaskRef | null;
  brand: (TaskRef & { archived: boolean }) | null;
  project: (TaskRef & { code: string | null }) | null;
  service: TaskRef | null;
}

export interface TaskView extends TaskTarget {
  id: string;
  code: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  typeName: string | null;
  pic: TaskRef | null;
  collaborators: TaskRef[];
  /** Hạn: ngày giờ nếu có, không thì ngày (YYYY-MM-DD). */
  dueAt: string | null;
  startAt: string | null;
  sourceOfGrowth: string | null;
  group: string | null;
  team: TaskRef | null;
  isPrivate: boolean;
  subtaskCount: number;
  createdAt: string;
  updatedAt: string;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Dự án của việc = dự án của Epic cha (OGS-163: việc thuộc dự án qua Epic chung). */
const PARENT_PROJECT = { select: { projectGroup: { select: { project: { select: { id: true, name: true, projectCode: true } } } } } } as const;

const TARGET_SELECT = {
  area: true,
  workspace: true,
  space: { select: { id: true, name: true, key: true, type: true } },
  brand: { select: { id: true, name: true, archivedAt: true } },
  service: { select: { id: true, name: true } },
  parent: PARENT_PROJECT,
  crmCustomerLinks: { select: { customer: { select: { id: true, name: true } } }, orderBy: { createdAt: "asc" as const }, take: 1 },
} as const;

type TargetRow = {
  area: string | null;
  workspace: string | null;
  space: { id: string; name: string; key: string; type: string } | null;
  brand: { id: string; name: string; archivedAt: Date | null } | null;
  service: { id: string; name: string } | null;
  parent: { projectGroup: { project: { id: string; name: string; projectCode: string | null } } | null } | null;
  crmCustomerLinks: { customer: { id: string; name: string } }[];
};

function targetOf(row: TargetRow): TaskTarget {
  const project = row.parent?.projectGroup?.project ?? null;
  return {
    area: (row.area as WorkAreaValue | null) ?? null,
    workspace: (row.workspace as WorkWorkspaceValue | null) ?? null,
    space: row.space,
    customer: row.crmCustomerLinks[0]?.customer ?? null,
    brand: row.brand ? { id: row.brand.id, name: row.brand.name, archived: !!row.brand.archivedAt } : null,
    project: project ? { id: project.id, name: project.name, code: project.projectCode } : null,
    service: row.service,
  };
}

/** Đích của việc (Không gian, khách, nhãn, dự án, dịch vụ). Không xem được → ActionError "Mục này không tồn tại…". */
export async function loadTaskTarget(session: AuthSession, workItemId: unknown): Promise<TaskTarget> {
  const item = await loadVisibleWorkItem(session, workItemId);
  const row = await db.workItem.findUniqueOrThrow({ where: { id: item.id }, select: TARGET_SELECT });
  return targetOf(row);
}

/** Đầy đủ 1 việc cho API (cùng bản ghi với mọi màn danh sách / chi tiết — AC3). */
export async function loadTaskView(session: AuthSession, workItemId: unknown): Promise<TaskView> {
  const item = await loadVisibleWorkItem(session, workItemId);
  const row = await db.workItem.findUniqueOrThrow({
    where: { id: item.id },
    select: {
      ...TARGET_SELECT,
      id: true,
      title: true,
      description: true,
      status: true,
      priority: true,
      taskCode: true,
      taskNumber: true,
      deadline: true,
      deadlineAt: true,
      startAt: true,
      sourceOfGrowth: true,
      taskGroup: true,
      securityLevelId: true,
      collaboratorIds: true,
      createdAt: true,
      updatedAt: true,
      workItemType: { select: { name: true } },
      assignee: { select: { id: true, name: true } },
      team: { select: { id: true, name: true } },
      _count: { select: { subtasks: true } },
    },
  });
  const collaborators = row.collaboratorIds.length
    ? await db.user.findMany({ where: { id: { in: row.collaboratorIds } }, select: { id: true, name: true } })
    : [];
  const byId = new Map(collaborators.map((u) => [u.id, u]));
  return {
    ...targetOf(row),
    id: row.id,
    code: row.taskCode ?? taskCode(row.space?.key, row.taskNumber),
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    typeName: row.workItemType?.name ?? null,
    pic: row.assignee,
    collaborators: row.collaboratorIds.flatMap((id) => byId.get(id) ?? []),
    dueAt: row.deadlineAt ? row.deadlineAt.toISOString() : row.deadline ? ymd(row.deadline) : null,
    startAt: row.startAt ? row.startAt.toISOString() : null,
    sourceOfGrowth: row.sourceOfGrowth,
    group: row.taskGroup,
    team: row.team,
    isPrivate: !!row.securityLevelId,
    subtaskCount: row._count.subtasks,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
