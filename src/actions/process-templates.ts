"use server";

// Áp mẫu quy trình vào dự án (OGS-67): hộp thoại 3 bước ở trang danh sách Dự án — chọn mẫu (lọc Service Category) → chọn khách / dự án
// → xem trước (Epic, Ngày bắt đầu, bỏ tích việc) → tạo. Việc thuộc dự án qua Epic (SpaceProjectEpic) như Tạo nhanh (resolveProjectGroup).
// Quyền (spec mục 8): xem mẫu = mọi người đăng nhập; dự án = readableProjectWhere; tạo = "create" ở space của dự án (planWorkItemCreate).
// Tạo việc dùng lõi chung (src/lib/work-item-create.ts): kiểm hết → 1 giao dịch ghi việc + dòng ghi đã áp + dòng khách ↔ task.
// unique (dự án, bước) chống tạo trùng: bấm 2 lần / 2 người cùng bấm → cả giao dịch hoàn lại. Luật thuần: src/lib/process-templates/apply-model.ts.

import { revalidatePath } from "next/cache";
import { Prisma, type WorkItem } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { canAccessSpace, isId, listReadableSpaceIds, readableWorkItemWhere } from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";
import { IN_DELIVERY } from "@/lib/intake";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { serviceCategoryOptions } from "@/lib/projects/project-business";
import { assertCustomerCan, loadCustomerAccess, loadCustomerPolicy } from "@/lib/crm/customer-access";
import { taskCode } from "@/lib/crm/customer-work-model";
import { displayCode, legacyCode } from "@/lib/work-item-task-code";
import { quickCreateTypes } from "@/lib/quick-create/quick-create-model";
import { finishWorkItemCreate, planWorkItemCreate, writeWorkItem, type WorkItemCreatePlan } from "@/lib/work-item-create";
import { ensureProcessTemplatesSeeded } from "@/lib/process-templates/apply-server";
import { requireCommerceView } from "@/lib/commerce/commerce-access";
import { isYmd } from "@/lib/calendar-time";
import {
  MSG,
  isTemplateApplyConflict,
  selectStepsToCreate,
  stepAssigneeId,
  stepDescriptionHtml,
  stepDueDate,
} from "@/lib/process-templates/apply-model";
import type {
  ApplyTemplateResult,
  TemplateCatalog,
  TemplateCustomerOption,
  TemplatePreview,
  TemplateProjectOption,
} from "@/lib/process-templates/types";

/** Đủ cho chọn khách / dự án (ô chọn có tìm kiếm). */
const PICK_LIMIT = 500;
/** Giao dịch tạo tối đa vài chục việc — nới thời gian chờ mặc định 5 giây. */
const TX_TIMEOUT_MS = 30_000;

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

/** Bước 1: mẫu đang bật (phiên bản mới nhất) + giá trị lọc Service Category. */
export async function listProcessTemplates(): Promise<TemplateCatalog> {
  const session = await requireAuth();
  await ensureProcessTemplatesSeeded();
  const [rows, readableCategories] = await Promise.all([
    db.processTemplate.findMany({
      where: { isActive: true, versions: { some: {} } },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        description: true,
        serviceCategory: { select: { id: true, name: true } },
        versions: { orderBy: { version: "desc" }, take: 1, select: { id: true, version: true, _count: { select: { steps: true } } } },
      },
    }),
    serviceCategoryOptions(session),
  ]);
  const templates = rows.flatMap((t) => {
    const v = t.versions[0];
    if (!v) return [];
    return [{
      templateId: t.id,
      versionId: v.id,
      version: v.version,
      name: t.name,
      description: t.description,
      serviceCategoryId: t.serviceCategory?.id ?? null,
      serviceCategoryName: t.serviceCategory?.name ?? null,
      stepCount: v._count.steps,
    }];
  });
  // Giá trị của danh mục người xem đọc được + giá trị đang gắn mẫu (để lọc ra mẫu đó).
  const categories = new Map(readableCategories.map((c) => [c.id, c.name]));
  for (const t of templates) if (t.serviceCategoryId && t.serviceCategoryName) categories.set(t.serviceCategoryId, t.serviceCategoryName);
  return { templates, serviceCategories: [...categories].map(([id, name]) => ({ id, name })) };
}

