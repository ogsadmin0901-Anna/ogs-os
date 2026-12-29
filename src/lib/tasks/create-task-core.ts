import "server-only";
import { Prisma, type WorkItem } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import { ActionError } from "@/lib/action-error";
import { allowedSpaceWhere, readableWorkItemWhere } from "@/lib/authz";
import { buildSpaceMembership, decideSpaceAccess, fallbackRoleKey } from "@/lib/space-decision";
import { MEMBER_ROLE_KEY, OWNER_ROLE_KEY } from "@/lib/space-permissions";
import { isSystemAdmin } from "@/lib/permissions";
import { isId } from "@/lib/ids";
import type { AuthSession } from "@/lib/require-auth";
import { parseInput } from "@/lib/validations/goal";
import { hrFinHiddenSpaceWhere, isAiCaller } from "@/lib/hr-fin/hr-fin-access";
import { isFinCreatorSpace, isFinCreatorViewer } from "@/lib/tasks/fin-creator-server";
import { ceoOpenSpaceOf, ceoOpensAreaFor } from "@/lib/tasks/ceo-creator-server";
import { invalidateCache } from "@/lib/cache";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { resolveClientsTaskTarget } from "@/lib/crm/clients-task-target-server";
import { PROJECT_NOT_IN_CLIENTS, TYPE_NOT_TASK } from "@/lib/crm/customer-task-target-model";
import { taskCode } from "@/lib/crm/customer-work-model";
import { quickCreateDescription, quickCreateTypes } from "@/lib/quick-create/quick-create-model";
import { finishWorkItemCreate, joinSpaceAsMember, planWorkItemCreate, writeWorkItem, type WorkItemCreatePlan } from "@/lib/work-item-create";
import { assignsAnyone } from "@/lib/tasks/open-assignee-model";
import { vnToday } from "@/lib/calendar-time";
import {
  REMIND_BEFORE,
  RECURRENCE_MSG,
  dedupeKey,
  normalizeRecurrence,
  recurrenceInputSchema,
  type RecurrenceRule,
  type RemindBefore,
} from "@/lib/recurrence/recurrence-model";
import { remindAtOf, saveTaskRecurrence } from "@/lib/recurrence/recurrence-server";
import { templatePeriodFor } from "@/lib/process-templates/template-dedupe-server";
import {
  finishProjectDefaultEpic,
  planProjectDefaultEpic,
  withProjectEpic,
  writeProjectDefaultEpic,
  type ProjectEpicPlan,
} from "@/lib/projects/project-default-epic";
import {
  FIN_WORK_TYPE_NAME,
  HR_WORK_TYPE_NAME,
  TASK_AREA_MSG,
  WORK_AREAS,
  AREA_SPACE_KEY,
  allowedAreas,
  homeSpaceIdOf,
  isAreaHomeSpace,
  hrFinGroupOf,
  isFinanceCreator,
  isFreshIdempotency,
  normalizeIdempotencyKey,
  pickAreaSpace,
  spaceTypeForArea,
  targetProblem,
  workspaceFor,
  withoutClientsOnlyTargets,
  IDEMPOTENCY_TTL_MS,
  type AreaActor,
  type WorkAreaValue,
  type WorkWorkspaceValue,
} from "@/lib/tasks/task-area-model";
import type { CreatedVia } from "@/lib/tasks/created-via-model";

// OGS-171 — HÀM TẠO VIỆC LÕI dùng chung: form Tạo nhanh (quick-create.ts), tạo việc từ hồ sơ khách (customer-task-server.ts), API
// /api/v1/tasks. Một chỗ kiểm: quyền Không gian theo vai trò, chuỗi Khách → Nhãn, space thật theo Không gian, workspace, dự án (Epic
// chung — OGS-163), dịch vụ, team, riêng tư (Mức bảo mật), khoá chống trùng (Idempotency-Key, 24 giờ / người).
// Tách 3 bước như work-item-create.ts để nơi gọi ghi thêm dữ liệu cùng giao dịch (follow up của tương tác khách):
//   planTaskCore (chỉ đọc) → writeTaskCore(tx) → finishTaskCore. createTaskCore = cả 3 + khoá chống trùng.
// Luật thuần: task-area-model.ts. Server-only, KHÔNG "use server".

type Tx = Prisma.TransactionClient;

const id = z.string().min(1).max(64);
const idList = z.array(z.string().max(64)).max(60);

