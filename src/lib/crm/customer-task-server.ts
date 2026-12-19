import "server-only";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { ActionError } from "@/lib/action-error";
import { isId, loadVisibleWorkItem } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { parseInput } from "@/lib/validations/goal";
import { loadProjectAccess } from "@/lib/projects/project-access";
import { LINK_NOT_FOUND } from "@/lib/crm/customer-work-model";
import { customerTaskPlacementProblem } from "@/lib/crm/customer-task-target-model";
import { resolveClientsTaskTarget, type CustomerTaskOwner } from "@/lib/crm/clients-task-target-server";
import {
  PROJECT_NOT_LINKED,
  finishTaskCore,
  planTaskCore,
  writeTaskCore,
  type TaskCorePlan,
  type TaskCoreWritten,
} from "@/lib/tasks/create-task-core";

export { resolveClientsTaskTarget };
export type { ClientsTaskTarget, CustomerTaskOwner } from "@/lib/crm/clients-task-target-server";

// Tạo / gắn task chuẩn cho 1 khách CRM (OGS-61, OGS-65) — dùng chung cho tab "Dự án & Việc" (createCustomerTask) và follow up của
// tương tác (createCustomerActivity). Tách 3 bước như src/lib/work-item-create.ts để tạo task + dòng nối khách ↔ task (+ tương tác)
// nằm CÙNG MỘT GIAO DỊCH: kiểm quyền (space gốc, loại việc, Epic thuộc dự án đã gắn khách, người làm là thành viên) xong mới ghi.
// OGS-150: nơi lưu LUÔN là space CRM của khách ("Clients"), loại Task — space / dự án / loại khác gửi lên đều bị chặn (luật thuần:
// customer-task-target-model.ts).
// OGS-163: không bắt chọn nhóm việc — có dự án thì task vào Epic chung của dự án (tên = tên dự án, chưa có thì tạo cùng giao dịch).
// OGS-171: 3 bước giờ gọi hàm tạo lõi (src/lib/tasks/create-task-core.ts) với Không gian Clients — bắt Nhãn của khách.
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
  /** OGS-171: Nhãn của khách — bắt buộc (chuỗi Khách → Nhãn của Không gian Clients). */
  brandId: z.string().min(1).max(64).optional(),
  /** OGS-171: Dịch vụ (Service Category của Clients) — tuỳ chọn. */
  serviceId: z.string().min(1).max(64).optional(),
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

export { PROJECT_NOT_LINKED };
export const FOLLOW_UP_ASSIGNEE_REQUIRED = "Chọn PIC (người làm) cho task follow up";
export const FOLLOW_UP_DEADLINE_REQUIRED = "Chọn hạn cho task follow up";

/** Kế hoạch tạo task của khách = kế hoạch của hàm tạo lõi (OGS-171). */
export type CustomerTaskPlan = TaskCorePlan;

/**
 * Bước kiểm (chỉ đọc DB) — OGS-171: đi qua hàm tạo lõi với Không gian Clients (quyền Không gian theo vai trò, Khách → Nhãn, nơi lưu =
 * space Clients của khách, dự án đã gắn khách, Epic chung, người làm là thành viên). `followUp` = task follow up của tương tác: bắt
 * buộc PIC và Hạn.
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
  const { targetSpaceId, ...rest } = data;
  void targetSpaceId;
  return planTaskCore(session, { ...rest, area: "CLIENTS", customerId: customer.id, typeId: target.typeId }, { customer });
}

/** Task vừa ghi + Epic chung vừa tạo cho dự án (null = dùng nhóm có sẵn / không gắn dự án). */
export type CustomerTaskWritten = TaskCoreWritten;

/** Bước ghi (trong transaction của nơi gọi): Epic chung của dự án (nếu cần tạo) + task + dòng nối khách ↔ task. */
export async function writeCustomerTask(tx: Tx, plan: CustomerTaskPlan): Promise<CustomerTaskWritten> {
  return writeTaskCore(tx, plan);
}

/** Sau khi giao dịch xong: automation / thông báo trong OS của Epic chung vừa tạo (nếu có) và của task, trả mã task. */
export async function finishCustomerTask(plan: CustomerTaskPlan, item: CustomerTaskWritten): Promise<{ id: string; code: string; spaceId: string }> {
  const created = await finishTaskCore(plan, item);
  return { id: created.id, code: created.code, spaceId: created.spaceId };
}

/** Gắn task có sẵn vào khách trong transaction — đã gắn thì giữ nguyên (không lỗi). */
export async function linkCustomerTaskTx(tx: Tx, customerId: string, workItemId: string, userId: string): Promise<void> {
  await tx.crmCustomerWorkItem.createMany({ data: [{ customerId, workItemId, createdById: userId }], skipDuplicates: true });
}
