"use server";

// Nút "+ Tạo nhanh" trên thanh trên (EXC-1731 → OGS-71 → OGS-62): danh sách space tạo được User Story / Task, thành viên + sprint
// của space để chọn người làm / sprint, và tạo việc — tạo thật bằng createWorkItem (kiểm quyền tạo + người làm là thành viên), ở đây
// chỉ chặn thêm loại việc. OGS-62: menu Khách / Deal / Task theo quyền (getQuickCreateMenu — quyền tính Ở SERVER), dữ liệu cho form
// Khách (OGS-57) / Deal (OGS-60) dùng lại ở thanh trên, điền sẵn dự án cho Task (projectId — OGS-163: việc vào Epic chung của dự án).

import { z } from "zod";
import { REMIND_BEFORE, recurrenceInputSchema } from "@/lib/recurrence/recurrence-model";
import { quickCreateExtraShape } from "@/lib/quick-create-extra";
import { hasWaiting, waitingInputSchema } from "@/lib/work-waiting-model";
import { resolveWaitingUser, writeWorkItemWaiting } from "@/lib/work-waiting-server";
import { db } from "@/lib/db";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { requireCalendarAccess } from "@/lib/time-block-access";
import { meetingAreaOptions } from "@/lib/meetings/meeting-server";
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
import { getSpaceMembers } from "@/actions/spaces";
import { getLeadOptions, type LeadOptions } from "@/actions/crm-leads";
import { getCustomerDealTab, type DealTabData } from "@/actions/crm-deals";
import { normalizeSearchQuery, isExactCodeMatch } from "@/lib/search/global-search-model";
import { quickCreateKinds, type QuickCreateMenu } from "@/lib/quick-create/quick-create-menu-model";
import { isCurrentSprint } from "@/lib/agent/sprint-scope";
import { getDevSpaceCreateGuard, type DevSpaceCreateGuard } from "@/lib/work-kind/work-kind-server";
import { createTaskCore, listAreaSpaces, loadAreaActor } from "@/lib/tasks/create-task-core";
import { canAssignAnyone, listCompanyPeople } from "@/lib/tasks/open-assignee-server";
import { mergeAssignees } from "@/lib/tasks/open-assignee-model";
import { ceoOpenSpaceOf } from "@/lib/tasks/ceo-creator-server";
import { finCreatorPeople, isFinCreatorSpace } from "@/lib/tasks/fin-creator-server";
import { addCustomerBrand } from "@/lib/tasks/customer-brand-server";
import { isCreateStudioOn } from "@/lib/create-studio/create-studio-flag";
import { canCreateClient } from "@/lib/crm/client-status-model";
import { CLIENTS_SPACE_WHERE, isClientsSpace } from "@/lib/crm/clients-space-model";
import { GROWTH_SOURCE_LABEL } from "@/lib/crm/growth-source-model";
import { isTaskOthersOn } from "@/lib/create-studio/create-studio-flag";
import { WORK_AREAS, allowedAreas, areaOfSpace, creatableAreas, formAreaSpaces, type WorkAreaValue } from "@/lib/tasks/task-area-model";
import {
  quickCreateCodeLabel,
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
  /** Thành viên space — ô Người phối hợp / Người duyệt / Người được nhắc (máy chủ vẫn bắt là thành viên). */
  members: QuickCreateMember[];
  /**
   * OGS-375: ô Người làm (người nhận). CEO / Quản lý (mgr): mọi người dùng chưa khoá, không phải tài khoản hệ thống (+ bot như cũ); chọn người
   * chưa ở space → lưu sẽ thêm họ vào space (HR & FIN: chặn). Vai khác: = members. Thiếu (API cũ) → dùng members.
   */
  assignees?: QuickCreateMember[];
  sprints: QuickCreateSprint[];
  /** OGS-118: space phát triển → dữ liệu cảnh báo khi giao việc cho nhân viên (null / không có = không cảnh báo). */
  devGuard?: DevSpaceCreateGuard | null;
  /** OGS-132: người xem là Admin hệ thống → có nút "Hiện trường nâng cao" khi form gọn. */
  viewerIsAdmin?: boolean;
  /** OGS-175: id người đang tạo — ô "Riêng tư" báo lỗi ngay khi người làm là người khác. */
  viewerId?: string;
}

