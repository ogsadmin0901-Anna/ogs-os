"use server";

// Áp mẫu quy trình vào dự án (OGS-67): hộp thoại 3 bước ở trang danh sách Dự án — chọn mẫu (lọc Service Category) → chọn khách / dự án
// → xem trước (Epic, Ngày bắt đầu, bỏ tích việc) → tạo. Việc thuộc dự án qua Epic (SpaceProjectEpic) như Tạo nhanh (resolveProjectGroup).
// Quyền (spec mục 8): xem mẫu = mọi người đăng nhập; dự án = readableProjectWhere; tạo = "create" ở space của dự án + hàm tạo việc lõi
// (OGS-369: create-task-core — cùng luật và cùng khoá chống trùng với form Tạo việc chung).
// OGS-131 (góp ý 11/12): chỉ áp vào dự án KHÁCH trong space Clients (CRM) — bắt buộc chọn khách, dự án cùng space với khách; không bao
// giờ cho dự án của space phát triển (OGS AI OS). Thành viên Clients có quyền tạo việc là áp được (không cần quyền sửa khách). OGS-163:
// không còn ô Nhóm việc — việc vào Epic chung của dự án (tên = tên dự án, chưa có thì tạo cùng giao dịch; src/lib/projects/project-default-epic.ts),
// không tạo nhóm theo tên mẫu nữa. PIC mặc định người phụ trách khách → người đang áp mẫu, sửa được từng việc.
// Tạo việc dùng lõi chung (src/lib/work-item-create.ts): kiểm hết → 1 giao dịch ghi việc + dòng ghi đã áp + dòng khách ↔ task.
// unique (dự án, bước) chống tạo trùng: bấm 2 lần / 2 người cùng bấm → cả giao dịch hoàn lại. Luật thuần: src/lib/process-templates/apply-model.ts.

import { revalidatePath } from "next/cache";
import { Prisma, type WorkItem } from "@prisma/client";
import { z } from "zod";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { canAccessSpace, isId, listReadableSpaceIds } from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { serviceCategoryOptions } from "@/lib/projects/project-business";
import { loadCustomerAccess, loadCustomerPolicy } from "@/lib/crm/customer-access";
import { displayCode } from "@/lib/work-item-task-code";
import { quickCreateTypes } from "@/lib/quick-create/quick-create-model";
import { nextTaskNumber } from "@/lib/work-item-create";
import {
  claimIdempotencyKey,
  findIdempotentTask,
  finishTaskCore,
  planTaskCore,
  writeTaskCore,
  type TaskCorePlan,
  type TaskCoreWritten,
} from "@/lib/tasks/create-task-core";
import { TASK_AREA_MSG, normalizeIdempotencyKey } from "@/lib/tasks/task-area-model";
import {
  EPIC_NOT_IN_PROJECT,
  finishProjectDefaultEpic,
  planProjectDefaultEpic,
  withProjectEpic,
  writeProjectDefaultEpic,
} from "@/lib/projects/project-default-epic";
import { ensureProcessTemplatesSeeded } from "@/lib/process-templates/apply-server";
import { requireCommerceView } from "@/lib/commerce/commerce-access";
import { GROWTH_SOURCE_LABEL } from "@/lib/crm/growth-source-model";
import { isYmd, vnToday } from "@/lib/calendar-time";
import { withAgentsForSpace } from "@/lib/system-users-server";
import { loadHolidays } from "@/lib/recurrence/recurrence-server";
import { dedupeKey } from "@/lib/recurrence/recurrence-model";
import { dueInstant } from "@/lib/recurrence/work-calendar-model";
import { PLATFORM_TITLE, applyDueDay, applyPeriodKey, plannedTitle, stepCode } from "@/lib/ecom-ops/ecom-ops-model";
import { brandPlatforms, previewRows } from "@/lib/process-templates/checklist-rows-model";
import { templateCodeOf } from "@/lib/process-templates/template-dedupe-server";
import {
  MSG,
  NEW_EPIC,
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
  TemplateBrandOption,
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
      // OGS-429: phiên bản áp = bản đang dùng (bỏ bản code "chờ áp"); đếm bước đang bật.
      where: { isActive: true, versions: { some: { pending: false } } },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        description: true,
        serviceCategory: { select: { id: true, name: true } },
        versions: {
          where: { pending: false },
          orderBy: { version: "desc" },
          take: 1,
          select: { id: true, version: true, _count: { select: { steps: { where: { enabled: true } } } } },
        },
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
    // OGS-174: chỉ khách người xem mở được hồ sơ.
    where: { AND: [{ space: { type: "CRM", ...(readable === "ALL" ? {} : { id: { in: readable } }) } }, customerViewWhere(session.user.workScope)] },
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
    select: { id: true, name: true, projectCode: true, spaceId: true, brandId: true, space: { select: { name: true } } },
  });
  return rows.map((r) => ({ id: r.id, name: r.name, code: r.projectCode, spaceId: r.spaceId, spaceName: r.space.name, brandId: r.brandId }));
}