export const taskCoreSchema = z.strictObject({
  area: z.enum(WORK_AREAS),
  /** Space thật: Clients lấy theo khách (gửi kèm thì phải khớp); Finance / People / Nội bộ: tự chọn khi chỉ có 1. */
  spaceId: id.optional(),
  typeId: id.optional(),
  title: z.string().trim().min(1, "nhập tên việc"),
  description: z.string().max(1_000_000).optional(),
  customerId: id.optional(),
  brandId: id.optional(),
  projectId: id.optional(),
  /** Chỉ cho API cũ (OGS-163) — phải là nhóm của dự án. */
  epicId: id.optional(),
  /**
   * OGS-369: việc cha (Epic) cùng space khi KHÔNG gắn dự án — form chung mở từ Lộ trình (thêm việc dưới 1 Epic), áp mẫu (Epic chung đã
   * có). Có dự án thì nhóm của dự án thắng. planWorkItemCreate kiểm cùng space + xem được.
   */
  parentId: id.optional(),
  /** OGS-369: sản phẩm (áp mẫu: sản phẩm của dự án) — khi không gắn dự án qua projectId. */
  productId: id.optional(),
  /** Deal của khách (API cũ của Tạo nhanh) → liên kết "liên quan". */
  dealId: id.optional(),
  serviceId: id.optional(),
  assigneeId: id.optional(),
  collaboratorIds: idList.optional(),
  freelancerIds: idList.optional(),
  reviewerId: id.optional(),
  remindUserIds: idList.optional(),
  remindAt: z.string().max(40).optional(),
  inputLinks: z.array(z.string().max(2000)).max(40).optional(),
  resultLinks: z.array(z.string().max(2000)).max(40).optional(),
  blockedReason: z.string().max(2000).optional(),
  status: z.string().max(20).optional(),
  priority: z.string().max(20).optional(),
  estimate: z.number().optional(),
  sprintId: id.optional(),
  /** Ngày làm "YYYY-MM-DD" (ô "Ngày làm" của Tạo nhanh). */
  startDate: z.string().max(10).optional(),
  /** Hạn ngày "YYYY-MM-DD" hoặc hạn ngày giờ ISO. */
  deadline: z.string().max(10).optional(),
  deadlineAt: z.string().max(40).optional(),
  startAt: z.string().max(40).optional(),
  sourceOfGrowth: z.string().trim().max(200).optional(),
  group: z.string().trim().max(200).optional(),
  teamId: id.optional(),
  isPrivate: z.boolean().optional(),
  /** OGS-215 — khối "Lặp lại & nhắc việc" (W04): quy tắc lặp (Không lặp lại = bỏ trống / kind "none"). */
  recurrence: recurrenceInputSchema.optional(),
  /** OGS-215 — Nhắc trước so với hạn (Không nhắc / 15 phút / 1 giờ / 1 ngày / 3 ngày). Ô "Nhắc lúc" chọn tay thì thắng. */
  remindBefore: z.enum(REMIND_BEFORE).optional(),
  /**
   * OGS-215 — việc tạo từ mẫu (Mã mẫu, vd "ECOM_OPS.daily") + sàn: có đủ Nhãn + Mã mẫu → khoá chống trùng "Nhãn|Sàn|Mã mẫu|Kỳ"; đã có
   * việc cùng kỳ → báo "Đã có việc này trong kỳ" kèm mã + link việc có sẵn. Việc tạo tay tự do không có khoá.
   */
  templateCode: z.string().trim().min(1).max(100).regex(/^[^|]+$/).optional(),
  platform: z.enum(["shopee", "tiktok"]).optional(),
});
export type TaskCoreInput = z.input<typeof taskCoreSchema>;

export const SPRINT_CLOSED = "Sprint này đã kết thúc — chọn sprint khác hoặc để trống";
export const TYPE_DENIED = "Space này không có loại User Story / Task — chọn space khác";
export const PROJECT_NOT_FOUND = "Dự án không tồn tại hoặc bạn không xem được";
export const PROJECT_SPACE_MISMATCH = "Dự án không thuộc space đã chọn";
export const PROJECT_NOT_LINKED = "Dự án chưa gắn khách này — gắn dự án trước rồi tạo task";
export const DEAL_NOT_OF_CUSTOMER = "Deal không thuộc khách đã chọn";
export const INVALID_TIME = "Thời điểm không hợp lệ";

// ---------- Người gọi: vai trò → Không gian ----------

/** Vai trò toàn app của người gọi (để quyết Không gian). */
export async function loadAreaActor(session: AuthSession): Promise<AreaActor> {
  const rows = await db.userRoleAssignment.findMany({ where: { userId: session.user.id }, select: { role: { select: { key: true, isAdmin: true } } } });
  return { isAdmin: isSystemAdmin(session) || rows.some((r) => r.role.isAdmin), roleKeys: rows.map((r) => r.role.key) };
}

// ---------- Space theo Không gian ----------

const ROLE_SELECT = { id: true, key: true, name: true, permissions: true } as const;

export interface AreaSpace {
  id: string;
  name: string;
  key: string;
  type: string;
  types: { id: string; name: string }[];
}

/**
 * Space người gọi tạo được việc cho 1 Không gian: Clients → space CRM; Finance / People → space HR_FIN; Nội bộ (OS) → space SCRUM mà người
 * gọi là THÀNH VIÊN (cả Admin). OGS-243: thêm space có mã riêng của Không gian (Clients → CRM, Finance → FIN, People → PEP, OS → OGS) dù
 * khác loại space — hộp Tạo việc chỉ đưa space đó (formAreaSpaces), API / đường tạo cũ vẫn nhận các space khác. CRM / HR_FIN: Admin hệ thống thấy mọi space (như Tạo nhanh). Bỏ space bị chặn (OGS-146) và HR_FIN với
 * agent (OGS-148). Quyết định quyền tạo bằng hàm thuần (1 truy vấn cho cả danh sách).
 * OGS-235: Finance + người có nhóm Tài chính (Finance / Tài chính & Nhân sự, không CEO / Admin, không phải agent) → mọi space HR & FIN, không
 * cần là thành viên (chỉ mở quyền TẠO — xem / sửa chỉ việc mình tạo: fin-creator-model.ts). People giữ luật thành viên. Space Finance (FIN,
 * loại CRM — OGS-243) không thuộc ngoại lệ này: phải có quyền tạo theo thành viên như mọi space, để hộp Tạo việc không đưa space sẽ bị chặn lúc Lưu.
 * OGS-330: vai CEO (V6.3) — Khách hàng / Tài chính / Nhân sự: thêm space riêng của Không gian (CRM / FIN / PEP) dù không là thành viên, như
 * Admin (ceoOpensAreaFor); space khác vẫn theo thành viên. `actor` = vai trò đã nạp (thiếu → tự nạp).
 */
