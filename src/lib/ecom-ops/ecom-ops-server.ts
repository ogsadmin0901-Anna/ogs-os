import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { vnInstant, vnToday, type Ymd } from "@/lib/calendar-time";
import type { AuthSession } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";
import { createNotification } from "@/lib/notify";
import { ensureEpicType } from "@/lib/epic-type";
import { quickCreateTypes } from "@/lib/quick-create/quick-create-model";
import { CEO_ROLE_KEYS, MANAGER_ROLE_KEYS } from "@/lib/tasks/task-area-model";
import { PROJECT_GROUPS_MAX } from "@/lib/process-templates/apply-model";
import { ensureProcessTemplatesSeeded } from "@/lib/process-templates/apply-server";
import { chooseProjectDefaultEpic, defaultEpicTitle } from "@/lib/projects/project-default-epic-model";
import { brandPageHref } from "@/lib/crm/brand-page-model";
import { GROWTH_SOURCE_LABEL } from "@/lib/crm/growth-source-model";
import { linesToParagraphs } from "@/lib/plain-html";
import { nextTaskNumber } from "@/lib/work-item-create";
import { dueInstant, type HolidaySet } from "@/lib/recurrence/work-calendar-model";
import { insertGeneratedTask, isUniqueViolation, loadHolidays, type GenerateResult } from "@/lib/recurrence/recurrence-server";
import {
  ECOM_OPS_TEMPLATE_CODE,
  ECOM_OPS_TEMPLATE_NAME,
  ECOM_OPS_MSG,
  PLATFORM_TITLE,
  anyEnabled,
  fullGrid,
  isProjectClosed,
  planBrandOps,
  plannedTitle,
  type OpsActor,
  type PlanStep,
  type ToggleCell,
} from "@/lib/ecom-ops/ecom-ops-model";

// OGS-215 — mẫu "E-commerce · Vận hành" (phần máy chủ): bảng bật tắt theo nhãn, hàm sinh kỳ hiện tại, PIC, nhắc thiếu PRJ. Luật thuần:
// ecom-ops-model.ts. Server-only, KHÔNG "use server" (action: src/actions/ecom-ops.ts kiểm quyền rồi gọi vào đây).
// Hàm sinh chạy cùng nhịp quét nhắc việc (src/lib/recurrence/generate.ts) + nút "Sinh kỳ này" (Manager / Admin). Mỗi việc 1 giao dịch: lỗi
// trùng khoá (UNIQUE dedupe_key) = kỳ đã có → bỏ qua im lặng.

/** Vai trò của người gọi cho tab Vận hành sàn / màn xem mẫu. */
export async function opsActorOf(session: AuthSession): Promise<OpsActor> {
  const rows = await db.userRoleAssignment.findMany({ where: { userId: session.user.id }, select: { role: { select: { key: true, isAdmin: true } } } });
  const keys = rows.map((r) => r.role.key);
  return {
    isAdmin: isSystemAdmin(session) || rows.some((r) => r.role.isAdmin),
    isManager: keys.some((k) => MANAGER_ROLE_KEYS.includes(k)),
    isCeo: keys.some((k) => CEO_ROLE_KEYS.includes(k)),
  };
}

const STEP_SELECT = {
  id: true,
  stepKey: true,
  title: true,
  groupName: true,
  order: true,
  offsetDays: true,
  picRole: true,
  description: true,
  cycle: true,
  dueCode: true,
  dueOffset: true,
  dueTime: true,
  platform: true,
  opsGroup: true,
  parentStepKey: true,
  enabled: true,
} satisfies Prisma.ProcessTemplateStepSelect;

export type OpsTemplateStep = Prisma.ProcessTemplateStepGetPayload<{ select: typeof STEP_SELECT }>;

/**
 * Bản đang dùng của mẫu E-com (nạp mẫu nếu chưa có): phiên bản số lớn nhất không "chờ áp" (OGS-429). Bước đã tắt vẫn trả về — planBrandOps
 * bỏ qua. null = chưa nạp được.
 */
