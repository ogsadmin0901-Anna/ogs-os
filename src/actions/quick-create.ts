"use server";

// Nút "+ Tạo nhanh" trên thanh trên (EXC-1731 → OGS-71 → OGS-62): danh sách space tạo được User Story / Task, thành viên + sprint
// của space để chọn người làm / sprint, và tạo việc — tạo thật bằng createWorkItem (kiểm quyền tạo + người làm là thành viên), ở đây
// chỉ chặn thêm loại việc. OGS-62: menu Khách / Deal / Task theo quyền (getQuickCreateMenu — quyền tính Ở SERVER), dữ liệu cho form
// Khách (OGS-57) / Deal (OGS-60) dùng lại ở thanh trên, điền sẵn dự án cho Task (projectId — OGS-163: việc vào Epic chung của dự án).

import { z } from "zod";
import { quickCreateExtraShape } from "@/lib/quick-create-extra";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { allowedSpaceWhere, assertSpaceAccess, canAccessSpace, readableWorkItemWhere } from "@/lib/authz";
import { buildSpaceMembership, decideSpaceAccess, fallbackRoleKey } from "@/lib/space-decision";
import { MEMBER_ROLE_KEY, OWNER_ROLE_KEY } from "@/lib/space-permissions";
import { isSystemAdmin } from "@/lib/permissions";
import { parseInput } from "@/lib/validations/goal";
import { isHiddenSpaceType } from "@/lib/space-types";
import { withAgentsForSpace, withoutSystemUsers } from "@/lib/system-users-server";
import { isId } from "@/lib/ids";
import { IN_DELIVERY } from "@/lib/intake";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { loadCustomerPolicy } from "@/lib/crm/customer-access";
import { taskCode } from "@/lib/crm/customer-work-model";
import { getSpaceMembers } from "@/actions/spaces";
import { getLeadOptions, type LeadOptions } from "@/actions/crm-leads";
import { getCustomerDealTab, type DealTabData } from "@/actions/crm-deals";
import { normalizeSearchQuery, isExactCodeMatch } from "@/lib/search/global-search-model";
import { quickCreateKinds, type QuickCreateMenu } from "@/lib/quick-create/quick-create-menu-model";
import { isCurrentSprint } from "@/lib/agent/sprint-scope";
import { finishWorkItemCreate, planWorkItemCreate, writeWorkItem } from "@/lib/work-item-create";
import { getDevSpaceCreateGuard, type DevSpaceCreateGuard } from "@/lib/work-kind/work-kind-server";
import {
  finishProjectDefaultEpic,
  planProjectDefaultEpic,
  withProjectEpic,
  writeProjectDefaultEpic,
  type ProjectEpicPlan,
} from "@/lib/projects/project-default-epic";
import {
  QUICK_CREATE_CUSTOMER_REQUIRED,
  quickCreateCode,
  quickCreateCodeLabel,
  quickCreateDescription,
  quickCreateSprints,
  quickCreateTypes,
  type QuickCreateSpace,
  type QuickCreateSprint,
} from "@/lib/quick-create/quick-create-model";

export interface QuickCreateMember {
  id: string;
  name: string;
  avatarUrl: string | null;
  isAgent: boolean;
}

export interface QuickCreateSpaceOptions {
  members: QuickCreateMember[];
  sprints: QuickCreateSprint[];
  /** OGS-118: space phát triển → dữ liệu cảnh báo khi giao việc cho nhân viên (null / không có = không cảnh báo). */
  devGuard?: DevSpaceCreateGuard | null;
  /** OGS-132: người xem là Admin hệ thống → có nút "Hiện trường nâng cao" khi form gọn. */
  viewerIsAdmin?: boolean;
}

export interface QuickCreateResult {
  id: string;
  spaceId: string;
  code: string;
}

// Như ROLE_SELECT trong @/lib/permissions (không export) — đủ cho buildSpaceMembership.
const ROLE_SELECT = { id: true, key: true, name: true, permissions: true } as const;