export async function listAreaSpaces(session: AuthSession, area: WorkAreaValue, actor?: AreaActor): Promise<AreaSpace[]> {
  const userId = session.user.id;
  const isAdmin = isSystemAdmin(session);
  const type = spaceTypeForArea(area);
  const finCreator = area === "FINANCE" && isFinCreatorViewer(session);
  const homeKey = AREA_SPACE_KEY[area];
  const ceoOpen = !isAdmin && !finCreator && !!homeKey && ceoOpensAreaFor(session, actor ?? (await loadAreaActor(session)), area);
  // OGS-355: General như OS — chỉ space mình là thành viên (cả Admin).
  const memberOnly = area === "INTERNAL" || area === "GENERAL" || (!isAdmin && !finCreator && !ceoOpen);
  const spaces = await db.space.findMany({
    where: {
      AND: [
        homeKey ? { OR: [{ type }, { key: { equals: homeKey, mode: "insensitive" as const } }] } : { type },
        memberOnly
          ? { members: { some: { userId } } }
          : // finCreator chỉ bỏ kiểm thành viên ở space HR & FIN; space khác (vd Finance — FIN, loại CRM) vẫn phải là thành viên.
            finCreator
            ? { OR: [{ type: "HR_FIN" }, { members: { some: { userId } } }] }
            : // OGS-330: CEO chỉ bỏ kiểm thành viên ở space riêng của Không gian.
              ceoOpen
              ? { OR: [{ key: { equals: homeKey, mode: "insensitive" as const } }, { members: { some: { userId } } }] }
              : {},
        allowedSpaceWhere(session),
        // finCreator / CEO đã loại agent / MCP — lớp ẩn HR & FIN chỉ còn chặn người không là thành viên.
        finCreator || ceoOpen ? {} : hrFinHiddenSpaceWhere(session),
      ],
    },
    select: {
      id: true,
      name: true,
      key: true,
      type: true,
      workItemTypes: { select: { id: true, name: true }, orderBy: { sortOrder: "asc" } },
      members: { where: { userId }, select: { role: true, spaceRole: { select: ROLE_SELECT } } },
      spaceRoles: { where: { key: { in: [OWNER_ROLE_KEY, MEMBER_ROLE_KEY] } }, select: ROLE_SELECT },
    },
    orderBy: { name: "asc" },
  });
  return spaces
    .filter((s) => {
      const member = s.members[0];
      const role = member ? (member.spaceRole ?? s.spaceRoles.find((r) => r.key === fallbackRoleKey(member.role)) ?? null) : null;
      const membership = member ? buildSpaceMembership(member.role, s.type, role) : null;
      return (
        (finCreator && s.type === "HR_FIN") ||
        (ceoOpen && isAreaHomeSpace(area, s.key)) ||
        decideSpaceAccess({ userId, spaceId: s.id, isAdmin, membership }, "create")
      );
    })
    .map((s) => ({ id: s.id, name: s.name, key: s.key, type: s.type, types: s.workItemTypes }));
}

/** Việc Finance / People lưu ở space HR & FIN (loại "Việc HR" / "Việc FIN", nhóm HR / FIN); People ở space People (OGS-243) → như OS. */
const hrFinStyle = (area: WorkAreaValue, spaceType: string) => (area === "FINANCE" || area === "PEOPLE") && spaceType === "HR_FIN";

/** Loại việc mặc định của space theo Không gian (không gửi typeId). */
function defaultTypeId(area: WorkAreaValue, spaceType: string, types: readonly { id: string; name: string }[]): string | null {
  if (hrFinStyle(area, spaceType)) {
    const name = area === "PEOPLE" ? HR_WORK_TYPE_NAME : FIN_WORK_TYPE_NAME;
    return types.find((t) => t.name === name)?.id ?? types[0]?.id ?? null;
  }
  const picked = quickCreateTypes(types);
  return (picked.find((t) => t.kind === "task") ?? picked[0])?.id ?? null;
}

/** Loại gửi lên phải là loại tạo được của space (User Story / Task; space HR & FIN: mọi loại của space). */
function typeAllowed(area: WorkAreaValue, spaceType: string, typeId: string, types: readonly { id: string; name: string }[]): boolean {
  if (hrFinStyle(area, spaceType)) return types.some((t) => t.id === typeId);
  const picked = quickCreateTypes(types);
  if (area === "CLIENTS") return picked.some((t) => t.id === typeId && t.kind === "task");
  return picked.some((t) => t.id === typeId);
}

function parseInstant(raw: string | undefined): Date | undefined {
  if (!raw) return undefined;
  const at = new Date(raw);
  if (Number.isNaN(at.getTime())) throw new ActionError(INVALID_TIME);
  return at;
}

// ---------- Kiểm các đích ----------