/** OGS-215 — ô "Nhãn hàng" của W08: Nhãn (chưa ẩn) của khách người gọi xem được. */
export async function listTemplateBrands(customerId: string): Promise<TemplateBrandOption[]> {
  const session = await requireAuth();
  const customer = await visibleCustomer(session, customerId);
  return db.customerBrand.findMany({
    where: { customerId: customer.id, archivedAt: null },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true, name: true },
  });
}

/** Nhãn đã chọn phải thuộc khách; trống → null. */
async function loadBrand(brandId: string | null | undefined, customerId: string) {
  if (!brandId) return null;
  const brand = isId(brandId)
    ? await db.customerBrand.findFirst({
        where: { id: brandId, customerId },
        select: { id: true, name: true, channels: true, pic: PERSON_SELECT, opsToggles: { where: { enabled: true }, select: { platform: true } } },
      })
    : null;
  if (!brand) throw new ActionError(MSG.brandNotFound);
  return brand;
}

const VERSION_SELECT = {
  id: true,
  version: true,
  pending: true,
  template: { select: { id: true, name: true, isActive: true } },
  steps: {
    orderBy: { order: "asc" },
    select: {
      id: true,
      stepKey: true,
      title: true,
      groupName: true,
      order: true,
      offsetDays: true,
      picRole: true,
      description: true,
      // OGS-215 — mẫu checklist.
      cycle: true,
      dueCode: true,
      dueOffset: true,
      dueTime: true,
      platform: true,
      opsGroup: true,
      parentStepKey: true,
      // OGS-429 — bước đã tắt trên màn sửa mẫu không có dòng (previewRows).
      enabled: true,
    },
  },
} satisfies Prisma.ProcessTemplateVersionSelect;

type VersionStep = Awaited<ReturnType<typeof loadVersion>>["steps"][number];

/** Mẫu dạng checklist (OGS-215): có trường chu kỳ — dòng tạo theo khoá kỳ, không ghi bảng "đã áp" (áp được nhiều campaign trong 1 dự án). */
const isChecklistStep = (s: { cycle: string | null }) => s.cycle !== null;

/** Khoá chống trùng của 1 dòng (cần Nhãn): "Nhãn|Sàn|<mã mẫu>.<bước cha>|Kỳ". Mục con không có khoá riêng (thuộc việc cha). */
function rowDedupeKey(template: { id: string; name: string }, brandId: string | null, step: VersionStep, platform: string | null, start: string): string | null {
  if (!brandId || step.parentStepKey) return null;
  return dedupeKey({ brandId, platform, code: stepCode(templateCodeOf(template), step.stepKey), period: applyPeriodKey(step.cycle, start) });
}

