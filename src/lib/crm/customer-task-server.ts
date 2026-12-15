import "server-only";
import type { Prisma, WorkItem } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { canAccessSpace, isId, loadVisibleWorkItem } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { parseInput } from "@/lib/validations/goal";
import { loadProjectAccess } from "@/lib/projects/project-access";
import { quickCreateDescription } from "@/lib/quick-create/quick-create-model";
import { LINK_NOT_FOUND, taskCode } from "@/lib/crm/customer-work-model";
import { CLIENTS_NOT_FOUND, clientsTargetProblem, clientsTaskTypeId, customerTaskPlacementProblem } from "@/lib/crm/customer-task-target-model";
import { finishWorkItemCreate, planWorkItemCreate, writeWorkItem, type WorkItemCreatePlan } from "@/lib/work-item-create";
import {
  finishProjectDefaultEpic,
  planProjectDefaultEpic,
  withProjectEpic,
  writeProjectDefaultEpic,
  type ProjectEpicPlan,
} from "@/lib/projects/project-default-epic";

// Tạo / gắn task chuẩn cho 1 khách CRM (OGS-61, OGS-65) — dùng chung cho tab "Dự án & Việc" (createCustomerTask) và follow up của
// tương tác (createCustomerActivity). Tách 3 bước như src/lib/work-item-create.ts để tạo task + dòng nối khách ↔ task (+ tương tác)
// nằm CÙNG MỘT GIAO DỊCH: kiểm quyền (space gốc, loại việc, Epic thuộc dự án đã gắn khách, người làm là thành viên) xong mới ghi.
// OGS-150: nơi lưu LUÔN là space CRM của khách ("Clients"), loại Task — space / dự án / loại khác gửi lên đều bị chặn (luật thuần:
// customer-task-target-model.ts).
// OGS-163: không bắt chọn nhóm việc — có dự án thì task vào Epic chung của dự án (tên = tên dự án, chưa có thì tạo cùng giao dịch).
// Server-only, KHÔNG "use server".

type Tx = Prisma.TransactionClient;

