"use server";

// Áp mẫu quy trình vào dự án (OGS-67): hộp thoại 3 bước ở trang danh sách Dự án — chọn mẫu (lọc Service Category) → chọn khách / dự án
// → xem trước (Epic, Ngày bắt đầu, bỏ tích việc) → tạo. Việc thuộc dự án qua Epic (SpaceProjectEpic) như Tạo nhanh (resolveProjectGroup).
// Quyền (spec mục 8): xem mẫu = mọi người đăng nhập; dự án = readableProjectWhere; tạo = "create" ở space của dự án (planWorkItemCreate).
// OGS-131 (góp ý 11/12): chỉ áp vào dự án KHÁCH trong space Clients (CRM) — bắt buộc chọn khách, dự án cùng space với khách; không bao
// giờ cho dự án của space phát triển (OGS AI OS). Thành viên Clients có quyền tạo việc là áp được (không cần quyền sửa khách). Nhóm việc
// chọn có sẵn hoặc "Tạo nhóm việc mới" theo tên mẫu; PIC mặc định người phụ trách khách → người đang áp mẫu, sửa được từng việc.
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
import { loadCustomerAccess, loadCustomerPolicy } from "@/lib/crm/customer-access";
import { taskCode } from "@/lib/crm/customer-work-model";
import { displayCode, legacyCode } from "@/lib/work-item-task-code";
import { quickCreateTypes } from "@/lib/quick-create/quick-create-model";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { finishWorkItemCreate, planWorkItemCreate, writeWorkItem, type WorkItemCreatePlan } from "@/lib/work-item-create";
import { ensureProcessTemplatesSeeded } from "@/lib/process-templates/apply-server";
import { requireCommerceView } from "@/lib/commerce/commerce-access";
import { isYmd } from "@/lib/calendar-time";
import { withAgentsForSpace } from "@/lib/system-users-server";
import {
  MSG,
  NEW_EPIC,
  PROJECT_GROUPS_MAX,
  defaultPicId,
  isTemplateApplyConflict,
  resolveStepAssignee,
  selectStepsToCreate,
  stepAssigneeId,
  stepDescriptionHtml,
  stepDueDate,
  stepsMissingPic,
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

type Person = { id: string; name: string; role: string };

const PERSON_SELECT = { select: { id: true, name: true, role: true } } as const;

/** Khách người gọi xem được (thành viên space CRM của khách / ADMIN) + người phụ trách — không thì "không tìm thấy". */
async function visibleCustomer(session: AuthSession, customerId: unknown): Promise<{ id: string; spaceId: string; owner: Person | null }> {
  if (!isId(customerId)) throw new ActionError(MSG.customerNotFound);
  const customer = await db.crmCustomer.findUnique({ where: { id: customerId }, select: { id: true, spaceId: true, owner: PERSON_SELECT } });
  if (!customer || !(await loadCustomerPolicy(session, customer.spaceId))) throw new ActionError(MSG.customerNotFound);
  return customer;
}

/**
 * Bước 2: dự án KHÁCH người gọi xem được — chỉ dự án ở space CRM (Clients); có khách → dự án cùng space với khách và đã gắn khách đó
 * (CrmCustomerProject). Dự án của space phát triển (OGS AI OS) không bao giờ hiện (OGS-131).
 */
export async function listTemplateProjects(customerId: string | null): Promise<TemplateProjectOption[]> {
  const session = await requireAuth();
  const customer = customerId ? await visibleCustomer(session, customerId) : null;
  const rows = await db.spaceProject.findMany({
    where: {
      AND: [
        await readableProjectWhere(session),
        { space: { type: "CRM" } },
        customer ? { spaceId: customer.spaceId, crmCustomerLinks: { some: { customerId: customer.id } } } : {},
      ],
    },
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
      space: { select: { name: true, type: true } },
    },
  });
  if (!project) throw new ActionError(MSG.projectNotFound);
  return project;
}

type LoadedProject = Awaited<ReturnType<typeof loadProject>>;

/** Dự án phải là dự án khách: ở space CRM (Clients) và cùng space với khách đã chọn (OGS-131). */
function assertCustomerProject(project: LoadedProject, customer: { spaceId: string }): void {
  if (project.space.type !== "CRM" || project.spaceId !== customer.spaceId) throw new ActionError(MSG.notCustomerProject);
}

/** Người giao việc được trong space của dự án (thành viên space / ADMIN — như createWorkItem kiểm); không → null (để trống). */
async function assignableInSpace(spaceId: string, person: Person | null | undefined): Promise<{ id: string; name: string } | null> {
  if (!person) return null;
  if (person.role === "ADMIN") return { id: person.id, name: person.name };
  const member = await db.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId, userId: person.id } },
    select: { userId: true },
  });
  return member ? { id: person.id, name: person.name } : null;
}