const TYPE_DENIED = "Space này không có loại User Story / Task — chọn space khác";
const SPRINT_CLOSED = "Sprint này đã kết thúc — chọn sprint khác hoặc để trống";
// Đủ cho mọi space đang dùng (sprint chưa kết thúc thường chỉ vài cái); ô chọn có tìm kiếm.
const SPRINT_LIMIT = 60;

/**
 * Space người gọi được tạo việc (Thành viên trở lên; Người xem không có) VÀ có loại User Story / Task — spec mục 8, 9.
 * Nạp vai trò của mình ở mọi space trong 1 truy vấn rồi quyết định bằng hàm thuần (giống getSpaceMembership), không gọi
 * canAccessSpace từng space (1–2 truy vấn / space mỗi lần mở hộp). ADMIN được tạo ở mọi space (decideSpaceAccess).
 */
export async function listQuickCreateSpaces(): Promise<QuickCreateSpace[]> {
  const session = await requireAuth();
  const userId = session.user.id;
  const isAdmin = isSystemAdmin(session);
  const spaces = await db.space.findMany({
    // OGS-146: bỏ space loại Dự án khi thiếu quyền "Xem Dự án & Công việc".
    where: isAdmin ? {} : { members: { some: { userId } }, ...allowedSpaceWhere(session) },
    select: {
      id: true,
      name: true,
      key: true,
      type: true,
      workItemTypes: { select: { id: true, name: true }, orderBy: { sortOrder: "asc" } },
      members: { where: { userId }, select: { role: true, spaceRole: { select: ROLE_SELECT } } },
      // Vai trò dự phòng khi thành viên chưa được gán vai trò (fallbackRoleKey: owner / member).
      spaceRoles: { where: { key: { in: [OWNER_ROLE_KEY, MEMBER_ROLE_KEY] } }, select: ROLE_SELECT },
    },
    orderBy: { name: "asc" },
  });
  return spaces
    .filter((s) => !isHiddenSpaceType(s.type))
    .filter((s) => {
      const member = s.members[0];
      const role = member
        ? (member.spaceRole ?? s.spaceRoles.find((r) => r.key === fallbackRoleKey(member.role)) ?? null)
        : null;
      const membership = member ? buildSpaceMembership(member.role, s.type, role) : null;
      return decideSpaceAccess({ userId, spaceId: s.id, isAdmin, membership }, "create");
    })
    // OGS-131: space CRM (Clients) tạo được Task (có loại Task — SQL 2026-12-11-ogs131) và task phải gắn khách.
    .map((s) => ({
      id: s.id,
      name: s.name,
      key: s.key,
      type: s.type,
      types: quickCreateTypes(s.workItemTypes),
      requiresCustomer: s.type === "CRM",
    }))
    .filter((s) => s.types.length > 0);
}

/**
 * Lựa chọn theo space đã chọn: người làm (thành viên còn hoạt động — người thật trước, bot AI ở nhóm "Agent" cuối danh sách) và
 * sprint chưa kết thúc (sprint đang chạy đứng đầu). Đổi space là nạp lại.
 */
export async function listQuickCreateSpaceOptions(spaceId: string): Promise<QuickCreateSpaceOptions> {
  const session = await requireAuth();
  const id = await assertSpaceAccess(session, spaceId, "create");
  const [rows, sprints, space] = await Promise.all([
    db.spaceMember.findMany({
      where: { spaceId: id, user: { locked: false } },
      select: { user: { select: { id: true, name: true, avatarUrl: true } } },
      orderBy: { user: { name: "asc" } },
    }),
    db.sprint.findMany({
      where: { spaceId: id, status: { not: "COMPLETED" } },
      orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
      take: SPRINT_LIMIT,
      select: { id: true, name: true, status: true, startDate: true, endDate: true },
    }),
    db.space.findUnique({ where: { id }, select: { key: true } }),
  ]);
  return {
    // OGS-145: Agent chỉ chọn được khi space đang chọn là space OGS.
    members: await withAgentsForSpace(id, rows.map((r) => r.user)),
    sprints: quickCreateSprints(sprints.map((sp) => ({ ...sp, current: isCurrentSprint(sp) }))),
    devGuard: await getDevSpaceCreateGuard(space?.key),
    viewerIsAdmin: isSystemAdmin(session),
  };
}