/** Nhãn + khách của nhãn (null = không có). */
async function loadBrand(brandId: string | null | undefined) {
  if (!brandId) return undefined;
  if (!isId(brandId)) return null;
  const row = await db.customerBrand.findUnique({ where: { id: brandId }, select: { customerId: true, archivedAt: true } });
  return row ? { customerId: row.customerId, archived: !!row.archivedAt } : null;
}

/**
 * OGS-369 v3: khách người tạo XEM được (customerViewWhere — OGS-174, cùng luật mở hồ sơ khách); null = không có / không xem được. Việc
 * Không gian khác Khách hàng gắn khách chỉ cần quyền xem khách, không cần quyền tạo việc ở space Clients của khách.
 */
async function findViewableCustomer(session: AuthSession, customerId: string | null): Promise<{ id: string; spaceId: string } | null> {
  if (!isId(customerId)) return null;
  return db.crmCustomer.findFirst({ where: { AND: [{ id: customerId }, customerViewWhere(session.user.workScope)] }, select: { id: true, spaceId: true } });
}

/** Dịch vụ (Service Category còn dùng). Việc Clients: dịch vụ phải thuộc space Clients của việc. */
export async function assertService(serviceId: string | null | undefined, clientsSpaceId: string | null): Promise<string | null> {
  if (!serviceId) return null;
  const row = isId(serviceId) ? await db.crmServiceCategory.findUnique({ where: { id: serviceId }, select: { id: true, active: true, spaceId: true } }) : null;
  if (!row || !row.active || (clientsSpaceId && row.spaceId !== clientsSpaceId)) throw new ActionError(TASK_AREA_MSG.serviceNotFound);
  return row.id;
}

/** Team (phòng ban trên sơ đồ tổ chức, còn hoạt động). */
export async function assertTeam(teamId: string | null | undefined): Promise<string | null> {
  if (!teamId) return null;
  const row = isId(teamId) ? await db.hrDepartment.findUnique({ where: { id: teamId }, select: { id: true, isActive: true } }) : null;
  if (!row || !row.isActive) throw new ActionError(TASK_AREA_MSG.teamNotFound);
  return row.id;
}

/**
 * Dự án của khách nằm ngoài space đích (việc Không gian khác Khách hàng): dự án ở space Clients (mã CRM) hoặc đã gắn khách. Không có /
 * cùng space đích → false (resolveProject kiểm như cũ).
 */
async function isForeignClientProject(projectId: string, spaceId: string): Promise<boolean> {
  if (!isId(projectId)) return false;
  const row = await db.spaceProject.findUnique({
    where: { id: projectId },
    select: { spaceId: true, space: { select: { key: true } }, crmCustomerLinks: { select: { customerId: true }, take: 1 } },
  });
  if (!row || row.spaceId === spaceId) return false;
  return isAreaHomeSpace("CLIENTS", row.space.key) || row.crmCustomerLinks.length > 0;
}

/** Dự án người gọi xem được (đúng space). Clients: phải đã gắn khách. */
async function resolveProject(session: AuthSession, area: WorkAreaValue, spaceId: string, projectId: string, customerId: string | null) {
  if (!isId(projectId)) throw new ActionError(PROJECT_NOT_FOUND);
  const project = await db.spaceProject.findFirst({
    where: { AND: [await readableProjectWhere(session), { id: projectId }] },
    select: { id: true, name: true, spaceId: true, productId: true },
  });
  if (!project) throw new ActionError(PROJECT_NOT_FOUND);
  if (project.spaceId !== spaceId) throw new ActionError(area === "CLIENTS" ? PROJECT_NOT_IN_CLIENTS : PROJECT_SPACE_MISMATCH);
  if (customerId) {
    const linked = await db.crmCustomerProject.findUnique({
      where: { customerId_projectId: { customerId, projectId: project.id } },
      select: { projectId: true },
    });
    if (!linked) throw new ActionError(PROJECT_NOT_LINKED);
  }
  return project;
}

// ---------- Bước 1: kiểm (chỉ đọc) ----------

export interface TaskCorePlan {
  readonly work: WorkItemCreatePlan;
  readonly group: ProjectEpicPlan | null;
  readonly customerId: string | null;
  readonly dealId: string | null;
  readonly userId: string;
  /** OGS-215 — quy tắc lặp của việc gốc (null = không lặp) + Nhắc trước (lưu cùng quy tắc để việc sinh ra cũng được nhắc). */
  readonly recurrence?: RecurrenceRule | null;
  readonly remindBefore?: RemindBefore;
  /** OGS-330: CEO tạo việc ở space riêng của Không gian mình chưa là thành viên → thêm làm Thành viên space (cùng giao dịch). */
  readonly joinSpaceId?: string | null;
}

export interface TaskCorePlanOptions {
  /** Nơi gọi đã nạp khách + kiểm quyền xem khách (hồ sơ khách) — bỏ qua bước tìm khách. */
  customer?: { id: string; spaceId: string };
  /** Task follow up của tương tác: bắt PIC + Hạn. */
  requireAssignee?: string;
  requireDeadline?: string;
  /** OGS-369: form Tạo việc chung bắt Nhãn khi Không gian = Khách hàng (mapping 6.3); API / đường tạo cũ giữ luật OGS-354 (Nhãn tuỳ chọn). */
  requireBrand?: boolean;
  /** OGS-369: nguồn tạo do nơi gọi quyết (API v1 → agent); không gửi → theo ngữ cảnh lần gọi (planWorkItemCreate). */
  createdVia?: CreatedVia;
}