/**
 * Bước 2: mọi khách trong các space CRM người xem đọc được — kể cả khách chưa gắn dự án (OGS-114: trước đây chỉ khách đã có dự án
 * nên khách mới bị ẩn). Chọn khách chưa có dự án → hộp gợi ý mở hồ sơ khách; áp mẫu vẫn bị chặn ở applyTemplate (customerNotLinked).
 */
export async function listTemplateCustomers(): Promise<TemplateCustomerOption[]> {
  const session = await requireAuth();
  const readable = await listReadableSpaceIds(session);
  return db.crmCustomer.findMany({
    where: { space: { type: "CRM", ...(readable === "ALL" ? {} : { id: { in: readable } }) } },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: PICK_LIMIT,
    select: { id: true, name: true, code: true, spaceId: true },
  });
}

/** Khách người gọi xem được (thành viên space CRM của khách / ADMIN) — không thì "không tìm thấy". */
async function visibleCustomerId(session: AuthSession, customerId: unknown): Promise<string> {
  if (!isId(customerId)) throw new ActionError(MSG.customerNotFound);
  const customer = await db.crmCustomer.findUnique({ where: { id: customerId }, select: { id: true, spaceId: true } });
  if (!customer || !(await loadCustomerPolicy(session, customer.spaceId))) throw new ActionError(MSG.customerNotFound);
  return customer.id;
}

/** Bước 2: dự án người gọi xem được; có khách → chỉ dự án đã gắn khách đó (CrmCustomerProject). */
export async function listTemplateProjects(customerId: string | null): Promise<TemplateProjectOption[]> {
  const session = await requireAuth();
  const customer = customerId ? await visibleCustomerId(session, customerId) : null;
  const rows = await db.spaceProject.findMany({
    where: { AND: [await readableProjectWhere(session), customer ? { crmCustomerLinks: { some: { customerId: customer } } } : {}] },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: PICK_LIMIT,
    select: { id: true, name: true, projectCode: true, spaceId: true, space: { select: { name: true } } },
  });
  return rows.map((r) => ({ id: r.id, name: r.name, code: r.projectCode, spaceId: r.spaceId, spaceName: r.space.name }));
}

const VERSION_SELECT = {
  id: true,
  version: true,
  template: { select: { id: true, name: true, isActive: true } },
  steps: {
    orderBy: { order: "asc" },
    select: { id: true, stepKey: true, title: true, groupName: true, order: true, offsetDays: true, picRole: true, description: true },
  },
} satisfies Prisma.ProcessTemplateVersionSelect;

async function loadVersion(versionId: unknown) {
  if (!isId(versionId)) throw new ActionError(MSG.templateNotFound);
  const version = await db.processTemplateVersion.findUnique({ where: { id: versionId }, select: VERSION_SELECT });
  if (!version || !version.template.isActive) throw new ActionError(MSG.templateNotFound);
  return version;
}

async function loadProject(session: AuthSession, projectId: unknown) {
  if (!isId(projectId)) throw new ActionError(MSG.projectNotFound);
  const project = await db.spaceProject.findFirst({
    where: { AND: [await readableProjectWhere(session), { id: projectId }] },
    select: {
      id: true,
      name: true,
      projectCode: true,
      spaceId: true,
      productId: true,
      ownerId: true,
      space: { select: { name: true } },
      owner: { select: { id: true, name: true, role: true } },
    },
  });
  if (!project) throw new ActionError(MSG.projectNotFound);
  return project;
}

type LoadedProject = Awaited<ReturnType<typeof loadProject>>;

/** Người phụ trách dự án giao việc được (thành viên space / ADMIN — như createWorkItem kiểm); không → null (để trống). */
async function projectLead(project: LoadedProject): Promise<{ id: string; name: string } | null> {
  const owner = project.owner;
  if (!owner) return null;
  if (owner.role === "ADMIN") return { id: owner.id, name: owner.name };
  const member = await db.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId: project.spaceId, userId: owner.id } },
    select: { userId: true },
  });
  return member ? { id: owner.id, name: owner.name } : null;
}

/** Loại Task của space dự án (null = space không có). */
async function taskTypeId(spaceId: string): Promise<string | null> {
  const types = await db.workItemType.findMany({ where: { spaceId }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } });
  return quickCreateTypes(types).find((t) => t.kind === "task")?.id ?? null;
}