// Giới hạn độ dài tên / mô tả để createWorkItem kiểm (một chỗ chuẩn); ở đây chỉ kiểm kiểu và chặn tên rỗng.
const createSchema = z.strictObject({
  spaceId: z.string().min(1).max(64),
  typeId: z.string().min(1).max(64),
  title: z.string().trim().min(1, "nhập tên việc"),
  description: z.string().optional(),
  assigneeId: z.string().min(1).max(64).optional(),
  sprintId: z.string().min(1).max(64).optional(),
  /** Ngày làm "YYYY-MM-DD" → startDate (ô "Start Date" ở màn chi tiết); createWorkItem kiểm ngày hợp lệ. */
  startDate: z.string().max(10).optional(),
  /**
   * OGS-62: tạo trong dự án → việc là con của 1 nhóm việc (Epic) của dự án. OGS-163: form không còn ô Nhóm việc — không gửi `epicId` thì
   * máy chủ dùng Epic chung của dự án (tên = tên dự án, chưa có thì tạo); `epicId` chỉ còn cho API cũ, phải là nhóm của dự án.
   */
  projectId: z.string().min(1).max(64).optional(),
  epicId: z.string().min(1).max(64).optional(),
  /**
   * OGS-131: space CRM (Clients) — khách (bắt buộc ở form), deal của khách (tuỳ chọn). Space khác → không nhận. OGS-163: form bỏ ô Deal;
   * `dealId` chỉ còn cho API cũ.
   */
  customerId: z.string().min(1).max(64).optional(),
  dealId: z.string().min(1).max(64).optional(),
  // OGS-35 — mục "Thêm thông tin": createWorkItem kiểm giá trị (trạng thái + điều kiện PIC / lý do, link http(s), người là thành viên).
  ...quickCreateExtraShape,
  deadline: z.string().max(10).optional(),
});

/**
 * Tạo User Story / Task (không Epic; có Sprint thì vào sprint đó, không thì vào Backlog) rồi trả mã để báo "Đã tạo <mã>".
 * OGS-131: space CRM (Clients) — bắt buộc khách; dự án (nếu chọn) phải đã gắn khách; deal (nếu chọn) là deal của khách. Task + dòng nối
 * khách ↔ task + liên kết "liên quan" tới deal ghi trong CÙNG 1 giao dịch (lỗi bước nào thì không lưu gì). OGS-163: có dự án → việc vào
 * Epic chung của dự án; Epic chung chưa có thì tạo + gắn vào dự án trong cùng giao dịch đó.
 */