export interface QuickCreateResult {
  id: string;
  spaceId: string;
  code: string;
}

// Như ROLE_SELECT trong @/lib/permissions (không export) — đủ cho buildSpaceMembership.
const ROLE_SELECT = { id: true, key: true, name: true, permissions: true } as const;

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
  // OGS-235: nhóm Tài chính chọn space HR & FIN mình không là thành viên (Không gian Finance) → người làm = thành viên + chính mình.
  if (await isFinCreatorSpace(session, spaceId)) {
    return {
      members: (await finCreatorPeople(session, spaceId)).map((p) => ({ ...p, isAgent: false })),
      sprints: [],
      devGuard: null,
      viewerIsAdmin: false,
      viewerId: session.user.id,
    };
  }
  // OGS-375: CEO / mgr thấy người cả công ty. OGS-330: CEO mở được space riêng của Không gian (CRM / FIN / PEP) dù chưa là thành viên.
  const open = await canAssignAnyone(session);
  const id = open && (await ceoOpenSpaceOf(session, spaceId)) ? (spaceId as string) : await assertSpaceAccess(session, spaceId, "create");
  const [rows, sprints, space, company] = await Promise.all([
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
    open ? listCompanyPeople() : null,
  ]);
  // OGS-145: Agent chỉ chọn được khi space đang chọn là space OGS.
  const members = await withAgentsForSpace(id, rows.map((r) => r.user));
  return {
    members,
    // OGS-375: bot vẫn chỉ lấy từ thành viên space (withAgentsForSpace lọc / đánh dấu như cũ).
    assignees: open ? await withAgentsForSpace(id, mergeAssignees(company ?? [], rows.map((r) => r.user))) : members,
    sprints: quickCreateSprints(sprints.map((sp) => ({ ...sp, current: isCurrentSprint(sp) }))),
    devGuard: await getDevSpaceCreateGuard(space?.key),
    viewerIsAdmin: isSystemAdmin(session),
    viewerId: session.user.id,
  };
}

// Giới hạn độ dài tên / mô tả để createWorkItem kiểm (một chỗ chuẩn); ở đây chỉ kiểm kiểu và chặn tên rỗng.
const createSchema = z.strictObject({
  /** OGS-171: Không gian (form chọn đầu tiên). Không gửi (API cũ) → suy từ loại space. */
  area: z.enum(WORK_AREAS).optional(),
  /** Space thật. Clients: lấy theo khách. Finance / People / Nội bộ: tự chọn khi chỉ có 1. */
  spaceId: z.string().min(1).max(64).optional(),
  typeId: z.string().min(1).max(64).optional(),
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
   * `dealId` chỉ còn cho API cũ. OGS-171: Dịch vụ tuỳ chọn. OGS-354: Nhãn của khách cũng tuỳ chọn.
   */
  customerId: z.string().min(1).max(64).optional(),
  brandId: z.string().min(1).max(64).optional(),
  serviceId: z.string().min(1).max(64).optional(),
  dealId: z.string().min(1).max(64).optional(),
  /** OGS-247: Nguồn tăng trưởng (ô của Không gian Khách hàng — 1 trong 7 nguồn, lưu đúng tên hiển thị). */
  sourceOfGrowth: z.enum(Object.values(GROWTH_SOURCE_LABEL) as [string, ...string[]]).optional(),
  // OGS-35 — mục "Thêm thông tin": createWorkItem kiểm giá trị (trạng thái + điều kiện PIC / lý do, link http(s), người là thành viên).
  ...quickCreateExtraShape,
  deadline: z.string().max(10).optional(),
  /** OGS-354: giờ hạn (ô Giờ cạnh ô Hạn) — "YYYY-MM-DDTHH:mm:00+07:00"; hàm lõi kiểm thời điểm hợp lệ. */
  deadlineAt: z.string().max(40).optional(),
  /** OGS-171: khoá chống trùng — form tạo 1 khoá mỗi lần mở hộp, bấm Lưu nhiều lần chỉ ra 1 việc. */
  idempotencyKey: z.string().max(200).optional(),
  /** OGS-175: việc Riêng tư — chỉ người tạo thấy; planWorkItemCreate chặn người làm khác người tạo. */
  isPrivate: z.boolean().optional(),
  /** OGS-215: khối "Lặp lại & nhắc việc" — hàm lõi kiểm + lưu quy tắc (recurrence-model.ts). */
  recurrence: recurrenceInputSchema.optional(),
  remindBefore: z.enum(REMIND_BEFORE).optional(),
  /** OGS-311: khối "Đang chờ" (đang chờ ai, chờ gì, ngày follow-up) — đều tuỳ chọn; kiểm TRƯỚC khi tạo (sai → không tạo việc). */
  waiting: waitingInputSchema.optional(),
});

