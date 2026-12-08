"use server";

// Tab "Dự án & Việc" của hồ sơ khách (OGS-61): gắn dự án / task CÓ SẴN (kể cả ở space khác) vào khách bằng bảng nối
// (crm_customer_project, crm_customer_work_item), gỡ, tạo task mới gắn khách, đổi trạng thái / hạn ngay trong tab.
// Đổi trạng thái / hạn / tạo task đi qua hàm có sẵn (updateWorkItem / createWorkItem) → sửa đúng bản ghi gốc, lịch sử task ghi lại.
// Quyền (spec mục 8):
//  - Xem tab: thành viên space CRM của khách; task / dự án ở space (hoặc dự án Riêng tư) người xem không xem được thì không hiện.
//  - Gắn / gỡ: sửa được khách (customerCan.edit) VÀ xem được task / dự án đó.
//  - Đổi trạng thái / hạn, tạo task: quyền sửa / tạo ở space gốc của task (updateWorkItem / createWorkItem tự kiểm).
// Luật thuần (hạn GMT+7, bộ lọc, mã task): src/lib/crm/customer-work-model.ts.

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { assertSalesId, requireSales } from "@/lib/sales/access";
import { customerCan, customerDeniedMessage, type CustomerCan, type HasSpacePermission } from "@/lib/crm/customer-permissions";
import { getSpaceMembership, isId, isSystemAdmin, loadVisibleWorkItem, readableWorkItemWhere, type SpaceMembership } from "@/lib/authz";
import { decideOwnedAccess, isOwnedBy } from "@/lib/space-decision";
import { myProjectItemIds } from "@/lib/projects/project-item-access";
import { IN_DELIVERY } from "@/lib/intake";
import { parseInput } from "@/lib/validations/goal";
import { loadProjectAccess, readableProjectIds, readableProjectWhere } from "@/lib/projects/project-access";
import { toProjectStatus, type ProjectStatus } from "@/lib/projects/check-in";
import { createWorkItem, updateWorkItem } from "@/actions/work-items";
import { quickCreateDescription, quickCreateTypes } from "@/lib/quick-create/quick-create-model";
import {
  ALREADY_LINKED,
  effectiveDeadline,
  LINK_NOT_FOUND,
  nearestOpenDeadline,
  parseTaskCode,
  taskCode,
  type CustomerWorkStatus,
} from "@/lib/crm/customer-work-model";