export async function planTaskCore(session: AuthSession, raw: unknown, opts: TaskCorePlanOptions = {}): Promise<TaskCorePlan> {
  // OGS-369 (AC2, sửa v3): Không gian khác Khách hàng → bỏ Dịch vụ / Deal gửi kèm (không báo lỗi); Khách + Nhãn giữ và được kiểm dưới.
  const input = withoutClientsOnlyTargets(parseInput(taskCoreSchema, raw));
  const area = input.area;
  if (opts.requireAssignee && !input.assigneeId) throw new ActionError(opts.requireAssignee);
  if (opts.requireDeadline && !input.deadlineAt && !input.deadline) throw new ActionError(opts.requireDeadline);

  // Quyền Không gian theo vai trò — máy chủ kiểm cả khi gọi API thẳng (AC6).
  const actor = await loadAreaActor(session);
  if (!allowedAreas(actor).includes(area)) throw new ActionError(TASK_AREA_MSG.areaDenied);

  // Chuỗi Khách → Nhãn (AC1, mục 9).
  const customerId = opts.customer?.id ?? input.customerId ?? null;
  const brand = await loadBrand(input.brandId);
  // OGS-354: Nhãn không bắt buộc khi tạo tay; việc tạo từ mẫu (Mã mẫu) vẫn bắt Nhãn.
  const problem = targetProblem({ area, customerId, brandId: input.brandId, brand: brand ?? null, requireBrand: !!input.templateCode || !!opts.requireBrand });
  if (problem) throw new ActionError(problem);

  // Space thật theo Không gian.
  let spaceId: string;
  let types: { id: string; name: string }[];
  let spaceKey: string;
  let spaceType = "CRM";
  let ceoSpace: Awaited<ReturnType<typeof ceoOpenSpaceOf>> = null;
  if (area === "CLIENTS") {
    // OGS-174: chỉ khách người tạo mở được hồ sơ (khách team khác → như không có).
    const customer = opts.customer ?? (await findViewableCustomer(session, customerId));
    if (!customer) throw new ActionError(TASK_AREA_MSG.customerNotFound);
    // OGS-330: CEO — space Clients riêng (CRM) không cần quyền tạo theo thành viên.
    ceoSpace = ceoOpensAreaFor(session, actor, area) ? await ceoOpenSpaceOf(session, customer.spaceId) : null;
    // Space Clients của khách: là CRM, có loại Task, người gọi có quyền tạo việc (OGS-150).
    await resolveClientsTaskTarget(session, customer, ceoSpace ? { canCreate: true } : undefined);
    if (input.spaceId && input.spaceId !== customer.spaceId) throw new ActionError(TASK_AREA_MSG.spaceNotInArea);
    const space = await db.space.findUnique({
      where: { id: customer.spaceId },
      select: { id: true, key: true, workItemTypes: { select: { id: true, name: true }, orderBy: { sortOrder: "asc" } } },
    });
    if (!space) throw new ActionError(TASK_AREA_MSG.customerNotFound);
    ({ id: spaceId, workItemTypes: types, key: spaceKey } = space);
  } else {
    // OGS-369 v3 (AC11, AC12): việc Tài chính / Nhân sự / OS gắn khách (mở form từ ngữ cảnh 1 khách) → khách phải xem được; space vẫn
    // theo Không gian như việc không gắn khách.
    if (customerId && !opts.customer && !(await findViewableCustomer(session, customerId))) throw new ActionError(TASK_AREA_MSG.customerNotFound);
    const spaces = await listAreaSpaces(session, area, actor);
    const pick = pickAreaSpace(area, spaces.map((s) => s.id), input.spaceId, homeSpaceIdOf(area, spaces));
    if ("error" in pick) throw new ActionError(pick.error);
    const space = spaces.find((s) => s.id === pick.spaceId)!;
    ({ id: spaceId, types, key: spaceKey, type: spaceType } = space);
    // OGS-330: CEO tạo ở space riêng của Không gian (CRM / FIN / PEP).
    if (ceoOpensAreaFor(session, actor, area) && isAreaHomeSpace(area, spaceKey)) ceoSpace = await ceoOpenSpaceOf(session, spaceId);
  }

  // Loại việc.
  let typeId: string | null;
  if (input.typeId) {
    if (!typeAllowed(area, spaceType, input.typeId, types)) throw new ActionError(area === "CLIENTS" ? TYPE_NOT_TASK : TYPE_DENIED);
    typeId = input.typeId;
  } else typeId = defaultTypeId(area, spaceType, types);
  if (!typeId) throw new ActionError(TYPE_DENIED);

  // Sprint đã kết thúc (ô chọn không có, nhưng gọi thẳng được). Sprint khác space do planWorkItemCreate chặn.
  if (input.sprintId) {
    const sprint = await db.sprint.findFirst({ where: { id: input.sprintId, spaceId }, select: { status: true } });
    if (sprint?.status === "COMPLETED") throw new ActionError(SPRINT_CLOSED);
  }

  // Deal của khách (API cũ của Tạo nhanh).
  let dealId: string | null = null;
  if (input.dealId) {
    if (area !== "CLIENTS" || !customerId) throw new ActionError(TASK_AREA_MSG.customerOnlyClients);
    const deal = isId(input.dealId)
      ? await db.workItem.findFirst({
          where: { AND: [readableWorkItemWhere(session), { id: input.dealId, spaceId, workItemType: { name: "Deal" }, customerId }] },
          select: { id: true },
        })
      : null;
    if (!deal) throw new ActionError(DEAL_NOT_OF_CUSTOMER);
    dealId = deal.id;
  }

  // OGS-369 (AC2): dự án của khách (space Clients) gửi kèm việc Không gian khác → bỏ, như Khách / Nhãn.
  const projectId = input.projectId && (area === "CLIENTS" || !(await isForeignClientProject(input.projectId, spaceId))) ? input.projectId : null;
  const project = projectId ? await resolveProject(session, area, spaceId, projectId, area === "CLIENTS" ? customerId : null) : null;
  const group = project ? await planProjectDefaultEpic(session, project, input.epicId) : null;
  const [serviceId, teamId] = await Promise.all([
    assertService(input.serviceId, area === "CLIENTS" ? spaceId : null),
    assertTeam(input.teamId),
  ]);
  const startAt = parseInstant(input.startAt);
  const deadlineAt = parseInstant(input.deadlineAt);

  // OGS-215 — lặp lại + nhắc trước + khoá chống trùng của việc tạo từ mẫu.
  const startDay = input.startDate || input.deadline || vnToday();
  const normalized = normalizeRecurrence(input.recurrence, startDay);
  if (!normalized.ok) throw new ActionError(normalized.error);
  const remindBefore: RemindBefore = input.remindBefore ?? "none";
  const remindAuto =
    !input.remindAt && remindBefore !== "none"
      ? remindAtOf(remindBefore, { deadlineAt: deadlineAt ?? null, deadline: input.deadline || null, startDate: input.startDate || null })
      : null;
  const templateKey =
    input.templateCode && area === "CLIENTS" && input.brandId
      ? dedupeKey({
          brandId: input.brandId,
          platform: input.platform ?? null,
          code: input.templateCode,
          period: await templatePeriodFor(input.templateCode, input.startDate || vnToday()),
        })
      : null;

  // Nhóm HR / FIN chỉ có nghĩa ở space HR & FIN (việc Nhân sự ở space People không gắn nhóm — OGS-243).
  const opsGroup = spaceType === "HR_FIN" ? hrFinGroupOf(area) : null;
  // OGS-235: việc Finance của người có nhóm Tài chính ở space HR & FIN mình không là thành viên → planWorkItemCreate dùng luật người tạo.
  const finCreator = area === "FINANCE" && (await isFinCreatorSpace(session, spaceId));
  const work = await planWorkItemCreate(session, {
    spaceId,
    typeId,
    title: input.title,
    description: quickCreateDescription(input.description),
    assigneeId: input.assigneeId,
    sprintId: input.sprintId,
    startDate: input.startDate || undefined,
    parentId: group?.epicId ?? (group ? undefined : input.parentId),
    productId: project?.productId ?? input.productId ?? undefined,
    status: input.status,
    priority: input.priority,
    deadline: input.deadline || undefined,
    deadlineAt,
    estimate: input.estimate,
    collaboratorIds: input.collaboratorIds,
    freelancerIds: input.freelancerIds,
    reviewerId: input.reviewerId,
    inputLinks: input.inputLinks,
    resultLinks: input.resultLinks,
    blockedReason: input.blockedReason,
    remindUserIds: remindAuto && !input.remindUserIds?.length ? [input.assigneeId || session.user.id] : input.remindUserIds,
    remindAt: input.remindAt || remindAuto?.toISOString() || undefined,
    // OGS-175 / OGS-181: Riêng tư = cột is_private (chỉ người tạo thấy), không phải Mức bảo mật — planWorkItemCreate kiểm luật ghi.
    isPrivate: input.isPrivate,
    ...(opsGroup ? { opsGroup } : {}),
  }, {
    finCreator,
    ceoOpen: ceoSpace !== null,
    // OGS-375: CEO / Quản lý (mgr) giao được cho người chưa ở space (planWorkItemCreate kiểm lại vai).
    openAssignee: !isAiCaller() && assignsAnyone(actor),
    ...(opts.createdVia ? { createdVia: opts.createdVia } : {}),
  });

  const workspace: WorkWorkspaceValue = workspaceFor(area, { spaceKey, financeCreator: isFinanceCreator(actor) });
  return {
    work: {
      ...work,
      data: {
        ...work.data,
        area,
        workspace,
        // OGS-369 v3: Nhãn giữ ở mọi Không gian (targetProblem đã kiểm thuộc khách, chưa ẩn).
        brandId: input.brandId ?? null,
        serviceId,
        startAt: startAt ?? null,
        sourceOfGrowth: input.sourceOfGrowth || null,
        taskGroup: input.group || null,
        teamId,
        ...(templateKey ? { dedupeKey: templateKey } : {}),
      },
    },
    group,
    // OGS-369 v3: gắn khách (crm_customer_work_item) ở mọi Không gian → việc hiện ở tab Công việc của khách theo quyền xem việc.
    customerId,
    dealId,
    userId: session.user.id,
    recurrence: normalized.rule,
    remindBefore,
    joinSpaceId: ceoSpace && !ceoSpace.member ? spaceId : null,
  };
}