/**
 * Tạo việc từ hộp Tạo nhanh qua HÀM TẠO LÕI (OGS-171 — src/lib/tasks/create-task-core.ts): kiểm Không gian theo vai trò, Khách → Nhãn
 * (Clients), space thật theo Không gian, dự án (Epic chung — OGS-163), khoá chống trùng. Trả mã để báo "Đã tạo <mã>".
 */
export async function quickCreateWorkItem(input: unknown): Promise<QuickCreateResult> {
  const session = await requireAuth();
  const { idempotencyKey, area: pickedArea, waiting, ...data } = parseInput(createSchema, input);
  // OGS-311: người được chờ không còn trong OS → báo lỗi trước khi tạo (không tạo việc thiếu ô Đang chờ).
  const waitingValue = waiting && hasWaiting(waiting) ? waiting : null;
  const waitingUser = waitingValue ? await resolveWaitingUser(waitingValue.userId) : null;
  let area = pickedArea;
  if (!area) {
    // API cũ (chưa gửi Không gian): suy từ loại space đã chọn.
    const space = data.spaceId ? await db.space.findUnique({ where: { id: data.spaceId }, select: { type: true } }) : null;
    area = areaOfSpace({ spaceType: space?.type });
  }
  const created = await createTaskCore(session, { ...data, area }, { idempotencyKey });
  if (waitingValue) await writeWorkItemWaiting(session.user.id, created.id, waitingValue, waitingUser);
  return { id: created.id, spaceId: created.spaceId, code: created.code };
}

// ---------- OGS-171: form Tạo việc chọn Không gian ----------

export interface TaskCreateArea {
  area: WorkAreaValue;
  /**
   * Space thật tạo được việc của Không gian này (Clients: space CRM; Finance: HR & FIN; OGS-243 — Nhân sự: đúng space People (PEP); OS: đúng
   * space OGS OS). Space dự án khác tạo việc từ trang dự án.
   */
  spaces: QuickCreateSpace[];
}

/**
 * Không gian người gọi được chọn (theo vai trò) + space của từng Không gian (formAreaSpaces — OGS-243). Máy chủ kiểm lại khi lưu.
 * OGS-291: bỏ Không gian không có nơi lưu nào người gọi tạo được việc (vd vai Kinh doanh không thuộc space OGS OS → không hiện "OS").
 * OGS-369: `pageSpaceId` (form chung mở từ Bảng / Danh sách / Lộ trình / dự án của 1 space) — space đó nằm trong danh sách space tạo được
 * của Không gian nào thì thay space mặc định của Không gian đó (1 nút vẫn = 1 nơi lưu). Không tạo được ở đó → giữ mặc định.
 */
export async function getTaskCreateSetup(opts?: { pageSpaceId?: string | null }): Promise<{ areas: TaskCreateArea[] }> {
  const session = await requireAuth();
  const actor = await loadAreaActor(session);
  // OGS-355 / OGS-384: General đưa vào form khi cờ CREATE_STUDIO_TASK_OTHERS bật (mặc định bật; đặt =0 = quay lui, chip ẩn ở mọi form).
  const allowed = allowedAreas(actor).filter((area) => area !== "GENERAL" || isTaskOthersOn(process.env));
  const pageSpaceId = typeof opts?.pageSpaceId === "string" && isId(opts.pageSpaceId) ? opts.pageSpaceId : null;
  const areas = await Promise.all(
    allowed.map(async (area) => {
      const all = await listAreaSpaces(session, area, actor);
      const page = pageSpaceId ? all.find((s) => s.id === pageSpaceId) : undefined;
      const spaces = page ? [page] : formAreaSpaces(area, all);
      return {
        area,
        spaces: spaces.map((s) => ({
          id: s.id,
          name: s.name,
          key: s.key,
          type: s.type,
          // Clients: chỉ loại Task; HR & FIN: máy chủ tự chọn loại theo Không gian (không có ô Loại); Nội bộ: User Story / Task.
          types: area === "INTERNAL" || area === "GENERAL" ? quickCreateTypes(s.types) : area === "CLIENTS" ? quickCreateTypes(s.types).filter((t) => t.kind === "task") : [],
          requiresCustomer: area === "CLIENTS",
        })),
      };
    }),
  );
  return { areas: creatableAreas(areas) };
}