/** Task người gọi xem được — không có / không xem được → "Không tìm thấy" (không lộ task có thật). */
export async function visibleTaskId(session: AuthSession, workItemId: unknown): Promise<string> {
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

/** Dự án người gọi xem được — không có / không xem được → "Không tìm thấy". */
export async function visibleProject(session: AuthSession, projectId: unknown) {
  if (!isId(projectId)) throw new ActionError(LINK_NOT_FOUND);
  try {
    return await loadProjectAccess(session, projectId);
  } catch (err) {
    if (err instanceof ActionError) throw new ActionError(LINK_NOT_FOUND);
    throw err;
  }
}

export const customerTaskSchema = z.strictObject({
  /** Bỏ trống = loại Task của Clients; gửi kèm thì phải đúng loại đó (OGS-150). */
  typeId: z.string().min(1).max(64).optional(),
  title: z.string().trim().min(1, "nhập tên task"),
  description: z.string().max(1_000_000).optional(),
  assigneeId: z.string().min(1).max(64).optional(),
  /**
   * Có dự án (của khách, trong Clients) → task dưới Epic chung của dự án (OGS-163; `epicId` chỉ còn cho API cũ — phải là nhóm của dự án).
   * Không có → lưu thẳng vào Clients.
   */
  projectId: z.string().min(1).max(64).optional(),
  epicId: z.string().min(1).max(64).optional(),
  /** Giữ để tương thích API cũ: chỉ nhận space Clients của khách (OGS-150). */
  targetSpaceId: z.string().min(1).max(64).optional(),
  /** "Hạn (ngày giờ)" ISO. */
  deadlineAt: z.string().max(40).optional(),
  // OGS-35 — mục "Thêm thông tin" (như hộp Tạo nhanh): planWorkItemCreate kiểm giá trị (trạng thái + PIC / lý do, link http(s), thành viên).
  status: z.string().max(20).optional(),
  priority: z.string().max(20).optional(),
  estimate: z.number().optional(),
  collaboratorIds: z.array(z.string().max(64)).max(60).optional(),
  /** Freelancer làm Người phối hợp (OGS-145) — kiểm danh bạ ở planWorkItemCreate. */
  freelancerIds: z.array(z.string().max(64)).max(60).optional(),
  reviewerId: z.string().min(1).max(64).optional(),
  inputLinks: z.array(z.string().max(2000)).max(40).optional(),
  resultLinks: z.array(z.string().max(2000)).max(40).optional(),
  blockedReason: z.string().max(2000).optional(),
  remindUserIds: z.array(z.string().max(64)).max(60).optional(),
  remindAt: z.string().max(40).optional(),
});

export const PROJECT_NOT_LINKED = "Dự án chưa gắn khách này — gắn dự án trước rồi tạo task";
export const FOLLOW_UP_ASSIGNEE_REQUIRED = "Chọn PIC (người làm) cho task follow up";
export const FOLLOW_UP_DEADLINE_REQUIRED = "Chọn hạn cho task follow up";

export interface CustomerTaskPlan {
  readonly work: WorkItemCreatePlan;
  /** Nhóm nhận task khi có dự án (Epic chung — OGS-163); null = không gắn dự án. */
  readonly group: ProjectEpicPlan | null;
  readonly customerId: string;
  readonly userId: string;
}

/** Khách cần cho việc tạo task: id + space CRM của khách ("Clients"). */
export interface CustomerTaskOwner {
  id: string;
  spaceId: string;
}

export interface ClientsTaskTarget {
  spaceId: string;
  spaceType: string;
  /** Loại Task của Clients. */
  typeId: string;
}

/**
 * Nơi lưu task của khách (OGS-150): space Clients của khách phải còn, là space CRM, có loại Task và người gọi có quyền tạo việc ở đó.
 * Không đạt → ActionError nói rõ nguyên nhân (không lưu sang space nào khác).
 */
export async function resolveClientsTaskTarget(session: AuthSession, customer: CustomerTaskOwner): Promise<ClientsTaskTarget> {
  const space = await db.space.findUnique({
    where: { id: customer.spaceId },
    select: { id: true, type: true, workItemTypes: { select: { id: true, name: true }, orderBy: { sortOrder: "asc" } } },
  });
  const typeId = space ? clientsTaskTypeId(space.workItemTypes) : null;
  const canCreate = space ? await canAccessSpace(session, space.id, "create") : false;
  const problem = clientsTargetProblem({ exists: !!space, isCrm: space?.type === "CRM", taskTypeId: typeId, canCreate });
  if (problem || !space || !typeId) throw new ActionError(problem ?? CLIENTS_NOT_FOUND);
  return { spaceId: space.id, spaceType: space.type, typeId };
}

/**
 * Bước kiểm (chỉ đọc DB): nơi lưu = space Clients của khách (resolveClientsTaskTarget), dự án phải đã gắn khách và nằm trong Clients,
 * Epic thuộc dự án, quyền tạo + người làm là thành viên (planWorkItemCreate). `followUp` = task follow up của tương tác: bắt buộc PIC và Hạn.
 */
export async function planCustomerTask(
  session: AuthSession,
  customer: CustomerTaskOwner,
  input: unknown,
  opts: { followUp?: boolean } = {},
): Promise<CustomerTaskPlan> {
  const data = parseInput(customerTaskSchema, input);
  if (opts.followUp && !data.assigneeId) throw new ActionError(FOLLOW_UP_ASSIGNEE_REQUIRED);
  if (opts.followUp && !data.deadlineAt) throw new ActionError(FOLLOW_UP_DEADLINE_REQUIRED);

  const target = await resolveClientsTaskTarget(session, customer);
  const early = customerTaskPlacementProblem({ clientsSpaceId: target.spaceId, taskTypeId: target.typeId, targetSpaceId: data.targetSpaceId, typeId: data.typeId });
  if (early) throw new ActionError(early);

  let group: ProjectEpicPlan | null = null;
  if (data.projectId) {
    const { project } = await visibleProject(session, data.projectId);
    const linked = await db.crmCustomerProject.findUnique({
      where: { customerId_projectId: { customerId: customer.id, projectId: project.id } },
      select: { projectId: true },
    });
    if (!linked) throw new ActionError(PROJECT_NOT_LINKED);
    const outside = customerTaskPlacementProblem({ clientsSpaceId: target.spaceId, taskTypeId: target.typeId, projectSpaceId: project.spaceId });
    if (outside) throw new ActionError(outside);
    const info = await db.spaceProject.findUnique({ where: { id: project.id }, select: { name: true, productId: true } });
    if (!info) throw new ActionError(LINK_NOT_FOUND);
    group = await planProjectDefaultEpic(session, { id: project.id, spaceId: project.spaceId, ...info }, data.epicId);
  }
  const targetSpaceId = target.spaceId;
  const typeId = target.typeId;

  let deadlineAt: Date | undefined;
  if (data.deadlineAt) {
    deadlineAt = new Date(data.deadlineAt);
    if (Number.isNaN(deadlineAt.getTime())) throw new ActionError("Hạn không hợp lệ");
  }

  // planWorkItemCreate: kiểm quyền tạo ở space gốc, Epic cùng space + xem được, người làm là thành viên.
  const work = await planWorkItemCreate(session, {
    spaceId: targetSpaceId,
    typeId,
    title: data.title,
    description: quickCreateDescription(data.description),
    assigneeId: data.assigneeId,
    parentId: group?.epicId ?? undefined,
    deadlineAt,
    status: data.status,
    priority: data.priority,
    estimate: data.estimate,
    collaboratorIds: data.collaboratorIds,
    freelancerIds: data.freelancerIds,
    reviewerId: data.reviewerId,
    inputLinks: data.inputLinks,
    resultLinks: data.resultLinks,
    blockedReason: data.blockedReason,
    remindUserIds: data.remindUserIds,
    remindAt: data.remindAt || undefined,
  });
  return { work, group, customerId: customer.id, userId: session.user.id };
}

/** Task vừa ghi + Epic chung vừa tạo cho dự án (null = dùng nhóm có sẵn / không gắn dự án). */
export type CustomerTaskWritten = WorkItem & { readonly newProjectEpic?: WorkItem | null };

/** Bước ghi (trong transaction của nơi gọi): Epic chung của dự án (nếu cần tạo) + task + dòng nối khách ↔ task. */
export async function writeCustomerTask(tx: Tx, plan: CustomerTaskPlan): Promise<CustomerTaskWritten> {
  const epic = plan.group ? await writeProjectDefaultEpic(tx, plan.group) : null;
  const work = epic && !plan.group?.epicId ? withProjectEpic(plan.work, epic.epicId) : plan.work;
  const item = await writeWorkItem(tx, work);
  await tx.crmCustomerWorkItem.create({ data: { customerId: plan.customerId, workItemId: item.id, createdById: plan.userId } });
  return Object.assign(item, { newProjectEpic: epic?.created ?? null });
}

/** Sau khi giao dịch xong: automation / thông báo trong OS của Epic chung vừa tạo (nếu có) và của task, trả mã task. */
export async function finishCustomerTask(plan: CustomerTaskPlan, item: CustomerTaskWritten): Promise<{ id: string; code: string; spaceId: string }> {
  if (plan.group) await finishProjectDefaultEpic(plan.group, item.newProjectEpic ?? null);
  await finishWorkItemCreate(plan.work, item);
  const space = await db.space.findUnique({ where: { id: plan.work.spaceId }, select: { key: true } });
  // Mã chính TASK-#### (OGS-35); DB chưa đánh số → mã cũ KEY-n.
  return { id: item.id, code: item.taskCode ?? taskCode(space?.key, item.taskNumber), spaceId: plan.work.spaceId };
}

/** Gắn task có sẵn vào khách trong transaction — đã gắn thì giữ nguyên (không lỗi). */
export async function linkCustomerTaskTx(tx: Tx, customerId: string, workItemId: string, userId: string): Promise<void> {
  await tx.crmCustomerWorkItem.createMany({ data: [{ customerId, workItemId, createdById: userId }], skipDuplicates: true });
}