export interface CustomerWorkPerson {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export interface CustomerWorkTask {
  id: string;
  /** "OGS-55" ("" khi việc cũ chưa có số). */
  code: string;
  title: string;
  spaceId: string;
  spaceName: string;
  status: CustomerWorkStatus;
  assigneeId: string | null;
  assignee: CustomerWorkPerson | null;
  /** Ô Hạn (ngày) cũ — ISO UTC-midnight của ngày GMT+7. */
  deadline: string | null;
  /** Ô "Hạn (ngày giờ)" — ISO. */
  deadlineAt: string | null;
  /** Hạn thật (ngày giờ, hoặc 23:59 GMT+7 của ô ngày) — ISO. */
  due: string | null;
  /** Dự án của task (qua Epic) — null khi không thuộc dự án hoặc người xem không xem được dự án. */
  project: { id: string; name: string } | null;
  /** Người xem sửa được task ở space gốc (đổi trạng thái / hạn). */
  canEdit: boolean;
}

export interface CustomerWorkProject {
  id: string;
  name: string;
  spaceId: string;
  spaceName: string;
  /** Dịch vụ = Sản phẩm của dự án. */
  service: string | null;
  owner: CustomerWorkPerson | null;
  status: ProjectStatus;
  /** Hạn sớm nhất trong các task chưa xong của dự án (qua Epic) — ISO. */
  nearestDue: string | null;
}

export interface CustomerWork {
  projects: CustomerWorkProject[];
  tasks: CustomerWorkTask[];
  /** Gắn / gỡ / tạo task gắn khách — người xem sửa được khách. */
  canLink: boolean;
}

export type LinkResult = { status: "linked" } | { status: "already"; message: string };

/** Số dòng tối đa mỗi bảng (đủ cho 1 khách; tránh payload khổng lồ). */
const LIST_MAX = 300;
const SEARCH_MAX = 20;
const QUERY_MAX = 200;

const PERSON = { select: { id: true, name: true, avatarUrl: true } } as const;

const TASK_SELECT = {
  id: true,
  title: true,
  taskNumber: true,
  status: true,
  deadline: true,
  deadlineAt: true,
  spaceId: true,
  space: { select: { key: true, name: true } },
  assigneeId: true,
  assignee: PERSON,
  reporterId: true,
  ownerId: true,
  parentId: true,
  parent: { select: { projectGroup: { select: { project: { select: { id: true, name: true } } } } } },
} satisfies Prisma.WorkItemSelect;
type TaskRow = Prisma.WorkItemGetPayload<{ select: typeof TASK_SELECT }>;

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

interface CustomerScope {
  session: AuthSession;
  customer: { id: string; spaceId: string; name: string };
  can: CustomerCan;
  has: HasSpacePermission;
}

/** Thành viên space CRM + khách thuộc space đó (như getCustomer360). */
async function loadCustomerScope(spaceId: unknown, customerId: unknown): Promise<CustomerScope> {
  const access = await requireSales(spaceId);
  const id = assertSalesId(customerId, "customerId");
  const customer = await db.crmCustomer.findFirst({ where: { id, spaceId: access.spaceId }, select: { id: true, spaceId: true, name: true, ownerId: true } });
  if (!customer) throw new ActionError("Khách hàng không thuộc space này");
  const session = await requireAuth();
  return {
    session,
    customer: { id: customer.id, spaceId: customer.spaceId, name: customer.name },
    can: customerCan(access.hasSpace, access.userId, customer.ownerId),
    has: access.hasSpace,
  };
}

function assertCanLink(scope: CustomerScope): void {
  if (!scope.can.edit) throw new ActionError(customerDeniedMessage(scope.has, "edit"));
}

const customerPath = (scope: CustomerScope) => `/spaces/${scope.customer.spaceId}/customers/${scope.customer.id}`;

/**
 * Id các task người gọi SỬA được ở space gốc — cùng luật workItemDeniedReason("edit") (quyền "của người khác", hoặc "của mình" khi là
 * người tạo / được giao / phụ trách, hoặc việc thuộc dự án mình tham gia) nhưng nạp vai trò 1 lần / space thay vì 1 lần / task.
 */
async function editableTaskIds(session: AuthSession, rows: readonly TaskRow[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (isSystemAdmin(session)) {
    for (const r of rows) if (r.spaceId) out.add(r.id);
    return out;
  }
  const me = session.user.id;
  const spaceIds = [...new Set(rows.map((r) => r.spaceId).filter((id): id is string => !!id))];
  const memberships = new Map<string, SpaceMembership | null>(
    await Promise.all(spaceIds.map(async (id) => [id, await getSpaceMembership(id, me)] as const)),
  );
  const viaProject: { id: string; parentId: string | null }[] = [];
  for (const r of rows) {
    if (!r.spaceId) continue;
    const actor = { userId: me, spaceId: r.spaceId, isAdmin: false, membership: memberships.get(r.spaceId) ?? null };
    const isOwn = isOwnedBy(me, r.reporterId, r.assigneeId, r.ownerId);
    if (decideOwnedAccess(actor, "edit", isOwn)) out.add(r.id);
    else if (!isOwn && decideOwnedAccess(actor, "edit", true)) viaProject.push({ id: r.id, parentId: r.parentId });
  }
  if (viaProject.length > 0) for (const id of await myProjectItemIds(me, viaProject)) out.add(id);
  return out;
}

function toTask(row: TaskRow, readableProjects: Set<string>, editable: Set<string>): CustomerWorkTask {
  const project = row.parent?.projectGroup?.project ?? null;
  return {
    id: row.id,
    code: taskCode(row.space?.key, row.taskNumber),
    title: row.title,
    spaceId: row.spaceId ?? "",
    spaceName: row.space?.name ?? "",
    status: row.status,
    assigneeId: row.assigneeId,
    assignee: row.assignee,
    deadline: iso(row.deadline),
    deadlineAt: iso(row.deadlineAt),
    due: iso(effectiveDeadline(row)),
    project: project && readableProjects.has(project.id) ? project : null,
    canEdit: editable.has(row.id),
  };
}

/** Dữ liệu tab: dự án + task đã gắn khách mà người xem xem được. */
export async function getCustomerWork(spaceId: string, customerId: string): Promise<CustomerWork> {
  const scope = await loadCustomerScope(spaceId, customerId);
  const { session } = scope;
  const readable = readableWorkItemWhere(session);
  const [taskLinks, projectLinks] = await Promise.all([
    db.crmCustomerWorkItem.findMany({
      where: { customerId: scope.customer.id, workItem: readable },
      orderBy: { createdAt: "desc" },
      take: LIST_MAX,
      select: { workItem: { select: TASK_SELECT } },
    }),
    db.crmCustomerProject.findMany({
      where: { customerId: scope.customer.id, project: await readableProjectWhere(session) },
      orderBy: { createdAt: "desc" },
      take: LIST_MAX,
      select: {
        project: {
          select: {
            id: true,
            name: true,
            spaceId: true,
            status: true,
            space: { select: { name: true } },
            product: { select: { name: true } },
            owner: PERSON,
          },
        },
      },
    }),
  ]);

  const taskRows = taskLinks.map((l) => l.workItem);
  const projectIds = projectLinks.map((l) => l.project.id);
  const [readableProjects, editable, openTasks] = await Promise.all([
    readableProjectIds(session, taskRows.map((t) => t.parent?.projectGroup?.project.id)),
    editableTaskIds(session, taskRows),
    projectIds.length === 0
      ? Promise.resolve([])
      : db.workItem.findMany({
          where: {
            AND: [
              readable,
              IN_DELIVERY,
              { status: { not: "DONE" } },
              { parent: { projectGroup: { projectId: { in: projectIds } } } },
              { OR: [{ deadline: { not: null } }, { deadlineAt: { not: null } }] },
            ],
          },
          select: { status: true, deadline: true, deadlineAt: true, assigneeId: true, parent: { select: { projectGroup: { select: { projectId: true } } } } },
        }),
  ]);

  const byProject = new Map<string, typeof openTasks>();
  for (const t of openTasks) {
    const pid = t.parent?.projectGroup?.projectId;
    if (!pid) continue;
    byProject.set(pid, [...(byProject.get(pid) ?? []), t]);
  }

  return {
    projects: projectLinks.map(({ project: p }) => ({
      id: p.id,
      name: p.name,
      spaceId: p.spaceId,
      spaceName: p.space.name,
      service: p.product?.name ?? null,
      owner: p.owner,
      status: toProjectStatus(p.status),
      nearestDue: iso(nearestOpenDeadline(byProject.get(p.id) ?? [])),
    })),
    tasks: taskRows.map((row) => toTask(row, readableProjects, editable)),
    canLink: scope.can.edit,
  };
}

// ---------- Gắn / gỡ task ----------

export interface LinkableTask {
  id: string;
  code: string;
  title: string;
  spaceName: string;
  status: CustomerWorkStatus;
  /** Đã gắn khách này. */
  linked: boolean;
}

const queryOf = (raw: unknown) => (typeof raw === "string" ? raw.trim().slice(0, QUERY_MAX) : "");

/**
 * Tìm task theo mã (vd "OGS-55" — cả task ở Backlog) hoặc tiêu đề, trong các space người dùng xem được. Kết quả đánh dấu task đã gắn.
 */
export async function searchCustomerLinkableTasks(spaceId: string, customerId: string, query: string): Promise<LinkableTask[]> {
  const scope = await loadCustomerScope(spaceId, customerId);
  const q = queryOf(query);
  if (!q) return [];
  const code = parseTaskCode(q);
  const match: Prisma.WorkItemWhereInput = code
    ? { OR: [{ space: { key: { equals: code.key, mode: "insensitive" } }, taskNumber: code.number }, { title: { contains: q, mode: "insensitive" } }] }
    : { title: { contains: q, mode: "insensitive" } };
  const rows = await db.workItem.findMany({
    where: { AND: [readableWorkItemWhere(scope.session), IN_DELIVERY, { spaceId: { not: null } }, match] },
    orderBy: { updatedAt: "desc" },
    take: SEARCH_MAX,
    select: {
      id: true,
      title: true,
      taskNumber: true,
      status: true,
      space: { select: { key: true, name: true } },
      crmCustomerLinks: { where: { customerId: scope.customer.id }, select: { customerId: true }, take: 1 },
    },
  });
  // Đúng mã đứng đầu.
  const exact = (r: (typeof rows)[number]) => (code && r.taskNumber === code.number && r.space?.key.toUpperCase() === code.key ? 0 : 1);
  return rows
    .sort((a, b) => exact(a) - exact(b))
    .map((r) => ({
      id: r.id,
      code: taskCode(r.space?.key, r.taskNumber),
      title: r.title,
      spaceName: r.space?.name ?? "",
      status: r.status,
      linked: r.crmCustomerLinks.length > 0,
    }));
}

/** Task người gọi xem được — không có / không xem được → "Không tìm thấy" (không lộ task có thật). */
async function visibleTaskId(session: AuthSession, workItemId: unknown): Promise<string> {
  if (!isId(workItemId)) throw new ActionError(LINK_NOT_FOUND);
  try {
    const item = await loadVisibleWorkItem(session, workItemId);
    if (!item.spaceId) throw new ActionError(LINK_NOT_FOUND);
    return item.id;
  } catch (err) {
    if (err instanceof ActionError) throw new ActionError(LINK_NOT_FOUND);
    throw err;
  }
}

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

/** Gắn task có sẵn vào khách. Đã gắn → { status: "already" } (không tạo dòng mới). */
export async function linkCustomerTask(spaceId: string, customerId: string, workItemId: string): Promise<LinkResult> {
  const scope = await loadCustomerScope(spaceId, customerId);
  assertCanLink(scope);
  const id = await visibleTaskId(scope.session, workItemId);
  const key = { customerId_workItemId: { customerId: scope.customer.id, workItemId: id } };
  if (await db.crmCustomerWorkItem.findUnique({ where: key, select: { customerId: true } })) return { status: "already", message: ALREADY_LINKED };
  try {
    await db.crmCustomerWorkItem.create({ data: { customerId: scope.customer.id, workItemId: id, createdById: scope.session.user.id } });
  } catch (err) {
    if (isUniqueViolation(err)) return { status: "already", message: ALREADY_LINKED };
    throw err;
  }
  revalidatePath(customerPath(scope));
  return { status: "linked" };
}

/** Gỡ liên kết khách ↔ task (task gốc giữ nguyên). */
export async function unlinkCustomerTask(spaceId: string, customerId: string, workItemId: string): Promise<void> {
  const scope = await loadCustomerScope(spaceId, customerId);
  assertCanLink(scope);
  const id = await visibleTaskId(scope.session, workItemId);
  await db.crmCustomerWorkItem.deleteMany({ where: { customerId: scope.customer.id, workItemId: id } });
  revalidatePath(customerPath(scope));
}

// ---------- Gắn / gỡ dự án ----------

export interface LinkableProject {
  id: string;
  name: string;
  spaceName: string;
  service: string | null;
  linked: boolean;
}

/** Tìm dự án theo tên trong các dự án người dùng xem được (mọi space). */
export async function searchCustomerLinkableProjects(spaceId: string, customerId: string, query: string): Promise<LinkableProject[]> {
  const scope = await loadCustomerScope(spaceId, customerId);
  const q = queryOf(query);
  const rows = await db.spaceProject.findMany({
    where: { AND: [await readableProjectWhere(scope.session), q ? { name: { contains: q, mode: "insensitive" } } : {}] },
    orderBy: { updatedAt: "desc" },
    take: SEARCH_MAX,
    select: {
      id: true,
      name: true,
      space: { select: { name: true } },
      product: { select: { name: true } },
      crmCustomerLinks: { where: { customerId: scope.customer.id }, select: { customerId: true }, take: 1 },
    },
  });
  return rows.map((r) => ({ id: r.id, name: r.name, spaceName: r.space.name, service: r.product?.name ?? null, linked: r.crmCustomerLinks.length > 0 }));
}

/** Dự án người gọi xem được — không có / không xem được → "Không tìm thấy". */
async function visibleProject(session: AuthSession, projectId: unknown) {
  if (!isId(projectId)) throw new ActionError(LINK_NOT_FOUND);
  try {
    return await loadProjectAccess(session, projectId);
  } catch (err) {
    if (err instanceof ActionError) throw new ActionError(LINK_NOT_FOUND);
    throw err;
  }
}

export async function linkCustomerProject(spaceId: string, customerId: string, projectId: string): Promise<LinkResult> {
  const scope = await loadCustomerScope(spaceId, customerId);
  assertCanLink(scope);
  const { project } = await visibleProject(scope.session, projectId);
  const key = { customerId_projectId: { customerId: scope.customer.id, projectId: project.id } };
  if (await db.crmCustomerProject.findUnique({ where: key, select: { customerId: true } })) return { status: "already", message: ALREADY_LINKED };
  try {
    await db.crmCustomerProject.create({ data: { customerId: scope.customer.id, projectId: project.id, createdById: scope.session.user.id } });
  } catch (err) {
    if (isUniqueViolation(err)) return { status: "already", message: ALREADY_LINKED };
    throw err;
  }
  revalidatePath(customerPath(scope));
  return { status: "linked" };
}

export async function unlinkCustomerProject(spaceId: string, customerId: string, projectId: string): Promise<void> {
  const scope = await loadCustomerScope(spaceId, customerId);
  assertCanLink(scope);
  const { project } = await visibleProject(scope.session, projectId);
  await db.crmCustomerProject.deleteMany({ where: { customerId: scope.customer.id, projectId: project.id } });
  revalidatePath(customerPath(scope));
}

// ---------- Đổi trạng thái / hạn ngay trong tab ----------

/** Task đã gắn khách này + người gọi xem được (không gắn → "Không tìm thấy"). */
async function linkedTaskId(scope: CustomerScope, workItemId: unknown): Promise<string> {
  const id = await visibleTaskId(scope.session, workItemId);
  const link = await db.crmCustomerWorkItem.findUnique({
    where: { customerId_workItemId: { customerId: scope.customer.id, workItemId: id } },
    select: { workItemId: true },
  });
  if (!link) throw new ActionError(LINK_NOT_FOUND);
  return id;
}

const statusSchema = z.enum(["TODO", "IN_PROGRESS", "DONE"]);

/** Đổi trạng thái task gốc — gọi updateWorkItem (kiểm quyền sửa ở space gốc, ghi lịch sử, Backlog thấy ngay). */
export async function setCustomerTaskStatus(spaceId: string, customerId: string, workItemId: string, status: string): Promise<CustomerWorkStatus> {
  const scope = await loadCustomerScope(spaceId, customerId);
  const id = await linkedTaskId(scope, workItemId);
  const next = parseInput(statusSchema, status);
  const item = await updateWorkItem(id, { status: next });
  revalidatePath(customerPath(scope));
  return item.status;
}

/** Đổi "Hạn (ngày giờ)" của task gốc (ISO hoặc null = xoá) — updateWorkItem ghi luôn ô ngày cũ theo GMT+7. */
export async function setCustomerTaskDeadline(
  spaceId: string,
  customerId: string,
  workItemId: string,
  deadlineAt: string | null,
): Promise<{ deadline: string | null; deadlineAt: string | null; due: string | null }> {
  const scope = await loadCustomerScope(spaceId, customerId);
  const id = await linkedTaskId(scope, workItemId);
  if (deadlineAt !== null && (typeof deadlineAt !== "string" || deadlineAt.length > 40)) throw new ActionError("Hạn không hợp lệ");
  const item = await updateWorkItem(id, { deadlineAt });
  revalidatePath(customerPath(scope));
  return { deadline: iso(item.deadline), deadlineAt: iso(item.deadlineAt), due: iso(effectiveDeadline(item)) };
}

// ---------- Tạo task từ khách ----------

export interface CustomerProjectEpic {
  id: string;
  code: string;
  title: string;
}

/** Nhóm việc (Epic) của 1 dự án đã gắn khách — để chọn khi "Tạo task" trong dự án. */
export async function listCustomerProjectEpics(spaceId: string, customerId: string, projectId: string): Promise<CustomerProjectEpic[]> {
  const scope = await loadCustomerScope(spaceId, customerId);
  const { project } = await visibleProject(scope.session, projectId);
  const rows = await db.spaceProjectEpic.findMany({
    where: { projectId: project.id, workItem: { AND: [readableWorkItemWhere(scope.session), IN_DELIVERY] } },
    orderBy: { sortOrder: "asc" },
    select: { workItem: { select: { id: true, title: true, taskNumber: true, space: { select: { key: true } } } } },
  });
  return rows.map(({ workItem: w }) => ({ id: w.id, code: taskCode(w.space?.key, w.taskNumber), title: w.title }));
}

const createSchema = z.strictObject({
  typeId: z.string().min(1).max(64),
  title: z.string().trim().min(1, "nhập tên task"),
  description: z.string().max(1_000_000).optional(),
  assigneeId: z.string().min(1).max(64).optional(),
  /** Có dự án → task vào space của dự án, dưới Epic `epicId` (bắt buộc). Không có → `targetSpaceId` (người chọn). */
  projectId: z.string().min(1).max(64).optional(),
  epicId: z.string().min(1).max(64).optional(),
  targetSpaceId: z.string().min(1).max(64).optional(),
  /** "Hạn (ngày giờ)" ISO. */
  deadlineAt: z.string().max(40).optional(),
});

const TYPE_DENIED = "Space này không có loại User Story / Task — chọn space khác";
const PROJECT_NOT_LINKED = "Dự án chưa gắn khách này — gắn dự án trước rồi tạo task";
const EPIC_REQUIRED = "Chọn nhóm việc (Epic) của dự án";
const EPIC_NOT_IN_PROJECT = "Nhóm việc (Epic) không thuộc dự án đã chọn";
const SPACE_REQUIRED = "Chọn space để lưu task";

/**
 * Tạo task (form chuẩn: loại User Story / Task, tên, mô tả, người làm, hạn ngày giờ) và gắn luôn khách. Không chọn dự án = task follow up
 * chỉ gắn khách (không sinh dự án). Kiểm quyền tạo ở space gốc qua createWorkItem.
 */
export async function createCustomerTask(spaceId: string, customerId: string, input: unknown): Promise<{ id: string; code: string; spaceId: string }> {
  const scope = await loadCustomerScope(spaceId, customerId);
  assertCanLink(scope);
  const data = parseInput(createSchema, input);

  let targetSpaceId: string;
  let parentId: string | undefined;
  if (data.projectId) {
    const { project } = await visibleProject(scope.session, data.projectId);
    const linked = await db.crmCustomerProject.findUnique({
      where: { customerId_projectId: { customerId: scope.customer.id, projectId: project.id } },
      select: { projectId: true },
    });
    if (!linked) throw new ActionError(PROJECT_NOT_LINKED);
    if (!data.epicId) throw new ActionError(EPIC_REQUIRED);
    const epic = await db.spaceProjectEpic.findFirst({ where: { workItemId: data.epicId, projectId: project.id }, select: { workItemId: true } });
    if (!epic) throw new ActionError(EPIC_NOT_IN_PROJECT);
    targetSpaceId = project.spaceId;
    parentId = epic.workItemId;
  } else {
    if (!data.targetSpaceId) throw new ActionError(SPACE_REQUIRED);
    targetSpaceId = data.targetSpaceId;
  }

  const type = await db.workItemType.findFirst({ where: { id: data.typeId, spaceId: targetSpaceId }, select: { name: true } });
  if (!type || quickCreateTypes([{ id: data.typeId, name: type.name }]).length === 0) throw new ActionError(TYPE_DENIED);

  let deadlineAt: Date | undefined;
  if (data.deadlineAt) {
    deadlineAt = new Date(data.deadlineAt);
    if (Number.isNaN(deadlineAt.getTime())) throw new ActionError("Hạn không hợp lệ");
  }

  // createWorkItem: kiểm quyền tạo ở space gốc, Epic cùng space + xem được, người làm là thành viên.
  const item = await createWorkItem({
    spaceId: targetSpaceId,
    typeId: data.typeId,
    title: data.title,
    description: quickCreateDescription(data.description),
    assigneeId: data.assigneeId,
    parentId,
    deadlineAt,
  });
  await db.crmCustomerWorkItem.create({ data: { customerId: scope.customer.id, workItemId: item.id, createdById: scope.session.user.id } });
  const space = await db.space.findUnique({ where: { id: targetSpaceId }, select: { key: true } });
  revalidatePath(customerPath(scope));
  return { id: item.id, code: taskCode(space?.key, item.taskNumber), spaceId: targetSpaceId };
}