/** Việc đã tạo từ các bước của phiên bản trong dự án: stepId → việc. */
async function existingApplications(projectId: string, stepIds: string[]) {
  const rows = await db.projectTemplateApplication.findMany({
    where: { projectId, stepId: { in: stepIds } },
    select: { stepId: true, workItem: { select: { id: true, taskCode: true, taskNumber: true, space: { select: { key: true } } } } },
  });
  return new Map(rows.map((r) => [r.stepId, { workItemId: r.workItem.id, code: displayCode(r.workItem, legacyCode(r.workItem.space?.key, r.workItem.taskNumber)) }]));
}

/** Bước 3: phiên bản mẫu, các bước (kèm việc đã có), Epic của dự án, người phụ trách, lý do không tạo được. */
export async function previewTemplateApplication(versionId: string, projectId: string): Promise<TemplatePreview> {
  const session = await requireAuth();
  const [version, project] = await Promise.all([loadVersion(versionId), loadProject(session, projectId)]);
  const [lead, epicRows, existing, canCreate, typeId] = await Promise.all([
    projectLead(project),
    db.spaceProjectEpic.findMany({
      where: { projectId: project.id, workItem: { AND: [readableWorkItemWhere(session), IN_DELIVERY] } },
      orderBy: { sortOrder: "asc" },
      select: { workItem: { select: { id: true, title: true, taskCode: true, taskNumber: true, space: { select: { key: true } } } } },
    }),
    existingApplications(project.id, version.steps.map((s) => s.id)),
    canAccessSpace(session, project.spaceId, "create"),
    taskTypeId(project.spaceId),
  ]);
  const epics = epicRows.map(({ workItem: w }) => {
    const code = w.taskCode ?? taskCode(w.space?.key, w.taskNumber);
    return { id: w.id, label: code ? `${code} ${w.title}` : w.title };
  });
  return {
    template: { id: version.template.id, name: version.template.name, versionId: version.id, version: version.version },
    project: { id: project.id, name: project.name, code: project.projectCode, spaceId: project.spaceId, spaceName: project.space.name },
    lead,
    epics,
    steps: version.steps.map((s) => {
      const assigneeId = stepAssigneeId(s.picRole, lead?.id);
      return {
        id: s.id,
        stepKey: s.stepKey,
        title: s.title,
        groupName: s.groupName,
        order: s.order,
        offsetDays: s.offsetDays,
        picRole: s.picRole,
        assignee: assigneeId && lead ? lead : null,
        existing: existing.get(s.id) ?? null,
      };
    }),
    existingCount: existing.size,
    blocker: !canCreate ? MSG.createDenied : !typeId ? MSG.noTaskType : null,
  };
}

const applySchema = z.strictObject({
  versionId: z.string().min(1).max(64),
  projectId: z.string().min(1).max(64),
  epicId: z.string().max(64),
  customerId: z.string().min(1).max(64).nullable().optional(),
  startDate: z.string().max(10),
  stepIds: z.array(z.string().min(1).max(64)).max(200),
  /** Áp từ hồ sơ Commerce (OGS-80 "Áp checklist"): khách + dự án lấy từ hồ sơ, không bắt buộc đã gắn nhau (CrmCustomerProject). */
  commerceRecordId: z.string().min(1).max(64).nullable().optional(),
});

/**
 * Hồ sơ Commerce (OGS-80) / thẻ creator (OGS-82) khớp đúng khách + dự án đang áp — khi đó khách không cần đã gắn dự án (spec OGS-80 mục 12). Cần commerce.view;
 * hồ sơ không có / lệch khách hoặc dự án → false (quay về luật gắn khách ↔ dự án của OGS-67).
 */
async function commerceRecordMatches(recordId: string | null | undefined, customerId: string, projectId: string): Promise<boolean> {
  if (!recordId || !isId(recordId)) return false;
  await requireCommerceView();
  // Hồ sơ vận hành (OGS-80) hoặc thẻ creator tab KOL / UGC (OGS-82 — nút "Áp checklist UGC Booking v1").
  const record =
    (await db.commerceOpsRecord.findUnique({ where: { id: recordId }, select: { customerId: true, projectId: true } })) ??
    (await db.commerceCreatorBooking.findUnique({ where: { id: recordId }, select: { customerId: true, projectId: true } }));
  return !!record && record.customerId === customerId && record.projectId === projectId;
}