export async function quickCreateWorkItem(input: unknown): Promise<QuickCreateResult> {
  const session = await requireAuth();
  const data = parseInput(createSchema, input);
  const spaceId = await assertSpaceAccess(session, data.spaceId, "create");
  const type = await db.workItemType.findFirst({ where: { id: data.typeId, spaceId }, select: { name: true } });
  if (!type || quickCreateTypes([{ id: data.typeId, name: type.name }]).length === 0) throw new ActionError(TYPE_DENIED);
  // Sprint khác space do planWorkItemCreate chặn; ở đây chặn thêm sprint đã kết thúc (ô chọn không có, nhưng hàm gọi thẳng được).
  if (data.sprintId) {
    const sprint = await db.sprint.findFirst({ where: { id: data.sprintId, spaceId }, select: { status: true } });
    if (sprint?.status === "COMPLETED") throw new ActionError(SPRINT_CLOSED);
  }
  const customer = await resolveTaskCustomer(session, spaceId, data.customerId, data.dealId);
  const project = data.projectId ? await resolveProject(session, spaceId, data.projectId) : null;
  if (customer && data.projectId) {
    const linked = await db.crmCustomerProject.findUnique({
      where: { customerId_projectId: { customerId: customer.customerId, projectId: data.projectId } },
      select: { projectId: true },
    });
    if (!linked) throw new ActionError(PROJECT_NOT_OF_CUSTOMER);
  }
  // OGS-163: nhóm nhận việc = Epic chung của dự án (chưa có thì tạo cùng giao dịch) — kiểm quyền tạo ở space trước khi lập kế hoạch Epic.
  const group: ProjectEpicPlan | null = project ? await planProjectDefaultEpic(session, project, data.epicId) : null;
  const plan = await planWorkItemCreate(session, {
    spaceId,
    typeId: data.typeId,
    title: data.title,
    // Editor trống ("<p></p>") không lưu làm mô tả.
    description: quickCreateDescription(data.description),
    assigneeId: data.assigneeId,
    sprintId: data.sprintId,
    startDate: data.startDate || undefined,
    parentId: group?.epicId ?? undefined,
    productId: project?.productId ?? undefined,
    status: data.status,
    priority: data.priority,
    deadline: data.deadline || undefined,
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
  const { item, epic } = await db.$transaction(async (tx) => {
    const epic = group ? await writeProjectDefaultEpic(tx, group) : null;
    const created = await writeWorkItem(tx, epic && !group?.epicId ? withProjectEpic(plan, epic.epicId) : plan);
    if (customer) {
      await tx.crmCustomerWorkItem.create({ data: { customerId: customer.customerId, workItemId: created.id, createdById: session.user.id } });
      if (customer.dealId) {
        await tx.workItemLink.create({ data: { sourceId: created.id, linkType: "RELATES_TO", targetWorkItemId: customer.dealId } });
      }
    }
    return { item: created, epic };
  });
  if (group && epic) await finishProjectDefaultEpic(group, epic.created);
  await finishWorkItemCreate(plan, item);
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { key: true } });
  // Mã chính TASK-#### (OGS-35); DB chưa đánh số → mã cũ KEY-n.
  return { id: item.id, spaceId, code: item.taskCode ?? quickCreateCode(space?.key ?? "", item.taskNumber) };
}

// ---------- OGS-62: menu Khách / Deal / Task ----------

const PROJECT_NOT_FOUND = "Dự án không tồn tại hoặc bạn không xem được";
const PROJECT_SPACE_MISMATCH = "Dự án không thuộc space đã chọn";
const NOT_CRM = "Chỉ tạo được ở space CRM";
const CUSTOMER_ONLY_CRM = "Chỉ gắn khách / deal cho việc ở space CRM";
const CUSTOMER_NOT_IN_SPACE = "Khách hàng không thuộc space đã chọn";
const DEAL_NOT_OF_CUSTOMER = "Deal không thuộc khách đã chọn";
const PROJECT_NOT_OF_CUSTOMER = "Dự án chưa gắn khách đã chọn";
/** Đủ cho ô Khách hàng (có tìm kiếm) của space Clients. */
const CUSTOMER_LIST_LIMIT = 2000;
const TARGET_LIMIT = 200;
const DEAL_DENIED = "Bạn không có quyền tạo deal ở space này";
const CUSTOMER_PICK_LIMIT = 20;

/** Dự án người gọi xem được, thuộc đúng space (OGS-163: không còn bắt chọn nhóm việc — máy chủ dùng Epic chung của dự án). */
async function resolveProject(
  session: Awaited<ReturnType<typeof requireAuth>>,
  spaceId: string,
  projectId: string,
): Promise<{ id: string; name: string; spaceId: string; productId: string | null }> {
  if (!isId(projectId)) throw new ActionError(PROJECT_NOT_FOUND);
  const project = await db.spaceProject.findFirst({
    where: { AND: [await readableProjectWhere(session), { id: projectId }] },
    select: { id: true, name: true, spaceId: true, productId: true },
  });
  if (!project) throw new ActionError(PROJECT_NOT_FOUND);
  if (project.spaceId !== spaceId) throw new ActionError(PROJECT_SPACE_MISMATCH);
  return project;
}

/**
 * OGS-131 — khách (và deal) của task tạo ở space CRM. Space CRM: bắt buộc khách (cùng space); deal (nếu có) là Deal cùng space, của đúng
 * khách đó, người gọi xem được. Space khác: không nhận khách / deal (null).
 */