// ---------- Bước 1 (việc hệ thống tự sinh) ----------

/** Việc hệ thống tự sinh theo luật nghiệp vụ (vd "Soạn phụ lục" khi khách xác nhận báo giá — OGS-176). */
export interface AutoTaskInput {
  spaceId: string;
  typeId: string | null;
  title: string;
  description: string;
  area: WorkAreaValue;
  workspace: WorkWorkspaceValue;
  customerId: string | null;
  brandId: string | null;
  opsGroup: "HR" | "FIN" | null;
  /** Hạn ngày "YYYY-MM-DD". */
  deadline: string | null;
  docUrl: string | null;
  /**
   * Người làm do luật nghiệp vụ chọn (vd Finance cho việc Soạn phụ lục — OGS-218); null = chưa giao ai. Nơi gọi tự chọn người thật (không
   * bot, chưa khoá) — KHÔNG kiểm thành viên space ở đây, không tự thêm vào space.
   */
  assigneeId?: string | null;
}

/**
 * Kế hoạch tạo việc hệ thống tự sinh — KHÔNG kiểm quyền Không gian / thành viên space của người gọi (luật nghiệp vụ đã quyết việc phải có,
 * vd Quản lý lưu xác nhận báo giá sinh việc FIN dù không ở space HR & FIN). Chỉ dùng cho việc do hệ thống sinh, nơi gọi đã kiểm quyền thao
 * tác gốc. Người tạo = người gọi, người làm = `assigneeId` (không có → chưa giao ai), trạng thái Cần làm. Ghi bằng writeTaskCore trong giao dịch của nơi gọi, xong gọi finishTaskCore.
 */