export interface QuickCreateBrandOption {
  id: string;
  name: string;
}

/** Thêm nhanh 1 nhãn cho khách từ form Tạo việc (khách chưa có nhãn phù hợp). Cần quyền tạo việc ở space Clients của khách. */
export async function createQuickBrand(spaceId: string, customerId: string, name: string): Promise<QuickCreateBrandOption> {
  const session = await requireAuth();
  const id = await assertSpaceAccess(session, spaceId, "create");
  await assertCrmSpace(id);
  const customer = isId(customerId) ? await db.crmCustomer.findFirst({ where: { id: customerId, spaceId: id }, select: { id: true } }) : null;
  if (!customer) throw new ActionError(CUSTOMER_NOT_IN_SPACE);
  return addCustomerBrand(session.user.id, customer.id, name);
}

// ---------- OGS-62: menu Khách / Deal / Task ----------

const PROJECT_NOT_FOUND = "Dự án không tồn tại hoặc bạn không xem được";
const NOT_CRM = "Chỉ tạo được ở space CRM";
const CUSTOMER_NOT_IN_SPACE = "Khách hàng không thuộc space đã chọn";
/** Đủ cho ô Khách hàng (có tìm kiếm) của space Clients. */
const CUSTOMER_LIST_LIMIT = 2000;
const TARGET_LIMIT = 200;
const DEAL_DENIED = "Bạn không có quyền tạo deal ở space này";
const CUSTOMER_PICK_LIMIT = 20;

const ctxId = (v: unknown): string | null => (isId(v) ? v : null);

/**
 * Menu "+ Tạo nhanh" của người gọi (spec OGS-62 mục 7, 8, 9) — quyền tính ở server:
 *  - Khách: space CRM có "customer.create" (như nút Thêm khách của tab CRM). OGS-367: cờ createStudio.client bật → thêm điều kiện
 *    canCreateClient (CEO / Manager), "Khách" mở drawer Create Studio. OGS-383: chỉ space Clients (isClientsSpace) — không còn chọn space.
 *  - Deal: space CRM có loại Deal + "issue.create" (như nút Thêm deal của tab Deal). Đang ở hồ sơ khách → theo space của khách.
 *  - Task: space tạo được User Story / Task (listQuickCreateSpaces — như hộp tạo nhanh).
 * `input` (tuỳ chọn) = ngữ cảnh trang: { spaceId, customerId } (hồ sơ khách) / { spaceId, projectId } (dự án) → điền sẵn.
 */
/** OGS-413: người xem tạo được cuộc họp ở ít nhất 1 Không gian (gồm "Khác") — như form Tạo cuộc họp (meetingAreaOptions). Lỗi → không. */
async function canCreateMeeting(session: AuthSession): Promise<boolean> {
  try {
    const access = await requireCalendarAccess();
    return (await meetingAreaOptions(session, access)).length > 0;
  } catch {
    return false;
  }
}