async function resolveTaskCustomer(
  session: Awaited<ReturnType<typeof requireAuth>>,
  spaceId: string,
  customerId: string | undefined,
  dealId: string | undefined,
): Promise<{ customerId: string; dealId: string | null } | null> {
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { type: true } });
  if (space?.type !== "CRM") {
    if (customerId || dealId) throw new ActionError(CUSTOMER_ONLY_CRM);
    return null;
  }
  if (!customerId) throw new ActionError(QUICK_CREATE_CUSTOMER_REQUIRED);
  const customer = isId(customerId)
    ? await db.crmCustomer.findFirst({ where: { id: customerId, spaceId }, select: { id: true } })
    : null;
  if (!customer) throw new ActionError(CUSTOMER_NOT_IN_SPACE);
  if (!dealId) return { customerId: customer.id, dealId: null };
  const deal = isId(dealId)
    ? await db.workItem.findFirst({
        where: { AND: [readableWorkItemWhere(session), { id: dealId, spaceId, customerId: customer.id, workItemType: { name: "Deal" } }] },
        select: { id: true },
      })
    : null;
  if (!deal) throw new ActionError(DEAL_NOT_OF_CUSTOMER);
  return { customerId: customer.id, dealId: deal.id };
}

const ctxId = (v: unknown): string | null => (isId(v) ? v : null);

/**
 * Menu "+ Tạo nhanh" của người gọi (spec OGS-62 mục 7, 8, 9) — quyền tính ở server:
 *  - Khách: space CRM có "customer.create" (như nút Thêm khách của tab CRM).
 *  - Deal: space CRM có loại Deal + "issue.create" (như nút Thêm deal của tab Deal). Đang ở hồ sơ khách → theo space của khách.
 *  - Task: space tạo được User Story / Task (listQuickCreateSpaces — như hộp tạo nhanh).
 * `input` (tuỳ chọn) = ngữ cảnh trang: { spaceId, customerId } (hồ sơ khách) / { spaceId, projectId } (dự án) → điền sẵn.
 */
export async function getQuickCreateMenu(input?: unknown): Promise<QuickCreateMenu> {
  const session = await requireAuth();
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const ctx = { spaceId: ctxId(raw.spaceId), customerId: ctxId(raw.customerId), projectId: ctxId(raw.projectId) };
  const userId = session.user.id;
  const isAdmin = isSystemAdmin(session);
  const [taskSpaces, crmSpaces] = await Promise.all([
    listQuickCreateSpaces(),
    db.space.findMany({
      where: { type: "CRM", ...(isAdmin ? {} : { members: { some: { userId } } }) },
      select: { id: true, name: true, workItemTypes: { where: { name: "Deal" }, select: { id: true }, take: 1 } },
      orderBy: { name: "asc" },
    }),
  ]);
  const flags = await Promise.all(
    crmSpaces.map(async (s) => ({
      space: { id: s.id, name: s.name },
      customer: await canAccessSpace(session, s.id, "customer.create"),
      deal: s.workItemTypes.length > 0 && (await canAccessSpace(session, s.id, "issue.create")),
    })),
  );
  const customerSpaces = flags.filter((f) => f.customer).map((f) => f.space);
  const dealSpaces = flags.filter((f) => f.deal).map((f) => f.space);

  let customer: QuickCreateMenu["customer"] = null;
  if (ctx.customerId && ctx.spaceId && crmSpaces.some((s) => s.id === ctx.spaceId)) {
    const row = await db.crmCustomer.findFirst({
      where: { id: ctx.customerId, spaceId: ctx.spaceId },
      select: { id: true, name: true, spaceId: true, ownerId: true },
    });
    if (row) {
      const policy = await loadCustomerPolicy(session, row.spaceId);
      customer = {
        id: row.id,
        name: row.name,
        spaceId: row.spaceId,
        canDeal: dealSpaces.some((s) => s.id === row.spaceId),
        canTask: taskSpaces.length > 0 && !!policy?.can(row.ownerId).edit,
      };
    }
  }

  let project: QuickCreateMenu["project"] = null;
  if (ctx.projectId) {
    const row = await db.spaceProject.findFirst({
      where: { AND: [await readableProjectWhere(session), { id: ctx.projectId }] },
      select: { id: true, name: true, spaceId: true },
    });
    if (row && taskSpaces.some((s) => s.id === row.spaceId)) project = row;
  }

  return {
    kinds: quickCreateKinds({ customerSpaces: customerSpaces.length, dealSpaces: dealSpaces.length, canTask: taskSpaces.length > 0, customer }),
    customerSpaces,
    dealSpaces,
    customer,
    project,
  };
}

