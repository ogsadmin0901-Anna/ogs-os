"use server";

// OGS-369 — form "Tạo việc" dùng chung (Create Studio V3 · US3). Dữ liệu mở form + lưu, MỌI lần tạo đi qua hàm tạo lõi
// (src/lib/tasks/create-task-core.ts): quyền Không gian theo vai trò (areasForActor), chuỗi Khách → Nhãn, bỏ Dự án / Dịch vụ khi Không
// gian khác Khách hàng (v3: khách + nhãn giữ, kiểm khách xem được), Riêng tư, khoá chống trùng (Idempotency-Key 24 giờ), Nguồn tạo (staff). Luật thuần của form: lib/tasks/task-studio-model.ts.
// Người / khách / nhãn / dự án / dịch vụ của nơi lưu dùng lại action của hộp Tạo việc cũ (actions/quick-create.ts).

import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { parseInput } from "@/lib/validations/goal";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { createTaskCore } from "@/lib/tasks/create-task-core";
import { WORK_AREAS, isAreaHomeSpace } from "@/lib/tasks/task-area-model";
import { REMIND_BEFORE, recurrenceInputSchema } from "@/lib/recurrence/recurrence-model";
import { hasWaiting, waitingInputSchema } from "@/lib/work-waiting-model";
import { resolveWaitingUser, writeWorkItemWaiting } from "@/lib/work-waiting-server";
import { GROWTH_SOURCE_LABEL } from "@/lib/crm/growth-source-model";
import { WORK_ITEM_TITLE_MAX } from "@/lib/work-item-title";
import { isCreateStudioOn, isTaskOthersOn } from "@/lib/create-studio/create-studio-flag";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import { STUDIO_STATUSES, TASK_STUDIO_MSG, type TaskStudioContext } from "@/lib/tasks/task-studio-model";
import { getTaskCreateSetup, type TaskCreateArea } from "@/actions/quick-create";

export interface TaskStudioSetup {
  /** Cờ createStudio.task (CREATE_STUDIO_TASK, mặc định bật). Tắt → nơi mở dùng form cũ. */
  on: boolean;
  /** Cờ chip Others (CREATE_STUDIO_TASK_OTHERS, mặc định tắt — OGS-355). */
  othersOn: boolean;
  viewer: { id: string; name: string };
  /** Không gian người gọi tạo được việc (theo vai trò, có nơi lưu) + nơi lưu (formAreaSpaces). */
  areas: TaskCreateArea[];
  /** Mở từ trang Project: Không gian / khách / nhãn / dự án / dịch vụ của dự án (null = không có / không xem được). */
  projectHint: Partial<TaskStudioContext> | null;
}

/**
 * Dữ liệu mở form. `projectId` (trang Project) → điền sẵn theo dự án. `spaceId` (Bảng / Danh sách / Lộ trình / HR & FIN của 1 space) →
 * space đó thành nơi lưu của Không gian chứa nó (thay space mặc định CRM / FIN / PEP / OGS) nếu người gọi tạo được việc ở đó — việc tạo
 * từ Bảng của space dự án nằm đúng space dự án như form cũ. Dự án ở space khác space mặc định cũng vậy.
 */
export async function getTaskStudioSetup(input?: { projectId?: string | null; spaceId?: string | null }): Promise<TaskStudioSetup> {
  const session = await requireAuth();
  const viewer = { id: session.user.id, name: session.user.name ?? "" };
  const on = isCreateStudioOn("task", process.env);
  if (!on) return { on, othersOn: false, viewer, areas: [], projectHint: null };
  const projectId = input?.projectId && isId(input.projectId) ? input.projectId : null;
  const projectHint = projectId ? await projectContext(session, projectId) : null;
  const pageSpaceId = input?.spaceId && isId(input.spaceId) ? input.spaceId : (projectHint?.spaceId ?? null);
  const { areas } = await getTaskCreateSetup({ pageSpaceId });
  return { on, othersOn: isTaskOthersOn(process.env), viewer, areas, projectHint };
}

/**
 * Dự án → phần tự điền (spec mục 5.4): dự án của khách (space Clients hoặc đã gắn khách) → Khách hàng + khách + Nhãn + PRJ (Epic chung) +
 * Dịch vụ của dự án; dự án khác → OS + PRJ. Chỉ dự án người gọi xem được. Máy chủ kiểm lại khi lưu.
 */
async function projectContext(session: AuthSession, projectId: string): Promise<Partial<TaskStudioContext> | null> {
  const row = await db.spaceProject.findFirst({
    where: { AND: [await readableProjectWhere(session), { id: projectId }] },
    select: {
      id: true,
      spaceId: true,
      brandId: true,
      serviceCategoryId: true,
      space: { select: { key: true } },
      crmCustomerLinks: { select: { customer: { select: { id: true, spaceId: true } } }, take: 1 },
    },
  });
  if (!row) return null;
  const customer = row.crmCustomerLinks[0]?.customer ?? null;
  if (customer || isAreaHomeSpace("CLIENTS", row.space.key)) {
    return {
      area: "CLIENTS",
      spaceId: customer?.spaceId ?? row.spaceId,
      customerId: customer?.id ?? null,
      brandId: row.brandId,
      projectId: row.id,
      serviceId: row.serviceCategoryId,
    };
  }
  return { area: "INTERNAL", spaceId: row.spaceId, projectId: row.id };
}

export interface StudioCustomerLink {
  customer: { id: string; name: string; code: string | null };
  /** Nhãn chưa ẩn của khách. */
  brands: { id: string; name: string }[];
}