export function planAutoTaskCore(session: AuthSession, input: AutoTaskInput): TaskCorePlan {
  const description = quickCreateDescription(input.description) ?? null;
  return {
    work: {
      session,
      spaceId: input.spaceId,
      title: input.title,
      typeName: null,
      description,
      isDeal: false,
      data: {
        title: input.title,
        spaceId: input.spaceId,
        reporterId: session.user.id,
        intake: "ACCEPTED",
        description,
        typeId: input.typeId,
        status: "TODO",
        priority: "MEDIUM",
        deadline: input.deadline ? new Date(`${input.deadline}T00:00:00Z`) : null,
        area: input.area,
        workspace: input.workspace,
        brandId: input.brandId,
        assigneeId: input.assigneeId ?? null,
        ...(input.opsGroup ? { opsGroup: input.opsGroup } : {}),
        ...(input.docUrl ? { docUrl: input.docUrl } : {}),
      },
    },
    group: null,
    customerId: input.customerId,
    dealId: null,
    userId: session.user.id,
  };
}

// ---------- Bước 2: ghi (trong giao dịch của nơi gọi) ----------

export type TaskCoreWritten = WorkItem & { readonly newProjectEpic?: WorkItem | null };

export async function writeTaskCore(tx: Tx, plan: TaskCorePlan): Promise<TaskCoreWritten> {
  if (plan.joinSpaceId) await joinSpaceAsMember(tx, plan.joinSpaceId, plan.userId);
  const epic = plan.group ? await writeProjectDefaultEpic(tx, plan.group) : null;
  const work = epic && !plan.group?.epicId ? withProjectEpic(plan.work, epic.epicId) : plan.work;
  const item = await writeWorkItem(tx, work);
  // OGS-215: việc gốc có lặp → lưu quy tắc + khoá kỳ của chính nó (hàm sinh không ra thêm việc cùng kỳ).
  if (plan.recurrence) await saveTaskRecurrence(tx, item, plan.recurrence, plan.remindBefore ?? "none");
  if (plan.customerId) {
    await tx.crmCustomerWorkItem.create({ data: { customerId: plan.customerId, workItemId: item.id, createdById: plan.userId } });
  }
  if (plan.dealId) await tx.workItemLink.create({ data: { sourceId: item.id, linkType: "RELATES_TO", targetWorkItemId: plan.dealId } });
  return Object.assign(item, { newProjectEpic: epic?.created ?? null });
}

// ---------- Bước 3: sau giao dịch ----------

export interface CreatedTask {
  id: string;
  code: string;
  spaceId: string;
  area: WorkAreaValue;
  workspace: WorkWorkspaceValue;
  /** true = trả lại việc đã tạo bằng cùng khoá chống trùng (không tạo mới). */
  reused: boolean;
}

export async function finishTaskCore(
  plan: TaskCorePlan,
  item: TaskCoreWritten,
  /** OGS-370: đợt giao đồng loạt — xem finishWorkItemCreate. */
  opts: { ruleNotified?: Set<string> } = {},
): Promise<CreatedTask> {
  if (plan.joinSpaceId) await invalidateCache(`spaceMembers:${plan.joinSpaceId}`);
  if (plan.group) await finishProjectDefaultEpic(plan.group, item.newProjectEpic ?? null);
  await finishWorkItemCreate(plan.work, item, opts);
  const space = await db.space.findUnique({ where: { id: plan.work.spaceId }, select: { key: true } });
  return {
    id: item.id,
    // Mã chính TASK-#### (OGS-35); DB chưa đánh số → mã cũ KEY-n.
    code: item.taskCode ?? taskCode(space?.key, item.taskNumber),
    spaceId: plan.work.spaceId,
    area: plan.work.data.area as WorkAreaValue,
    workspace: plan.work.data.workspace as WorkWorkspaceValue,
    reused: false,
  };
}