/**
 * Tạo việc từ mẫu vào dự án. Kiểm như resolveProjectGroup (quick-create.ts): dự án đọc được, Epic thuộc dự án, quyền tạo việc ở space
 * (planWorkItemCreate). Khách (nếu chọn) phải xem được và đã gắn dự án. Ghi hết trong 1 giao dịch; lỗi bước nào thì không lưu gì.
 */
export async function applyTemplate(input: unknown): Promise<ApplyTemplateResult> {
  const session = await requireAuth();
  const data = parseInput(applySchema, input);
  if (!isYmd(data.startDate)) throw new ActionError(MSG.startDateInvalid);
  const [version, project] = await Promise.all([loadVersion(data.versionId), loadProject(session, data.projectId)]);

  if (!data.epicId || !isId(data.epicId)) throw new ActionError(MSG.epicRequired);
  const epic = await db.spaceProjectEpic.findFirst({ where: { workItemId: data.epicId, projectId: project.id }, select: { workItemId: true } });
  if (!epic) throw new ActionError(MSG.epicNotInProject);

  let customerId: string | null = null;
  if (data.customerId) {
    // Gắn khách ↔ task cần quyền SỬA khách (customer.edit / edit_own) — cùng luật assertCanLink ở crm-customer-work.ts.
    const access = await loadCustomerAccess(session, data.customerId, MSG.customerNotFound);
    assertCustomerCan(access, "edit");
    customerId = access.customer.id;
    const linked =
      (await commerceRecordMatches(data.commerceRecordId, customerId, project.id)) ||
      (await db.crmCustomerProject.findUnique({
        where: { customerId_projectId: { customerId, projectId: project.id } },
        select: { projectId: true },
      }));
    if (!linked) throw new ActionError(MSG.customerNotLinked);
  }

  const typeId = await taskTypeId(project.spaceId);
  if (!typeId) throw new ActionError(MSG.noTaskType);

  const existing = await existingApplications(project.id, version.steps.map((s) => s.id));
  const selection = selectStepsToCreate(version.steps.map((s) => s.id), existing.keys(), data.stepIds);
  if (!selection.ok) throw new ActionError(selection.error);
  const lead = await projectLead(project);
  const byId = new Map(version.steps.map((s) => [s.id, s]));

  // Kiểm hết (chỉ đọc) trước khi ghi: quyền tạo ở space, Epic cùng space + xem được, người làm là thành viên.
  const plans: { stepId: string; plan: WorkItemCreatePlan }[] = [];
  for (const stepId of selection.stepIds) {
    const step = byId.get(stepId)!;
    const plan = await planWorkItemCreate(session, {
      spaceId: project.spaceId,
      typeId,
      title: step.title,
      description: stepDescriptionHtml(step.description, version.template.name, version.version),
      status: "TODO",
      parentId: epic.workItemId,
      productId: project.productId ?? undefined,
      assigneeId: stepAssigneeId(step.picRole, lead?.id) ?? undefined,
      deadline: stepDueDate(data.startDate, step.offsetDays),
    });
    plans.push({ stepId, plan });
  }

  let items: WorkItem[];
  try {
    items = await db.$transaction(
      async (tx) => {
        const out: WorkItem[] = [];
        for (const { stepId, plan } of plans) {
          const item = await writeWorkItem(tx, plan);
          await tx.projectTemplateApplication.create({
            data: { projectId: project.id, versionId: version.id, stepId, workItemId: item.id, createdById: session.user.id },
          });
          if (customerId) await tx.crmCustomerWorkItem.create({ data: { customerId, workItemId: item.id, createdById: session.user.id } });
          out.push(item);
        }
        return out;
      },
      { timeout: TX_TIMEOUT_MS },
    );
  } catch (err) {
    if (isUniqueViolation(err) && isTemplateApplyConflict((err as Prisma.PrismaClientKnownRequestError).meta)) throw new ActionError(MSG.conflict);
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") throw new ActionError(MSG.epicNotInProject);
    throw err;
  }

  for (let i = 0; i < items.length; i++) await finishWorkItemCreate(plans[i].plan, items[i]);
  revalidatePath(`/spaces/${project.spaceId}/projects`);
  revalidatePath(`/spaces/${project.spaceId}/projects/${project.id}`);
  const key = (await db.space.findUnique({ where: { id: project.spaceId }, select: { key: true } }))?.key;
  return {
    created: items.length,
    codes: items.map((item) => item.taskCode || taskCode(key, item.taskNumber)),
    projectId: project.id,
    spaceId: project.spaceId,
  };
}