type DefaultLead = { lead: { id: string; name: string } | null; source: "customer" | "applier" | "none" };

/**
 * PIC mặc định của các bước "Phụ trách" (OGS-131 — defaultPicId): người phụ trách khách; khách chưa có / người đó không giao việc được
 * trong space của dự án → người đang áp mẫu; cả hai không được → null (để trống, người áp mẫu chọn). Không lấy người phụ trách dự án.
 */
async function defaultLead(session: AuthSession, spaceId: string, customerOwner: Person | null | undefined): Promise<DefaultLead> {
  const [customerLead, applier] = await Promise.all([
    assignableInSpace(spaceId, customerOwner),
    db.user.findUnique({ where: { id: session.user.id }, ...PERSON_SELECT }).then((me) => assignableInSpace(spaceId, me)),
  ]);
  const id = defaultPicId({ customerOwnerId: customerLead?.id, applierId: applier?.id });
  if (!id) return { lead: null, source: "none" };
  return id === customerLead?.id ? { lead: customerLead, source: "customer" } : { lead: applier, source: "applier" };
}

/** Khách bắt buộc (OGS-131): thiếu → "Chọn khách hàng"; không xem được → "không tìm thấy". */
async function requiredCustomer(session: AuthSession, customerId: unknown) {
  if (customerId === null || customerId === undefined || customerId === "") throw new ActionError(MSG.customerRequired);
  return visibleCustomer(session, customerId);
}

/** Thành viên (còn hoạt động) của space dự án — ô chọn PIC ở bước Xem trước: người thật trước, bot AI cuối. */
async function picOptions(spaceId: string): Promise<{ id: string; name: string }[]> {
  const rows = await db.spaceMember.findMany({
    where: { spaceId, user: { locked: false } },
    select: { user: { select: { id: true, name: true, avatarUrl: true } } },
    orderBy: { user: { name: "asc" } },
  });
  return (await withAgentsForSpace(spaceId, rows.map((r) => r.user))).map((u) => ({ id: u.id, name: u.name }));
}

/** Loại Task của space dự án (null = space không có). */
async function taskTypeId(spaceId: string): Promise<string | null> {
  const types = await db.workItemType.findMany({ where: { spaceId }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } });
  return quickCreateTypes(types).find((t) => t.kind === "task")?.id ?? null;
}

/** Loại Epic của space dự án (null = space không có) — để "Tạo nhóm việc mới". */
async function epicTypeId(spaceId: string): Promise<string | null> {
  return (await db.workItemType.findFirst({ where: { spaceId, name: EPIC_TYPE_NAME }, select: { id: true } }))?.id ?? null;
}

/** Việc đã tạo từ các bước của phiên bản trong dự án: stepId → việc. */
async function existingApplications(projectId: string, stepIds: string[]) {
  const rows = await db.projectTemplateApplication.findMany({
    where: { projectId, stepId: { in: stepIds } },
    select: { stepId: true, workItem: { select: { id: true, taskCode: true, taskNumber: true, space: { select: { key: true } } } } },
  });
  return new Map(rows.map((r) => [r.stepId, { workItemId: r.workItem.id, code: displayCode(r.workItem, legacyCode(r.workItem.space?.key, r.workItem.taskNumber)) }]));
}

/**
 * Bước 3: phiên bản mẫu, các bước (kèm việc đã có), nhóm việc của dự án (+ tạo được nhóm mới không), PIC mặc định (OGS-131: người phụ
 * trách khách → người đang áp mẫu), người chọn làm PIC được, lý do không tạo được.
 */