/** Số nhãn tối đa nạp cho ô Brand (như hộp Tạo việc cũ). */
const LINK_BRAND_LIMIT = 200;

/**
 * OGS-369 v3: ô Client / Brand tuỳ chọn khi Không gian khác Khách hàng và form mở từ ngữ cảnh 1 khách. Chỉ cần XEM được khách
 * (customerViewWhere — không cần quyền tạo việc ở space Clients của khách). Không xem được / không có → null. Máy chủ kiểm lại khi lưu.
 */
export async function getStudioCustomerLink(customerId: string): Promise<StudioCustomerLink | null> {
  const session = await requireAuth();
  if (!isId(customerId)) return null;
  const customer = await db.crmCustomer.findFirst({
    where: { AND: [{ id: customerId }, customerViewWhere(session.user.workScope)] },
    select: { id: true, name: true, code: true },
  });
  if (!customer) return null;
  const brands = await db.customerBrand.findMany({
    where: { customerId: customer.id, archivedAt: null },
    select: { id: true, name: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: LINK_BRAND_LIMIT,
  });
  return { customer, brands };
}

const id = z.string().min(1).max(64);

const studioSchema = z.strictObject({
  area: z.enum(WORK_AREAS),
  spaceId: id.optional(),
  title: z.string().trim().min(1, "nhập tên việc").max(WORK_ITEM_TITLE_MAX),
  description: z.string().max(1_000_000).optional(),
  customerId: id.optional(),
  brandId: id.optional(),
  projectId: id.optional(),
  serviceId: id.optional(),
  /** PIC chính (bắt buộc ở form). */
  assigneeId: id,
  /** Người nhận còn lại + Người phối hợp. */
  collaboratorIds: z.array(id).max(60).optional(),
  reviewerId: id.optional(),
  priority: z.enum(["HIGH", "MEDIUM", "LOW"]),
  status: z.enum(STUDIO_STATUSES),
  startDate: z.string().max(10).optional(),
  deadline: z.string().max(10).optional(),
  deadlineAt: z.string().max(40).optional(),
  inputLinks: z.array(z.string().max(2000)).max(10).optional(),
  resultLinks: z.array(z.string().max(2000)).max(10).optional(),
  isPrivate: z.boolean().optional(),
  recurrence: recurrenceInputSchema.optional(),
  remindBefore: z.enum(REMIND_BEFORE).optional(),
  remindUserIds: z.array(id).max(10).optional(),
  remindAt: z.string().max(40).optional(),
  waiting: waitingInputSchema.optional(),
  /** Mở từ tab nguồn của Vận hành thương mại (OGS-247): gắn ngầm Nguồn tăng trưởng của tab. */
  sourceOfGrowth: z.enum(Object.values(GROWTH_SOURCE_LABEL) as [string, ...string[]]).optional(),
  /** Nơi mở: sprint (Danh sách), Epic cha (Lộ trình), nhóm việc của dự án (Kế hoạch dự án). Máy chủ kiểm cùng space / thuộc dự án. */
  sprintId: id.optional(),
  parentId: id.optional(),
  epicId: id.optional(),
  idempotencyKey: z.string().min(1).max(100),
});

export interface TaskStudioCreated {
  id: string;
  spaceId: string;
  code: string;
  /** true = bấm lại / gửi lại cùng khoá → trả đúng việc đã tạo, không tạo mới (AC8). */
  reused: boolean;
}

/**
 * Lưu form Tạo việc chung. Việc chung = 1 việc (PIC = assigneeId, người nhận còn lại → collaboratorIds). Không gian Khách hàng bắt Khách +
 * Nhãn (mapping 6.3; Project / Dịch vụ tuỳ chọn); Không gian khác → Khách / Nhãn tuỳ chọn (v3, hàm lõi kiểm khách xem được + nhãn thuộc
 * khách), hàm lõi bỏ Dự án / Dịch vụ. Riêng tư → chỉ người tạo, không người phối
 * hợp. Luồng duyệt Manager → CEO = có Người duyệt → duyệt 2 cấp OGS-172 khi Trình. Đang chờ ghi sau khi tạo (người được chờ kiểm trước).
 */
export async function createTaskFromStudio(input: unknown): Promise<TaskStudioCreated> {
  const session = await requireAuth();
  const { idempotencyKey, waiting, ...data } = parseInput(studioSchema, input);
  if (data.isPrivate && (data.assigneeId !== session.user.id || (data.collaboratorIds?.length ?? 0) > 0)) {
    throw new ActionError(TASK_STUDIO_MSG.privateOnlyMe);
  }
  // Riêng tư: không người duyệt, chỉ nhắc chính người tạo (người khác không nhận duyệt / nhắc của việc họ không thấy).
  if (data.isPrivate && (data.reviewerId || (data.remindUserIds ?? []).some((u) => u !== session.user.id))) {
    throw new ActionError(TASK_STUDIO_MSG.privateNoReviewer);
  }
  const waitingValue = waiting && hasWaiting(waiting) ? waiting : null;
  const waitingUser = waitingValue ? await resolveWaitingUser(waitingValue.userId) : null;
  const created = await createTaskCore(session, data, { idempotencyKey, requireBrand: data.area === "CLIENTS" });
  if (waitingValue && !created.reused) await writeWorkItemWaiting(session.user.id, created.id, waitingValue, waitingUser);
  return { id: created.id, spaceId: created.spaceId, code: created.code, reused: created.reused };
}