// ---------- Khoá chống trùng ----------

/** Việc đã tạo bằng (người, khoá) trong 24 giờ; không có → null. OGS-369: áp mẫu dùng chung (khoá chống trùng của mọi điểm tạo việc). */
export async function findIdempotentTask(userId: string, key: string): Promise<CreatedTask | null> {
  const row = await db.idempotencyKey.findUnique({
    where: { userId_key: { userId, key } },
    select: {
      createdAt: true,
      workItem: { select: { id: true, taskCode: true, taskNumber: true, spaceId: true, area: true, workspace: true, space: { select: { key: true } } } },
    },
  });
  const item = row?.workItem;
  if (!row || !item || !isFreshIdempotency(row.createdAt, new Date())) return null;
  return {
    id: item.id,
    code: item.taskCode ?? taskCode(item.space?.key, item.taskNumber),
    spaceId: item.spaceId ?? "",
    area: (item.area ?? "INTERNAL") as WorkAreaValue,
    workspace: (item.workspace ?? "business") as WorkWorkspaceValue,
    reused: true,
  };
}

/**
 * Giữ khoá trong giao dịch tạo việc: bỏ khoá cũ quá 24 giờ / khoá có việc đã bị xoá của người này, rồi chèn khoá. Lần bấm thứ 2 cùng lúc
 * chờ giao dịch đầu xong rồi lỗi trùng khoá (P2002) → nơi gọi đọc lại việc đã tạo.
 */
export async function claimIdempotencyKey(tx: Tx, userId: string, key: string): Promise<void> {
  const cutoff = new Date(Date.now() - IDEMPOTENCY_TTL_MS);
  // OGS-370: khoá của đợt giao (batchId, không có workItemId) còn hạn không bị coi là khoá treo.
  await tx.idempotencyKey.deleteMany({ where: { userId, OR: [{ createdAt: { lt: cutoff } }, { key, workItemId: null, batchId: null }] } });
  await tx.idempotencyKey.create({ data: { userId, key } });
}

export const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

/** Lỗi trùng do khoá chống trùng theo kỳ (work_item.dedupe_key) — không phải khoá khác (mã việc, Idempotency-Key). */
function isDedupeConflict(err: unknown): boolean {
  if (!isUniqueViolation(err)) return false;
  const target = (err as Prisma.PrismaClientKnownRequestError).meta?.target;
  const parts = Array.isArray(target) ? target.map(String) : typeof target === "string" ? [target] : [];
  return parts.some((p) => /dedupe/i.test(p));
}

/**
 * OGS-215 — tạo tay trùng khoá: "Đã có việc này trong kỳ — TASK-0123 (/spaces/…/work-items/…)" (mã + link việc có sẵn). Không đọc được việc
 * có sẵn (không có quyền xem) → chỉ câu báo.
 */
export async function duplicateInPeriodError(session: AuthSession, key: string): Promise<ActionError> {
  const row = await db.workItem.findFirst({
    where: { AND: [readableWorkItemWhere(session), { dedupeKey: key }] },
    select: { id: true, spaceId: true, taskCode: true, taskNumber: true, space: { select: { key: true } } },
  });
  if (!row) return new ActionError(RECURRENCE_MSG.duplicateInPeriod);
  const code = row.taskCode ?? taskCode(row.space?.key, row.taskNumber);
  return new ActionError(`${RECURRENCE_MSG.duplicateInPeriod} — ${code} (/spaces/${row.spaceId}/work-items/${row.id})`);
}

/**
 * Tạo 1 việc qua hàm lõi. `idempotencyKey` (header Idempotency-Key / form gửi kèm): cùng người + cùng khoá trong 24 giờ → trả lại đúng
 * việc đã tạo (`reused: true`), không tạo mới (AC4).
 */
export async function createTaskCore(
  session: AuthSession,
  input: unknown,
  opts: { idempotencyKey?: unknown } & Pick<TaskCorePlanOptions, "requireBrand" | "createdVia"> = {},
): Promise<CreatedTask> {
  const key = normalizeIdempotencyKey(opts.idempotencyKey);
  if (key === "invalid") throw new ActionError(TASK_AREA_MSG.idempotencyInvalid);
  const userId = session.user.id;
  if (key) {
    const prior = await findIdempotentTask(userId, key);
    if (prior) return prior;
  }
  const plan = await planTaskCore(session, input, { requireBrand: opts.requireBrand, createdVia: opts.createdVia });
  let item: TaskCoreWritten;
  try {
    item = await db.$transaction(async (tx) => {
      if (key) await claimIdempotencyKey(tx, userId, key);
      const written = await writeTaskCore(tx, plan);
      if (key) await tx.idempotencyKey.update({ where: { userId_key: { userId, key } }, data: { workItemId: written.id } });
      return written;
    });
  } catch (err) {
    if (isDedupeConflict(err) && plan.work.data.dedupeKey) throw await duplicateInPeriodError(session, String(plan.work.data.dedupeKey));
    if (key && isUniqueViolation(err)) {
      const prior = await findIdempotentTask(userId, key);
      if (prior) return prior;
    }
    throw err;
  }
  return finishTaskCore(plan, item);
}