export async function previewTemplateApplication(versionId: string, projectId: string, customerId?: string | null): Promise<TemplatePreview> {
  const session = await requireAuth();
  const [version, project, customer] = await Promise.all([loadVersion(versionId), loadProject(session, projectId), requiredCustomer(session, customerId)]);
  assertCustomerProject(project, customer);
  const [{ lead, source }, epicRows, existing, canCreate, typeId, members, epicType, groupCount] = await Promise.all([
    defaultLead(session, project.spaceId, customer.owner),
    db.spaceProjectEpic.findMany({
      where: { projectId: project.id, workItem: { AND: [readableWorkItemWhere(session), IN_DELIVERY] } },
      orderBy: { sortOrder: "asc" },
      select: { workItem: { select: { id: true, title: true, taskCode: true, taskNumber: true, space: { select: { key: true } } } } },
    }),
    existingApplications(project.id, version.steps.map((s) => s.id)),
    canAccessSpace(session, project.spaceId, "create"),
    taskTypeId(project.spaceId),
    picOptions(project.spaceId),
    epicTypeId(project.spaceId),
    db.spaceProjectEpic.count({ where: { projectId: project.id } }),
  ]);
  const epics = epicRows.map(({ workItem: w }) => {
    const code = w.taskCode ?? taskCode(w.space?.key, w.taskNumber);
    return { id: w.id, label: code ? `${code} ${w.title}` : w.title, title: w.title };
  });
  return {
    template: { id: version.template.id, name: version.template.name, versionId: version.id, version: version.version },
    project: { id: project.id, name: project.name, code: project.projectCode, spaceId: project.spaceId, spaceName: project.space.name },
    lead,
    leadSource: source,
    members,
    epics,
    canCreateEpic: canCreate && !!epicType && groupCount < PROJECT_GROUPS_MAX,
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
  /** Id nhóm việc có sẵn của dự án, hoặc NEW_EPIC = tạo nhóm việc mới mang tên mẫu. */
  epicId: z.string().max(64),
  customerId: z.string().min(1).max(64).nullable().optional(),
  startDate: z.string().max(10),
  stepIds: z.array(z.string().min(1).max(64)).max(200),
  /**
   * OGS-131: PIC người áp mẫu chọn cho các bước "Phụ trách" (thiếu = PIC mặc định: người phụ trách khách / dự án). Phải là thành viên
   * space của dự án (planWorkItemCreate kiểm).
   */
  picId: z.string().min(1).max(64).nullable().optional(),
  /** PIC từng việc người áp mẫu chọn (stepId → userId; null / "" = Chưa giao). Bước không có trong đây → `picId` / PIC mặc định. */
  assignees: z
    .record(z.string().min(1).max(64), z.string().max(64).nullable())
    .refine((r) => Object.keys(r).length <= 200)
    .optional(),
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
 * (planWorkItemCreate). Khách (bắt buộc) phải xem được, cùng space Clients với dự án và đã gắn dự án. Ghi hết trong 1 giao dịch (kể cả
 * nhóm việc mới); lỗi bước nào thì không lưu gì.
 */
export async function applyTemplate(input: unknown): Promise<ApplyTemplateResult> {
  const session = await requireAuth();
  const data = parseInput(applySchema, input);
  if (!isYmd(data.startDate)) throw new ActionError(MSG.startDateInvalid);
  if (!data.customerId) throw new ActionError(MSG.customerRequired);
  const [version, project] = await Promise.all([loadVersion(data.versionId), loadProject(session, data.projectId)]);

  // Khách: người gọi xem được (thành viên Clients / ADMIN). Gắn khách ↔ việc theo quyền tạo việc ở Clients như Tạo task (OGS-131),
  // không cần quyền sửa khách. Dự án phải là dự án của khách trong Clients.
  const access = await loadCustomerAccess(session, data.customerId, MSG.customerNotFound);
  const customerId = access.customer.id;
  assertCustomerProject(project, access.customer);
  const linked =
    (await commerceRecordMatches(data.commerceRecordId, customerId, project.id)) ||
    (await db.crmCustomerProject.findUnique({
      where: { customerId_projectId: { customerId, projectId: project.id } },
      select: { projectId: true },
    }));
  if (!linked) throw new ActionError(MSG.customerNotLinked);

  // Nhóm việc: có sẵn của dự án, hoặc tạo mới (tên = tên mẫu) — kiểm loại Epic + số nhóm tối đa trước khi ghi.
  if (!data.epicId) throw new ActionError(MSG.epicRequired);
  let epicPlan: WorkItemCreatePlan | null = null;
  let epicId: string | null = null;
  if (data.epicId === NEW_EPIC) {
    const epicType = await epicTypeId(project.spaceId);
    if (!epicType) throw new ActionError(MSG.noEpicType);
    if ((await db.spaceProjectEpic.count({ where: { projectId: project.id } })) >= PROJECT_GROUPS_MAX) throw new ActionError(MSG.groupsFull);
    epicPlan = await planWorkItemCreate(session, {
      spaceId: project.spaceId,
      typeId: epicType,
      title: version.template.name,
      status: "TODO",
      productId: project.productId ?? undefined,
    });
  } else {
    if (!isId(data.epicId)) throw new ActionError(MSG.epicRequired);
    const epic = await db.spaceProjectEpic.findFirst({ where: { workItemId: data.epicId, projectId: project.id }, select: { workItemId: true } });
    if (!epic) throw new ActionError(MSG.epicNotInProject);
    epicId = epic.workItemId;
  }

  const typeId = await taskTypeId(project.spaceId);
  if (!typeId) throw new ActionError(MSG.noTaskType);

  const existing = await existingApplications(project.id, version.steps.map((s) => s.id));
  const selection = selectStepsToCreate(version.steps.map((s) => s.id), existing.keys(), data.stepIds);
  if (!selection.ok) throw new ActionError(selection.error);
  const byId = new Map(version.steps.map((s) => [s.id, s]));
  // PIC từng việc: người áp mẫu chọn cho dòng đó → ô PIC chung (picId) → mặc định (người phụ trách khách → người đang áp mẫu).
  const { lead } = await defaultLead(session, project.spaceId, access.customer.ownerId ? await db.user.findUnique({ where: { id: access.customer.ownerId }, ...PERSON_SELECT }) : null);
  const assignees: Record<string, string | null> = {};
  for (const stepId of selection.stepIds) {
    assignees[stepId] = resolveStepAssignee({
      stepId,
      picRole: byId.get(stepId)?.picRole,
      assignees: data.assignees,
      picId: data.picId,
      defaultLeadId: lead?.id,
    });
  }
  const chosen = [...new Set(Object.values(assignees).filter((id): id is string => !!id))];
  for (const userId of chosen) {
    const person = isId(userId) ? await db.user.findUnique({ where: { id: userId }, ...PERSON_SELECT }) : null;
    if (!(await assignableInSpace(project.spaceId, person))) throw new ActionError(MSG.picNotMember);
  }
  if (stepsMissingPic(selection.stepIds.map((id) => ({ id, picRole: byId.get(id)?.picRole })), selection.stepIds, assignees).length > 0) {
    throw new ActionError(MSG.picRequired);
  }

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
      parentId: epicId ?? undefined,
      productId: project.productId ?? undefined,
      assigneeId: assignees[stepId] ?? undefined,
      deadline: stepDueDate(data.startDate, step.offsetDays),
    });
    plans.push({ stepId, plan });
  }

  let items: WorkItem[];
  let newEpic: WorkItem | null;
  try {
    ({ items, newEpic } = await db.$transaction(
      async (tx) => {
        let parentId = epicId;
        let newEpic: WorkItem | null = null;
        if (epicPlan) {
          // Nhóm việc mới: tạo Epic rồi gắn cuối danh sách nhóm của dự án (như addProjectGroup), các việc nằm dưới nhóm này.
          newEpic = await writeWorkItem(tx, epicPlan);
          const last = await tx.spaceProjectEpic.aggregate({ where: { projectId: project.id }, _max: { sortOrder: true } });
          await tx.spaceProjectEpic.create({ data: { workItemId: newEpic.id, projectId: project.id, sortOrder: (last._max.sortOrder ?? -1) + 1 } });
          parentId = newEpic.id;
        }
        const out: WorkItem[] = [];
        for (const { stepId, plan } of plans) {
          const item = await writeWorkItem(tx, { ...plan, data: { ...plan.data, parentId } });
          await tx.projectTemplateApplication.create({
            data: { projectId: project.id, versionId: version.id, stepId, workItemId: item.id, createdById: session.user.id },
          });
          await tx.crmCustomerWorkItem.create({ data: { customerId, workItemId: item.id, createdById: session.user.id } });
          out.push(item);
        }
        return { items: out, newEpic };
      },
      { timeout: TX_TIMEOUT_MS },
    ));
  } catch (err) {
    if (isUniqueViolation(err) && isTemplateApplyConflict((err as Prisma.PrismaClientKnownRequestError).meta)) throw new ActionError(MSG.conflict);
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") throw new ActionError(MSG.epicNotInProject);
    throw err;
  }

  if (epicPlan && newEpic) await finishWorkItemCreate(epicPlan, newEpic);
  for (let i = 0; i < items.length; i++) await finishWorkItemCreate(plans[i].plan, items[i]);
  revalidatePath(`/spaces/${project.spaceId}/projects`);
  revalidatePath(`/spaces/${access.customer.spaceId}/customers/${customerId}`);
  revalidatePath(`/spaces/${project.spaceId}/projects/${project.id}`);
  const key = (await db.space.findUnique({ where: { id: project.spaceId }, select: { key: true } }))?.key;
  return {
    created: items.length,
    codes: items.map((item) => item.taskCode || taskCode(key, item.taskNumber)),
    projectId: project.id,
    spaceId: project.spaceId,
  };
}