export interface QuickCreatePerson {
  id: string;
  name: string;
  avatarUrl: string | null;
}

/** Space phải là CRM (form Khách / Deal chỉ có ở space CRM). */
async function assertCrmSpace(spaceId: string): Promise<void> {
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { type: true } });
  if (space?.type !== "CRM") throw new ActionError(NOT_CRM);
}

const toPeople = (rows: readonly { id: string; name: string; avatarUrl?: string | null }[]): QuickCreatePerson[] =>
  rows.map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl ?? null }));

/** Dữ liệu cho form Thêm khách (OGS-57) mở từ thanh trên: PIC chọn được (thành viên, không bot) + danh mục nguồn / ngành / trạng thái. */
export async function getQuickCreateCustomerForm(spaceId: string): Promise<{ members: QuickCreatePerson[]; leadOptions: LeadOptions }> {
  const session = await requireAuth();
  const id = await assertSpaceAccess(session, spaceId, "customer.create");
  await assertCrmSpace(id);
  const [members, leadOptions] = await Promise.all([getSpaceMembers(id).then(withoutSystemUsers), getLeadOptions(id)]);
  return { members: toPeople(members), leadOptions };
}

export interface QuickCreateCustomerOption {
  id: string;
  name: string;
  code: string | null;
}

/** Chọn khách cho deal (khi không đứng ở hồ sơ khách): tìm theo tên / mã CUS (OGS-93: bỏ tìm theo Mã cũ) trong 1 space CRM, đúng mã đứng đầu, tối đa 20. */
export async function searchQuickCreateCustomers(spaceId: string, query: string): Promise<QuickCreateCustomerOption[]> {
  const session = await requireAuth();
  const id = await assertSpaceAccess(session, spaceId, "read");
  await assertCrmSpace(id);
  const q = normalizeSearchQuery(query);
  const contains = { contains: q, mode: "insensitive" as const };
  const rows = await db.crmCustomer.findMany({
    where: { spaceId: id, ...(q ? { OR: [{ name: contains }, { code: contains }] } : {}) },
    select: { id: true, name: true, code: true },
    orderBy: { name: "asc" },
    take: CUSTOMER_PICK_LIMIT,
  });
  const exact = (r: QuickCreateCustomerOption) => (q && isExactCodeMatch(q, [r.code]) ? 0 : 1);
  return rows.map((r, i) => ({ r, i })).sort((a, b) => exact(a.r) - exact(b.r) || a.i - b.i).map(({ r }) => r);
}

/**
 * Dữ liệu cho form Thêm deal (OGS-60) của 1 khách mở từ thanh trên: stage / danh mục / loại Deal (getCustomerDealTab — kiểm thành viên
 * space CRM + khách thuộc space), người phụ trách chọn được. Không có quyền tạo deal → báo lỗi.
 */
export async function getQuickCreateDealForm(
  spaceId: string,
  customerId: string,
): Promise<{ data: DealTabData; customerName: string; members: QuickCreatePerson[]; meId: string }> {
  const session = await requireAuth();
  const data = await getCustomerDealTab(spaceId, customerId);
  if (!data.canCreate || !data.dealTypeId) throw new ActionError(DEAL_DENIED);
  const [customer, people] = await Promise.all([
    db.crmCustomer.findFirst({ where: { id: customerId, spaceId }, select: { name: true } }),
    getSpaceMembers(spaceId).then(withoutSystemUsers),
  ]);
  const members = toPeople(people);
  const me = { id: session.user.id, name: session.user.name ?? "", avatarUrl: null };
  return {
    // Danh sách deal cũ của khách không cần cho form tạo mới.
    data: { ...data, deals: [] },
    customerName: customer?.name ?? "",
    members: members.some((m) => m.id === me.id) ? members : [me, ...members],
    meId: me.id,
  };
}