export async function getQuickCreateMenu(input?: unknown): Promise<QuickCreateMenu> {
  const session = await requireAuth();
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const ctx = { spaceId: ctxId(raw.spaceId), customerId: ctxId(raw.customerId), projectId: ctxId(raw.projectId) };
  const userId = session.user.id;
  const isAdmin = isSystemAdmin(session);
  // OGS-367: cờ createStudio.client bật → "Khách" mở drawer Create Studio, chỉ người tạo được Client (CEO / Manager — canCreateClient).
  const customerStudio = isCreateStudioOn("client", process.env);
  const canClient = !customerStudio || canCreateClient(session.user.workScope, session.user.role === "SYSTEM");
  const [taskSpaces, crmSpaces] = await Promise.all([
    listQuickCreateSpaces(),
    db.space.findMany({
      where: { type: "CRM", ...(isAdmin ? {} : { members: { some: { userId } } }) },
      select: { id: true, name: true, key: true, type: true, workItemTypes: { where: { name: "Deal" }, select: { id: true }, take: 1 } },
      orderBy: { name: "asc" },
    }),
  ]);
  const flags = await Promise.all(
    crmSpaces.map(async (s) => ({
      space: { id: s.id, name: s.name },
      // OGS-383: Khách chỉ ứng với space Clients (mã CRM) — space CRM khác (Finance…) không hiện; quyền xét trên chính space Clients.
      customer: canClient && isClientsSpace(s) && (await canAccessSpace(session, s.id, "customer.create")),
      deal: s.workItemTypes.length > 0 && (await canAccessSpace(session, s.id, "issue.create")),
    })),
  );
  const customerSpaces = flags.filter((f) => f.customer).map((f) => f.space);
  const dealSpaces = flags.filter((f) => f.deal).map((f) => f.space);

  let customer: QuickCreateMenu["customer"] = null;
  // OGS-447: khách đang chọn ở Client 360 (?customer=) / hồ sơ khách — space CRM người xem XEM được (CEO không cần là thành viên — như màn
  // Khách hàng) và khách trong phạm vi xem (customerViewWhere). Ngoài phạm vi → như không có (không lộ tên).
  const ctxSpaceOk = ctx.customerId && ctx.spaceId
    ? crmSpaces.some((s) => s.id === ctx.spaceId) || (await isReadableCrmSpace(session, ctx.spaceId))
    : false;
  if (ctx.customerId && ctx.spaceId && ctxSpaceOk) {
    const row = await db.crmCustomer.findFirst({
      where: { AND: [{ id: ctx.customerId, spaceId: ctx.spaceId }, customerViewWhere(session.user.workScope)] },
      select: { id: true, name: true, code: true, spaceId: true, ownerId: true },
    });
    if (row) {
      const policy = await loadCustomerPolicy(session, row.spaceId);
      customer = {
        id: row.id,
        name: row.name,
        code: row.code,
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
    kinds: quickCreateKinds({
      customerSpaces: customerSpaces.length,
      dealSpaces: dealSpaces.length,
      canTask: taskSpaces.length > 0,
      customer,
      canMeeting: await canCreateMeeting(session),
    }),
    customerSpaces,
    customerStudio,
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

/** Space CRM người gọi xem được (canAccessSpace "read" — gồm CEO V6.3 không là thành viên, OGS-374). */
async function isReadableCrmSpace(session: AuthSession, spaceId: string): Promise<boolean> {
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { type: true } });
  return space?.type === "CRM" && (await canAccessSpace(session, spaceId, "read"));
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

/** Khách tìm được ở ô Khách hàng của hộp Thêm thương vụ — kèm space của khách (form thương vụ mở theo space này). */
export interface QuickCreateCustomerPick extends QuickCreateCustomerOption {
  spaceId: string;
}

/**
 * Ô Khách hàng của hộp Thêm thương vụ: tìm theo tên / mã CUS (OGS-93: bỏ tìm theo Mã cũ), đúng mã đứng đầu, tối đa 20.
 * OGS-447: tìm trong space Khách hàng (Clients — mã CRM, loại CRM) người gọi XEM được (canAccessSpace "read": thành viên, Admin, CEO V6.3),
 * KHÔNG theo space được chọn sẵn để tạo thương vụ (trước đây chọn nhầm space FIN → "Không có khách nào khớp"). Chỉ khách trong phạm vi xem
 * (customerViewWhere — OGS-174). Quyền tạo thương vụ kiểm khi mở form (getQuickCreateDealForm).
 */
export async function searchQuickCreateCustomers(query: string): Promise<QuickCreateCustomerPick[]> {
  const session = await requireAuth();
  const spaces = await db.space.findMany({ where: CLIENTS_SPACE_WHERE, select: { id: true } });
  const readable = (await Promise.all(spaces.map(async (s) => ((await canAccessSpace(session, s.id, "read")) ? s.id : null)))).filter(
    (id): id is string => id !== null,
  );
  if (readable.length === 0) return [];
  const q = normalizeSearchQuery(query);
  const contains = { contains: q, mode: "insensitive" as const };
  const rows = await db.crmCustomer.findMany({
    // OGS-174: chỉ khách người gọi mở được (Manager / Staff: khách team mình hoặc mình phụ trách).
    where: {
      AND: [{ spaceId: { in: readable }, ...(q ? { OR: [{ name: contains }, { code: contains }] } : {}) }, customerViewWhere(session.user.workScope)],
    },
    select: { id: true, name: true, code: true, spaceId: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: CUSTOMER_PICK_LIMIT,
  });
  const exact = (r: QuickCreateCustomerPick) => (q && isExactCodeMatch(q, [r.code]) ? 0 : 1);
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
    db.crmCustomer.findFirst({ where: { AND: [{ id: customerId, spaceId }, customerViewWhere(session.user.workScope)] }, select: { name: true } }),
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
    select: { workItem: { select: { id: true, title: true, taskCode: true } } },
  });
  return rows.map(({ workItem: w }) => {
    const code = w.taskCode; // OGS-331: TASK-####, không khoá KEY-n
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
    // OGS-174: chỉ khách người tạo mở được (Finance: mọi khách — việc FIN; Manager / Staff: khách team mình hoặc mình phụ trách).
    where: { AND: [{ spaceId: id }, customerViewWhere(session.user.workScope)] },
    select: { id: true, name: true, code: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: CUSTOMER_LIST_LIMIT,
  });
}

/**
 * Ô Nhãn / Dự án / Dịch vụ / Deal khi đã chọn khách (space CRM): nhãn chưa ẩn của khách (OGS-171), dự án CÙNG space đã gắn khách
 * (CrmCustomerProject) người gọi xem được, dịch vụ còn dùng của space, và deal của khách trong space (security level). Khách chưa có
 * nhãn → form hiện nút "Thêm nhãn".
 */
export async function listQuickCreateCustomerTargets(
  spaceId: string,
  customerId: string,
): Promise<{ brands: QuickCreateBrandOption[]; projects: QuickCreateOption[]; services: QuickCreateOption[]; deals: QuickCreateOption[] }> {
  const session = await requireAuth();
  const id = await assertSpaceAccess(session, spaceId, "create");
  await assertCrmSpace(id);
  const customer = isId(customerId) ? await db.crmCustomer.findFirst({ where: { id: customerId, spaceId: id }, select: { id: true } }) : null;
  if (!customer) throw new ActionError(CUSTOMER_NOT_IN_SPACE);
  const [brands, projects, services, deals] = await Promise.all([
    db.customerBrand.findMany({
      where: { customerId: customer.id, archivedAt: null },
      select: { id: true, name: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: TARGET_LIMIT,
    }),
    db.spaceProject.findMany({
      where: { AND: [await readableProjectWhere(session), { spaceId: id, crmCustomerLinks: { some: { customerId: customer.id } } }] },
      select: { id: true, name: true, projectCode: true },
      orderBy: [{ projectCode: "asc" }, { name: "asc" }],
      take: TARGET_LIMIT,
    }),
    db.crmServiceCategory.findMany({ where: { spaceId: id, active: true }, select: { id: true, name: true }, orderBy: [{ order: "asc" }, { name: "asc" }], take: TARGET_LIMIT }),
    db.workItem.findMany({
      where: { AND: [readableWorkItemWhere(session), { spaceId: id, customerId: customer.id, workItemType: { name: "Deal" } }] },
      select: { id: true, title: true, dealCode: true },
      orderBy: { createdAt: "desc" },
      take: TARGET_LIMIT,
    }),
  ]);
  return {
    brands,
    projects: projects.map((p) => ({ id: p.id, label: quickCreateCodeLabel(p.projectCode, p.name) })),
    services: services.map((sv) => ({ id: sv.id, label: sv.name })),
    deals: deals.map((d) => ({ id: d.id, label: quickCreateCodeLabel(d.dealCode, d.title) })),
  };
}