export async function loadEcomTemplate(): Promise<{ templateId: string; versionId: string; version: number; steps: OpsTemplateStep[] } | null> {
  await ensureProcessTemplatesSeeded();
  const t = await db.processTemplate.findUnique({
    where: { name: ECOM_OPS_TEMPLATE_NAME },
    select: {
      id: true,
      isActive: true,
      versions: { where: { pending: false }, orderBy: { version: "desc" }, take: 1, select: { id: true, version: true, steps: { orderBy: { order: "asc" }, select: STEP_SELECT } } },
    },
  });
  const v = t?.isActive ? t.versions[0] : null;
  return t && v ? { templateId: t.id, versionId: v.id, version: v.version, steps: v.steps } : null;
}

/**
 * Lịch sử phiên bản + bước của 1 mẫu theo TÊN (màn xem / sửa mẫu của CEO — nơi gọi kiểm quyền). OGS-429: kèm nguồn (code / màn hình), người
 * sửa, "chờ áp", bản đã lấy nội dung.
 */
export async function loadTemplateHistory(name: string) {
  await ensureProcessTemplatesSeeded();
  return db.processTemplate.findUnique({
    where: { name },
    select: {
      id: true,
      name: true,
      description: true,
      versions: {
        orderBy: { version: "desc" },
        select: {
          id: true,
          version: true,
          createdAt: true,
          loadedBy: true,
          note: true,
          source: true,
          pending: true,
          appliedFromId: true,
          editedBy: { select: { name: true } },
          steps: { orderBy: { order: "asc" }, select: STEP_SELECT },
        },
      },
    },
  });
}

// ---------- Tab Vận hành sàn ----------

export interface OpsProjectOption {
  id: string;
  label: string;
  closed: boolean;
}