async function loadVersion(versionId: unknown) {
  if (!isId(versionId)) throw new ActionError(MSG.templateNotFound);
  const version = await db.processTemplateVersion.findUnique({ where: { id: versionId }, select: VERSION_SELECT });
  // OGS-429: bản code "chờ áp" chưa phải bản đang dùng → không áp được (kể cả gọi thẳng).
  if (!version || !version.template.isActive || version.pending) throw new ActionError(MSG.templateNotFound);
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
async function defaultLead(
  session: AuthSession,
  spaceId: string,
  customerOwner: Person | null | undefined,
  /** OGS-215: đã chọn Nhãn → `customerOwner` là người phụ trách nhãn, người này là người phụ trách khách (dự phòng). */
  fallbackOwner?: Person | null,
): Promise<DefaultLead> {
  const [primary, fallback, applier] = await Promise.all([
    assignableInSpace(spaceId, customerOwner),
    fallbackOwner && fallbackOwner.id !== customerOwner?.id ? assignableInSpace(spaceId, fallbackOwner) : Promise.resolve(null),
    db.user.findUnique({ where: { id: session.user.id }, ...PERSON_SELECT }).then((me) => assignableInSpace(spaceId, me)),
  ]);
  const customerLead = primary ?? fallback;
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

/** Việc đã tạo từ các bước của phiên bản trong dự án: stepId → việc. */
async function existingApplications(projectId: string, stepIds: string[]) {
  const rows = await db.projectTemplateApplication.findMany({
    where: { projectId, stepId: { in: stepIds } },
    select: { stepId: true, workItem: { select: { id: true, taskCode: true, taskNumber: true, space: { select: { key: true } } } } },
  });
  return new Map(rows.map((r) => [r.stepId, { workItemId: r.workItem.id, code: displayCode(r.workItem) }]));
}

/**
 * Bước 3: phiên bản mẫu, các bước (kèm việc đã có), PIC mặc định (OGS-131: người phụ trách khách → người đang áp mẫu), người chọn làm PIC
 * được, lý do không tạo được. OGS-163: không còn chọn nhóm việc (việc vào Epic chung của dự án).
 */
export async function previewTemplateApplication(
  versionId: string,
  projectId: string,
  customerId?: string | null,
  opts: { brandId?: string | null; startDate?: string | null } = {},
): Promise<TemplatePreview> {
  const session = await requireAuth();
  const [version, project, customer] = await Promise.all([loadVersion(versionId), loadProject(session, projectId), requiredCustomer(session, customerId)]);
  assertCustomerProject(project, customer);
  const brand = await loadBrand(opts.brandId, customer.id);
  const start = isYmd(opts.startDate) ? opts.startDate : vnToday();
  const [{ lead, source }, existing, canCreate, typeId, members, holidays] = await Promise.all([
    defaultLead(session, project.spaceId, brand?.pic ?? customer.owner, customer.owner),
    existingApplications(project.id, version.steps.map((s) => s.id)),
    canAccessSpace(session, project.spaceId, "create"),
    taskTypeId(project.spaceId),
    picOptions(project.spaceId),
    loadHolidays(start),
  ]);
  const rows = previewRows(version.steps, brand ? brandPlatforms(brand.channels, brand.opsToggles.map((t) => t.platform)) : []);
  const keyOf = (r: (typeof rows)[number]) => rowDedupeKey(version.template, brand?.id ?? null, r.step, r.platform, start);
  const inPeriod = await existingByKey(rows.map(keyOf).filter((k): k is string => !!k));
  const existingOf = new Map<string, TemplatePreview["steps"][number]["existing"]>();
  for (const r of rows) {
    const key = keyOf(r);
    const hit = (key && inPeriod.get(key)) || (r.parentRowId ? existingOf.get(r.parentRowId) : null) || (!isChecklistStep(r.step) ? existing.get(r.step.id) : null) || null;
    existingOf.set(r.rowId, hit);
  }
  return {
    template: { id: version.template.id, name: version.template.name, versionId: version.id, version: version.version },
    project: { id: project.id, name: project.name, code: project.projectCode, spaceId: project.spaceId, spaceName: project.space.name },
    lead,
    leadSource: source,
    members,
    steps: rows.map((r) => {
      const s = r.step;
      const assigneeId = stepAssigneeId(s.picRole, lead?.id);
      return {
        id: r.rowId,
        stepId: s.id,
        stepKey: s.stepKey,
        title: s.title,
        groupName: s.groupName,
        order: s.order,
        offsetDays: s.offsetDays,
        picRole: s.picRole,
        assignee: assigneeId && lead ? lead : null,
        existing: existingOf.get(r.rowId) ?? null,
        parentId: r.parentRowId,
        platform: r.platform,
        cycle: s.cycle,
        dueDay: applyDueDay(s, start, holidays),
        dueTime: isChecklistStep(s) ? s.dueTime : null,
      };
    }),
    existingCount: [...existingOf.values()].filter(Boolean).length,
    startDate: start,
    brand: brand ? { id: brand.id, name: brand.name } : null,
    blocker: !canCreate ? MSG.createDenied : !typeId ? MSG.noTaskType : null,
  };
}

/** Lỗi trùng do khoá kỳ (work_item.dedupe_key). */
function isDedupeTarget(meta: unknown): boolean {
  const target = meta && typeof meta === "object" ? (meta as { target?: unknown }).target : undefined;
  const parts = Array.isArray(target) ? target.map(String) : typeof target === "string" ? [target] : [];
  return parts.some((p) => /dedupe/i.test(p));
}

/** Việc đã có theo khoá kỳ (OGS-215): khoá → việc. */
async function existingByKey(keys: string[]) {
  if (keys.length === 0) return new Map<string, { workItemId: string; code: string; inPeriod: true }>();
  const rows = await db.workItem.findMany({
    where: { dedupeKey: { in: keys } },
    select: { id: true, dedupeKey: true, taskCode: true, taskNumber: true, space: { select: { key: true } } },
  });
  return new Map(rows.map((r) => [r.dedupeKey as string, { workItemId: r.id, code: displayCode(r), inPeriod: true as const }]));
}

const applySchema = z.strictObject({
  versionId: z.string().min(1).max(64),
  projectId: z.string().min(1).max(64),
  /**
   * OGS-163: hộp thoại không gửi nữa — việc vào Epic chung của dự án. API cũ còn gửi: id nhóm có sẵn của dự án → nhóm đó; "" / NEW_EPIC
   * (trước là "tạo nhóm theo tên mẫu") → Epic chung.
   */
  epicId: z.string().max(64).optional(),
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
  /** OGS-215 — Nhãn hàng (W08): gắn Nhãn cho việc + khoá chống trùng theo kỳ. Trống = như cũ (không khoá kỳ). */
  brandId: z.string().min(1).max(64).nullable().optional(),
  /** OGS-247 — Áp mẫu từ tab Vận hành thương mại (màn Khách hàng): gắn Nguồn tăng trưởng cho các việc chính tạo ra (1 trong 7 nguồn). */
  sourceOfGrowth: z.enum(Object.values(GROWTH_SOURCE_LABEL) as [string, ...string[]]).nullable().optional(),
  /**
   * OGS-369 — khoá chống trùng dùng chung với form Tạo việc (bảng idempotency_key, 24 giờ / người): 1 lần mở hộp áp mẫu = 1 khoá; bấm Áp 2
   * lần / mạng chập chờn gửi lại → không tạo thêm việc, trả lại kết quả đã áp.
   */
  idempotencyKey: z.string().max(100).optional(),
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
 * Tạo việc từ mẫu vào dự án: dự án đọc được, quyền tạo việc ở space (planWorkItemCreate), việc vào Epic chung của dự án (OGS-163).
 * Khách (bắt buộc) phải xem được, cùng space Clients với dự án và đã gắn dự án. Ghi hết trong 1 giao dịch (kể cả Epic chung mới tạo);
 * lỗi bước nào thì không lưu gì.
 */
export async function applyTemplate(input: unknown): Promise<ApplyTemplateResult> {
  const session = await requireAuth();
  const data = parseInput(applySchema, input);
  if (!isYmd(data.startDate)) throw new ActionError(MSG.startDateInvalid);
  if (!data.customerId) throw new ActionError(MSG.customerRequired);
  // OGS-369: khoá chống trùng dùng chung với hàm tạo việc lõi — đã áp bằng khoá này → trả lại, không tạo thêm.
  const idemKey = normalizeIdempotencyKey(data.idempotencyKey);
  if (idemKey === "invalid") throw new ActionError(TASK_AREA_MSG.idempotencyInvalid);
  const [version, project] = await Promise.all([loadVersion(data.versionId), loadProject(session, data.projectId)]);
  if (idemKey) {
    const prior = await findIdempotentTask(session.user.id, idemKey);
    if (prior) return { created: 0, codes: [prior.code], projectId: project.id, spaceId: project.spaceId, reused: true };
  }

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

  const typeId = await taskTypeId(project.spaceId);
  if (!typeId) throw new ActionError(MSG.noTaskType);

  // OGS-215: Nhãn hàng (gắn Nhãn + khoá chống trùng theo kỳ) và dòng theo sàn / mục checklist (việc con).
  const brand = await loadBrand(data.brandId, customerId);
  const holidays = await loadHolidays(data.startDate);
  const rows = previewRows(version.steps, brand ? brandPlatforms(brand.channels, brand.opsToggles.map((t) => t.platform)) : []);
  const rowById = new Map(rows.map((r) => [r.rowId, r]));
  const keyOf = (r: (typeof rows)[number]) => rowDedupeKey(version.template, brand?.id ?? null, r.step, r.platform, data.startDate);
  const [existing, inPeriod] = await Promise.all([
    existingApplications(project.id, version.steps.map((s) => s.id)),
    existingByKey(rows.map(keyOf).filter((k): k is string => !!k)),
  ]);
  const taken = new Set<string>();
  for (const r of rows) {
    const key = keyOf(r);
    if ((key && inPeriod.has(key)) || (!isChecklistStep(r.step) && existing.has(r.step.id)) || (r.parentRowId && taken.has(r.parentRowId))) taken.add(r.rowId);
  }
  const selection = selectStepsToCreate(rows.map((r) => r.rowId), taken, data.stepIds);
  if (!selection.ok) throw new ActionError(selection.error);
  const picked = new Set(selection.stepIds);
  // Việc chính = dòng cha đang tích; mục con chỉ tạo khi dòng cha của nó cũng tích.
  const mainIds = selection.stepIds.filter((id) => !rowById.get(id)?.parentRowId);
  if (mainIds.length === 0) throw new ActionError(MSG.noSteps);
  const childrenOf = (rowId: string) => rows.filter((r) => r.parentRowId === rowId && picked.has(r.rowId));
  // PIC từng việc: người áp mẫu chọn cho dòng đó → ô PIC chung (picId) → mặc định (người phụ trách nhãn → người phụ trách khách → người
  // đang áp mẫu). Mục con theo PIC của việc cha.
  const owner = access.customer.ownerId ? await db.user.findUnique({ where: { id: access.customer.ownerId }, ...PERSON_SELECT }) : null;
  const { lead } = await defaultLead(session, project.spaceId, brand?.pic ?? owner, owner);
  const assignees: Record<string, string | null> = {};
  for (const rowId of mainIds) {
    assignees[rowId] = resolveStepAssignee({
      stepId: rowId,
      picRole: rowById.get(rowId)?.step.picRole,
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
  if (stepsMissingPic(mainIds.map((id) => ({ id, picRole: rowById.get(id)?.step.picRole })), mainIds, assignees).length > 0) {
    throw new ActionError(MSG.picRequired);
  }

  // Nhóm nhận việc (OGS-163): Epic chung của dự án — chưa có thì lập kế hoạch tạo (ghi cùng giao dịch với các việc).
  if (!(await canAccessSpace(session, project.spaceId, "create"))) throw new ActionError(MSG.createDenied);
  const requestedEpicId = data.epicId && data.epicId !== NEW_EPIC ? data.epicId : null;
  const group = await planProjectDefaultEpic(session, project, requestedEpicId);
  const epicId = group.epicId;

  // Kiểm hết (chỉ đọc) trước khi ghi. OGS-369: mỗi việc đi qua hàm tạo việc lõi (create-task-core: quyền Không gian theo vai trò, space
  // Clients của khách, chuỗi Khách → Nhãn, người làm, Nguồn tạo) — như form Tạo việc chung. Dự án / Epic chung đã kiểm ở trên (khách có thể
  // chỉ khớp qua hồ sơ Commerce) nên gửi Epic chung làm việc cha, không gửi projectId.
  const customerRef = { id: customerId, spaceId: access.customer.spaceId };
  const plans: { rowId: string; checklist: boolean; stepId: string; plan: TaskCorePlan; children: { title: string; deadline: string }[] }[] = [];
  for (const rowId of mainIds) {
    const row = rowById.get(rowId)!;
    const step = row.step;
    const checklist = isChecklistStep(step);
    const dueDay = applyDueDay(step, data.startDate, holidays);
    const core = await planTaskCore(
      session,
      {
        area: "CLIENTS",
        spaceId: project.spaceId,
        customerId,
        ...(brand ? { brandId: brand.id } : {}),
        typeId,
        title: plannedTitle(step.title, row.platform, (x) => PLATFORM_TITLE[x]),
        description: stepDescriptionHtml(step.description, version.template.name, version.version),
        status: "TODO",
        ...(epicId ? { parentId: epicId } : {}),
        ...(project.productId ? { productId: project.productId } : {}),
        ...(assignees[rowId] ? { assigneeId: assignees[rowId] as string } : {}),
        deadline: checklist ? dueDay : stepDueDate(data.startDate, step.offsetDays),
        ...(checklist ? { deadlineAt: dueInstant(dueDay, step.dueTime).toISOString() } : {}),
        ...(data.sourceOfGrowth ? { sourceOfGrowth: data.sourceOfGrowth } : {}),
      },
      { customer: customerRef },
    );
    const key = keyOf(row);
    plans.push({
      rowId,
      checklist,
      stepId: step.id,
      plan: key && brand ? { ...core, work: { ...core.work, data: { ...core.work.data, dedupeKey: key } } } : core,
      children: childrenOf(rowId).map((c) => ({ title: c.step.title, deadline: applyDueDay(c.step, data.startDate, holidays) })),
    });
  }

  let items: TaskCoreWritten[];
  let newEpic: WorkItem | null;
  try {
    ({ items, newEpic } = await db.$transaction(
      async (tx) => {
        if (idemKey) await claimIdempotencyKey(tx, session.user.id, idemKey);
        // Epic chung: có sẵn → dùng; chưa có → tạo + gắn cuối danh sách nhóm của dự án (khoá theo dự án, không sinh trùng).
        const { epicId: parentId, created: newEpic } = await writeProjectDefaultEpic(tx, group);
        const out: TaskCoreWritten[] = [];
        for (const { rowId, checklist, stepId, plan, children } of plans) {
          // Hàm lõi ghi việc + gắn khách (crm_customer_work_item) cùng giao dịch.
          const item = await writeTaskCore(tx, epicId ? plan : { ...plan, work: withProjectEpic(plan.work, parentId) });
          // Mẫu cũ: ghi "đã áp" (unique dự án + bước). Mẫu checklist: chặn trùng bằng khoá kỳ (áp được nhiều campaign trong 1 dự án).
          if (!checklist) {
            await tx.projectTemplateApplication.create({
              data: { projectId: project.id, versionId: version.id, stepId, workItemId: item.id, createdById: session.user.id },
            });
          }
          let order = 0;
          for (const child of children) {
            await tx.subtask.create({
              data: {
                title: child.title,
                workItemId: item.id,
                assigneeId: assignees[rowId] ?? null,
                reporterId: session.user.id,
                deadline: new Date(`${child.deadline}T00:00:00Z`),
                taskNumber: await nextTaskNumber(tx, project.spaceId),
                order: order++,
              },
            });
          }
          out.push(item);
        }
        if (idemKey && out[0]) await tx.idempotencyKey.update({ where: { userId_key: { userId: session.user.id, key: idemKey } }, data: { workItemId: out[0].id } });
        return { items: out, newEpic };
      },
      { timeout: TX_TIMEOUT_MS },
    ));
  } catch (err) {
    // Bấm Áp lần 2 cùng lúc: chờ lần đầu xong rồi trùng khoá chống trùng → trả lại kết quả lần đầu.
    if (idemKey && isUniqueViolation(err)) {
      const prior = await findIdempotentTask(session.user.id, idemKey);
      if (prior) return { created: 0, codes: [prior.code], projectId: project.id, spaceId: project.spaceId, reused: true };
    }
    if (isUniqueViolation(err) && isTemplateApplyConflict((err as Prisma.PrismaClientKnownRequestError).meta)) throw new ActionError(MSG.conflict);
    if (isUniqueViolation(err) && isDedupeTarget((err as Prisma.PrismaClientKnownRequestError).meta)) throw new ActionError(MSG.periodConflict);
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") throw new ActionError(EPIC_NOT_IN_PROJECT);
    throw err;
  }

  await finishProjectDefaultEpic(group, newEpic);
  for (let i = 0; i < items.length; i++) await finishTaskCore(plans[i].plan, items[i]);
  revalidatePath(`/spaces/${project.spaceId}/projects`);
  revalidatePath(`/spaces/${access.customer.spaceId}/customers/${customerId}`);
  revalidatePath(`/spaces/${project.spaceId}/projects/${project.id}`);
  return {
    created: items.length,
    codes: items.map((item) => item.taskCode || item.title), // OGS-331: không khoá KEY-n
    projectId: project.id,
    spaceId: project.spaceId,
  };
}