export interface QuickCreateEpicOption {
  id: string;
  label: string;
}

/** Nhóm việc (Epic) của dự án người gọi xem được — chọn khi tạo Task trong dự án. */
export async function listQuickCreateProjectEpics(projectId: string): Promise<QuickCreateEpicOption[]> {
  const session = await requireAuth();
  if (!isId(projectId)) throw new ActionError(PROJECT_NOT_FOUND);
  const project = await db.spaceProject.findFirst({ where: { AND: [await readableProjectWhere(session), { id: projectId }] }, select: { id: true } });
  if (!project) throw new ActionError(PROJECT_NOT_FOUND);
  const rows = await db.spaceProjectEpic.findMany({
    where: { projectId: project.id, workItem: { AND: [readableWorkItemWhere(session), IN_DELIVERY] } },
    orderBy: { sortOrder: "asc" },
    select: { workItem: { select: { id: true, title: true, taskNumber: true, space: { select: { key: true } } } } },
  });
  return rows.map(({ workItem: w }) => {
    const code = taskCode(w.space?.key, w.taskNumber);
    return { id: w.id, label: code ? `${code} ${w.title}` : w.title };
  });
}

// ---------- OGS-131: Task trong space Clients (CRM) — ô Khách hàng / Dự án / Deal ----------

export interface QuickCreateOption {
  id: string;
  label: string;
}

/** Ô Khách hàng của form tạo task ở space CRM: mọi khách của space (người tạo được việc ở space), xếp theo tên — ô chọn có tìm kiếm. */
export async function listQuickCreateCustomers(spaceId: string): Promise<QuickCreateCustomerOption[]> {
  const session = await requireAuth();
  const id = await assertSpaceAccess(session, spaceId, "create");
  await assertCrmSpace(id);
  return db.crmCustomer.findMany({
    where: { spaceId: id },
    select: { id: true, name: true, code: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: CUSTOMER_LIST_LIMIT,
  });
}

/**
 * Ô Dự án / Deal khi đã chọn khách (space CRM): dự án CÙNG space đã gắn khách (CrmCustomerProject) người gọi xem được, và deal của khách
 * trong space (security level). Khách chưa có dự án / deal → danh sách rỗng (vẫn tạo task được).
 */
export async function listQuickCreateCustomerTargets(
  spaceId: string,
  customerId: string,
): Promise<{ projects: QuickCreateOption[]; deals: QuickCreateOption[] }> {
  const session = await requireAuth();
  const id = await assertSpaceAccess(session, spaceId, "create");
  await assertCrmSpace(id);
  const customer = isId(customerId) ? await db.crmCustomer.findFirst({ where: { id: customerId, spaceId: id }, select: { id: true } }) : null;
  if (!customer) throw new ActionError(CUSTOMER_NOT_IN_SPACE);
  const [projects, deals] = await Promise.all([
    db.spaceProject.findMany({
      where: { AND: [await readableProjectWhere(session), { spaceId: id, crmCustomerLinks: { some: { customerId: customer.id } } }] },
      select: { id: true, name: true, projectCode: true },
      orderBy: [{ projectCode: "asc" }, { name: "asc" }],
      take: TARGET_LIMIT,
    }),
    db.workItem.findMany({
      where: { AND: [readableWorkItemWhere(session), { spaceId: id, customerId: customer.id, workItemType: { name: "Deal" } }] },
      select: { id: true, title: true, dealCode: true },
      orderBy: { createdAt: "desc" },
      take: TARGET_LIMIT,
    }),
  ]);
  return {
    projects: projects.map((p) => ({ id: p.id, label: quickCreateCodeLabel(p.projectCode, p.name) })),
    deals: deals.map((d) => ({ id: d.id, label: quickCreateCodeLabel(d.dealCode, d.title) })),
  };
}