export interface BrandOpsView {
  cells: ToggleCell[];
  projectId: string | null;
  suggestedProjectId: string | null;
  projects: OpsProjectOption[];
  /** PRJ đã chọn không còn dùng được (đã đóng / không còn) — có bật mà vẫn vậy thì không sinh. */
  projectProblem: "missing" | "closed" | null;
  canManage: boolean;
  canViewTemplate: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

const PROJECT_SELECT = { id: true, name: true, projectCode: true, status: true, contractStatus: true, createdAt: true, spaceId: true } as const;

/** PRJ của nhãn: dự án gắn đúng Nhãn, hoặc dự án gắn khách (chưa ghi Nhãn) — trong space Clients của khách. */
async function brandProjects(brand: { id: string; customerId: string; spaceId: string }) {
  return db.spaceProject.findMany({
    where: {
      spaceId: brand.spaceId,
      OR: [{ brandId: brand.id }, { brandId: null, crmCustomerLinks: { some: { customerId: brand.customerId } } }],
    },
    orderBy: [{ createdAt: "desc" }],
    take: 200,
    select: PROJECT_SELECT,
  });
}

/** Dữ liệu tab Vận hành sàn — nơi gọi đã kiểm được xem Nhãn (loadBrandPage). */
export async function loadBrandOpsView(session: AuthSession, brand: { id: string; customerId: string; spaceId: string }): Promise<BrandOpsView> {
  const [rows, projects, actor] = await Promise.all([
    db.brandOpsToggle.findMany({
      where: { brandId: brand.id, templateCode: ECOM_OPS_TEMPLATE_CODE },
      select: { platform: true, opsGroup: true, enabled: true, projectId: true, updatedAt: true, updatedBy: { select: { name: true } } },
      orderBy: { updatedAt: "desc" },
    }),
    brandProjects(brand),
    opsActorOf(session),
  ]);
  const projectId = rows.find((r) => r.projectId)?.projectId ?? null;
  const chosen = projectId ? projects.find((p) => p.id === projectId) : null;
  const open = projects.filter((p) => !isProjectClosed(p));
  return {
    cells: fullGrid(rows.map((r) => ({ platform: r.platform, group: r.opsGroup, enabled: r.enabled }))),
    projectId,
    suggestedProjectId: open[0]?.id ?? null,
    projects: projects.map((p) => ({ id: p.id, label: p.projectCode ? `${p.projectCode} · ${p.name}` : p.name, closed: isProjectClosed(p) })),
    projectProblem: !projectId ? "missing" : !chosen ? "missing" : isProjectClosed(chosen) ? "closed" : null,
    canManage: canManage(actor),
    canViewTemplate: actor.isAdmin || actor.isCeo,
    updatedAt: rows[0]?.updatedAt.toISOString() ?? null,
    updatedBy: rows[0]?.updatedBy?.name ?? null,
  };
}

const canManage = (a: OpsActor) => a.isAdmin || a.isManager;

/** Lưu lưới + PRJ của nhãn (nơi gọi đã kiểm quyền Manager / Admin + xem được Nhãn). PRJ phải là PRJ đang chạy của nhãn. */
export async function saveBrandOps(
  userId: string,
  brand: { id: string; customerId: string; spaceId: string },
  cells: readonly ToggleCell[],
  projectId: string | null,
): Promise<void> {
  if (projectId) {
    const p = (await brandProjects(brand)).find((x) => x.id === projectId);
    if (!p || isProjectClosed(p)) throw new ActionError(ECOM_OPS_MSG.projectInvalid);
  }
  const grid = fullGrid(cells.map((c) => ({ platform: c.platform, group: c.group, enabled: c.enabled })));
  await db.$transaction(async (tx) => {
    for (const c of grid) {
      await tx.brandOpsToggle.upsert({
        where: { brandId_templateCode_platform_opsGroup: { brandId: brand.id, templateCode: ECOM_OPS_TEMPLATE_CODE, platform: c.platform, opsGroup: c.group } },
        create: { brandId: brand.id, templateCode: ECOM_OPS_TEMPLATE_CODE, platform: c.platform, opsGroup: c.group, enabled: c.enabled, projectId, updatedById: userId },
        update: { enabled: c.enabled, projectId, updatedById: userId },
      });
    }
  });
}

// ---------- Hàm sinh ----------

/** Epic chung của PRJ (tên = tên dự án) — chưa có thì tạo (khoá theo dự án, không sinh Epic thứ hai). Việc thuộc PRJ qua Epic này. */
async function projectEpicId(project: { id: string; name: string; spaceId: string; productId: string | null }, reporterId: string | null): Promise<string> {
  const groups = async (client: Prisma.TransactionClient | typeof db) =>
    (
      await client.spaceProjectEpic.findMany({
        where: { projectId: project.id },
        orderBy: [{ sortOrder: "asc" }, { workItemId: "asc" }],
        select: { workItem: { select: { id: true, title: true } } },
      })
    ).map((r) => r.workItem);
  const first = chooseProjectDefaultEpic(await groups(db), project.name, PROJECT_GROUPS_MAX);
  if (first.kind === "existing") return first.epicId;
  const epicType = await ensureEpicType(project.spaceId);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`project-default-epic:${project.id}`}))`;
    const again = chooseProjectDefaultEpic(await groups(tx), project.name, PROJECT_GROUPS_MAX);
    if (again.kind === "existing") return again.epicId;
    const taskNumber = await nextTaskNumber(tx, project.spaceId);
    const epic = await tx.workItem.create({
      data: {
        spaceId: project.spaceId,
        typeId: epicType.id,
        title: defaultEpicTitle(project.name),
        status: "TODO",
        intake: "ACCEPTED",
        reporterId,
        productId: project.productId,
        taskNumber,
      },
      select: { id: true },
    });
    const last = await tx.spaceProjectEpic.aggregate({ where: { projectId: project.id }, _max: { sortOrder: true } });
    await tx.spaceProjectEpic.create({ data: { workItemId: epic.id, projectId: project.id, sortOrder: (last._max.sortOrder ?? -1) + 1 } });
    return epic.id;
  });
}

type PicCandidate = { id: string; locked: boolean; accountStatus: string; role: string };

const activeUser = (u: Omit<PicCandidate, "role"> | null | undefined) => (u && !u.locked && u.accountStatus !== "LOCKED" ? u.id : null);

/**
 * PIC của việc tự sinh (như Áp mẫu kiểm — assignableInSpace): người đầu tiên còn hoạt động VÀ giao việc được trong space của dự án
 * (thành viên space / ADMIN). Không ai đạt → null (vẫn sinh, để trống PIC).
 */
async function assignablePic(spaceId: string, candidates: (PicCandidate | null | undefined)[]): Promise<string | null> {
  const active = candidates.filter((c): c is PicCandidate => !!activeUser(c));
  if (active.length === 0) return null;
  const members = new Set(
    (await db.spaceMember.findMany({ where: { spaceId, userId: { in: active.map((c) => c.id) } }, select: { userId: true } })).map((m) => m.userId),
  );
  return active.find((c) => c.role === "ADMIN" || members.has(c.id))?.id ?? null;
}

const MISSING_PRJ_TYPE = "ecom_ops_missing_prj";

/** Nhắc người phụ trách nhãn (1 lần / ngày) khi nhãn bật mẫu mà PRJ trống / đã đóng. */
async function notifyMissingProject(input: { userId: string | null; brandName: string; link: string; today: Ymd }): Promise<void> {
  if (!input.userId) return;
  const since = vnInstant(input.today, 0);
  const sent = await db.notification.findFirst({ where: { userId: input.userId, type: MISSING_PRJ_TYPE, link: input.link, createdAt: { gte: since } }, select: { id: true } });
  if (sent) return;
  await createNotification({
    userId: input.userId,
    type: MISSING_PRJ_TYPE,
    group: "system",
    title: ECOM_OPS_MSG.missingProjectTitle,
    message: `Nhãn ${input.brandName} đang bật vận hành sàn nhưng chưa chọn PRJ đang chạy — việc kỳ này chưa sinh. Mở tab Vận hành sàn để chọn PRJ.`,
    link: input.link,
  });
}

/**
 * Sinh kỳ hiện tại của mẫu E-com cho mọi nhãn đang bật (hoặc 1 nhãn — `brandId`). PIC = người phụ trách nhãn → người phụ trách khách → trống
 * (người bị khoá tài khoản coi như trống). PRJ trống / đã đóng → không sinh, nhắc người phụ trách nhãn.
 */
export async function generateEcomOps(now: Date = new Date(), opts: { brandId?: string; holidays?: HolidaySet } = {}): Promise<GenerateResult> {
  const result: GenerateResult = { created: 0, skipped: 0 };
  const today = vnToday(now);
  const toggles = await db.brandOpsToggle.findMany({
    where: { templateCode: ECOM_OPS_TEMPLATE_CODE, ...(opts.brandId ? { brandId: opts.brandId } : { brandId: { in: await enabledBrandIds() } }) },
    select: { brandId: true, platform: true, opsGroup: true, enabled: true, projectId: true, updatedById: true },
  });
  if (toggles.length === 0) return result;
  const template = await loadEcomTemplate();
  if (!template) return result;
  const holidays = opts.holidays ?? (await loadHolidays(today));
  const steps: (PlanStep & OpsTemplateStep)[] = template.steps;
  const byBrand = new Map<string, typeof toggles>();
  for (const t of toggles) byBrand.set(t.brandId, [...(byBrand.get(t.brandId) ?? []), t]);

  for (const [brandId, rows] of byBrand) {
    const cells = fullGrid(rows.map((r) => ({ platform: r.platform, group: r.opsGroup, enabled: r.enabled })));
    if (!anyEnabled(cells)) continue;
    const brand = await db.customerBrand.findUnique({
      where: { id: brandId },
      select: {
        id: true,
        name: true,
        archivedAt: true,
        customerId: true,
        pic: { select: { id: true, locked: true, accountStatus: true, role: true } },
        customer: { select: { id: true, spaceId: true, owner: { select: { id: true, locked: true, accountStatus: true, role: true } } } },
      },
    });
    if (!brand || brand.archivedAt) continue;
    // Người nhận nhắc thiếu PRJ: người phụ trách nhãn → khách (chỉ cần còn hoạt động).
    const ownerId = activeUser(brand.pic) ?? activeUser(brand.customer.owner);
    const plan = planBrandOps({ brandId, steps, cells, today, holidays });
    if (plan.length === 0) continue;
    const projectId = rows.find((r) => r.projectId)?.projectId ?? null;
    const project = projectId
      ? await db.spaceProject.findUnique({ where: { id: projectId }, select: { id: true, name: true, spaceId: true, productId: true, status: true, contractStatus: true } })
      : null;
    if (!project || isProjectClosed(project)) {
      await notifyMissingProject({ userId: ownerId, brandName: brand.name, link: brandPageHref(brand.customer.spaceId, brand.customerId, brand.id, "ops"), today });
      continue;
    }
    const types = await db.workItemType.findMany({ where: { spaceId: project.spaceId }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } });
    const typeId = quickCreateTypes(types).find((t) => t.kind === "task")?.id ?? null;
    // PIC phải giao việc được trong space của dự án (như Áp mẫu); không ai đạt → để trống.
    const picId = await assignablePic(project.spaceId, [brand.pic, brand.customer.owner]);
    const reporterId = rows.find((r) => r.updatedById)?.updatedById ?? picId;
    // Kỳ đã có (lần quét trước / người khác vừa bấm) → không cần tạo Epic, không mở giao dịch.
    const existing = new Set(
      (await db.workItem.findMany({ where: { dedupeKey: { in: plan.map((p) => p.dedupeKey) } }, select: { dedupeKey: true } })).map((r) => r.dedupeKey),
    );
    const todo = plan.filter((p) => !existing.has(p.dedupeKey));
    result.skipped += plan.length - todo.length;
    if (todo.length === 0) continue;
    const parentId = await projectEpicId(project, reporterId);
    for (const item of todo) {
      const deadlineAt = dueInstant(item.dueDay, item.parent.dueTime);
      try {
        await db.$transaction((tx) =>
          insertGeneratedTask(
            tx,
            {
              spaceId: project.spaceId,
              typeId,
              title: plannedTitle(item.parent.title, item.platform, (p) => PLATFORM_TITLE[p]),
              // OGS-427: mỗi dòng mô tả (dòng nghiệm thu) 1 đoạn.
              description: linesToParagraphs(item.parent.description) || null,
              reporterId,
              assigneeId: picId,
              area: "CLIENTS",
              workspace: "client",
              brandId,
              parentId,
              productId: project.productId,
              taskGroup: item.parent.opsGroup,
              // OGS-427: việc tự sinh thuộc nguồn E-commerce (chip E-commerce ở Khách hàng → tab Công việc).
              sourceOfGrowth: GROWTH_SOURCE_LABEL.ecommerce,
              startDate: today,
              deadline: item.dueDay,
              deadlineAt,
              remindAt: null,
              remindUserIds: [],
              dedupeKey: item.dedupeKey,
            },
            {
              customerIds: [brand.customerId],
              subtasks: item.children.map((c) => ({ title: c.step.title, assigneeId: picId, deadline: c.dueDay })),
            },
          ),
        );
        result.created++;
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
        result.skipped++;
      }
    }
  }
  return result;
}

/** Nhãn có ít nhất 1 ô đang bật. */
async function enabledBrandIds(): Promise<string[]> {
  const rows = await db.brandOpsToggle.findMany({ where: { templateCode: ECOM_OPS_TEMPLATE_CODE, enabled: true }, distinct: ["brandId"], select: { brandId: true } });
  return rows.map((r) => r.brandId);
}
