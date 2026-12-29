import type { Prisma } from "@prisma/client";
import {
  CEO_ROLE_KEYS,
  FINANCE_ROLE_KEYS,
  isFinanceTaskReadOnly,
  MANAGER_ROLE_KEYS,
  PEOPLE_ROLE_KEYS,
  type WorkAreaValue,
  type WorkWorkspaceValue,
} from "@/lib/tasks/task-area-model";
import { v63GroupRoleKeys } from "@/lib/rbac/v63-model";

// OGS-174 — Quyền XEM việc theo Không gian (bảng quyền V6.3). Luật THUẦN (không import db) dùng chung mọi đường đọc việc:
// readableWorkItemWhere / loadVisibleWorkItem, filterVisibleWorkItems, Lịch, Tất cả việc, Việc của tôi, tìm kiếm, số đếm, API /api/v1/tasks.
// Lớp này CHỒNG LÊN luật cũ (thành viên space + Mức bảo mật + luật HR & FIN của OGS-148), không thay. Test: work-view-model.test.ts.
//
// Vai trò (spec mục 8 + Anna chốt 19/12; OGS-226 bỏ vai cũ — chỉ đọc vai V6.3): CEO = v63_ceo hoặc Admin hệ thống · Finance = v63_fin /
// v63_finppl · People = v63_ppl / v63_finppl · Manager = Commercial Manager (v63_mgr của OGS-166 — KHÔNG suy ra từ trưởng phòng HR) · Staff = người còn lại.
// Nhiều vai trò → hợp quyền. Bot (enum SYSTEM) giữ luật cũ (không áp lớp này).
//
// Team = bảng teams V6.3 (OGS-166), KHÔNG phải phòng ban HR (Anna chốt 19/12): team của người = User.team_id; team của Manager = các team
// có teams.manager_id = mình (+ team của chính mình). Team lưu trữ (archived_at) không tính. Commercial Manager không liên quan HR, HR không
// liên quan khách.
//
// Bảng quyền:
//  - Nội bộ (area INTERNAL hoặc chưa có area): CEO tất cả · Manager việc có người làm / người tạo thuộc team mình · Staff / Finance /
//    People chỉ việc mình tạo hoặc được giao.
//  - Clients (workspace client = Commercial): CEO tất cả · Manager / Staff việc của khách team mình (crm_customer.team_id) hoặc khách mình
//    phụ trách, trừ việc Riêng tư · Finance không · People không.
//  - Clients, việc FIN gắn khách (workspace finance_legal): CEO / Finance mọi khách · Manager / Staff như Clients.
//  - Finance (area FINANCE): CEO, Finance. People (area PEOPLE): CEO, People.
//  - General (area GENERAL — OGS-355): như Nội bộ (không luật riêng); người ngoài space General đã bị chặn ở lớp thành viên space.
//  - Luôn thấy: việc mình là người làm, người tạo hoặc người phụ trách Deal; việc có việc con (bảng Subtask) mình làm / tạo — việc con đi theo việc cha, không
//    mở được việc cha thì không mở được việc con của mình.
// Khách chưa gắn team: chỉ CEO, Finance và người phụ trách khách thấy. work_item.team_id (OGS-171) đang trỏ phòng ban HR nên KHÔNG dùng ở
// đây (khác danh mục với teams).

export type ViewGroup = "ceo" | "finance" | "people" | "manager" | "staff";

/** Dữ liệu người xem nạp từ DB (mỗi lượt đọc nạp lại — đổi team / vai trò có hiệu lực ngay). */
export interface ViewerFacts {
  userId: string;
  /** Admin hệ thống: enum ADMIN hoặc role có isAdmin — tính là CEO. */
  isAdmin: boolean;
  /** Tài khoản bot (enum SYSTEM): giữ luật cũ. */
  isBot: boolean;
  /** Key các role toàn app được gán (gồm role v63_* đồng bộ theo User.v63_role). */
  roleKeys: readonly string[];
  /** Team V6.3 của người (User.team_id, team chưa lưu trữ). */
  teamId: string | null;
  /** Các team (chưa lưu trữ) người này là Manager (teams.manager_id). */
  managedTeamIds: readonly string[];
}

/** Phạm vi xem đã tính sẵn — gắn vào session mỗi lượt xác thực. "all" = không giới hạn thêm (CEO / Admin / bot). */
export type WorkViewScope =
  | {
      kind: "all";
      /** Team của người (gán cho khách người này tạo). Bot / không có team → null. */
      ownTeamId?: string | null;
      /** OGS-201: CEO không kèm vai Finance, không phải Admin → việc Không gian Finance chỉ xem / duyệt (isFinanceTaskReadOnly). */
      finTaskReadOnly?: boolean;
      /**
       * OGS-374: có vai CEO V6.3 (Admin không tự có) → xem / sửa / xoá Task, Project ở mọi space (src/lib/ceo-power-model.ts). Bot / agent /
       * MCP bị loại ở nơi dùng (isCeoCaller).
       */
      ceo?: boolean;
    }
  | {
      kind: "limited";
      userId: string;
      groups: readonly ViewGroup[];
      /** Team dùng cho khách / việc Clients: Manager → team mình quản lý + team mình; Staff → team mình. */
      clientTeamIds: readonly string[];
      /** Team dùng cho Nội bộ: chỉ Manager (team mình quản lý + team mình). */
      internalTeamIds: readonly string[];
      /** Team của người xem — gán cho khách người này tạo. */
      ownTeamId: string | null;
    };

export const ALL_VIEW_SCOPE: WorkViewScope = { kind: "all" };

/**
 * Nhóm vai trò theo spec mục 8. Cùng cách gộp với allowedAreas (OGS-171): Manager = có role v63_mgr; có role khác kế toán / HR Admin /
 * Commercial Manager (hoặc chưa có role nào) → thêm Staff; nhiều vai trò → hợp quyền.
 */
export function viewGroupsOf(input: { isAdmin: boolean; roleKeys: readonly string[] }): ViewGroup[] {
  if (input.isAdmin || input.roleKeys.some((k) => CEO_ROLE_KEYS.includes(k))) return ["ceo"];
  const groups: ViewGroup[] = [];
  if (input.roleKeys.some((k) => FINANCE_ROLE_KEYS.includes(k))) groups.push("finance");
  if (input.roleKeys.some((k) => PEOPLE_ROLE_KEYS.includes(k))) groups.push("people");
  if (input.roleKeys.some((k) => MANAGER_ROLE_KEYS.includes(k))) groups.push("manager");
  const special = new Set([...FINANCE_ROLE_KEYS, ...PEOPLE_ROLE_KEYS, ...MANAGER_ROLE_KEYS]);
  // OGS-226: có vai V6.3 → chỉ xét role v63_* (vai cũ như Kế toán / HR không còn kéo thêm nhóm Staff).
  const groupKeys = v63GroupRoleKeys(input.roleKeys);
  if (groupKeys.length === 0 || groupKeys.some((k) => !special.has(k))) groups.push("staff");
  return groups;
}

export function workViewScopeOf(facts: ViewerFacts): WorkViewScope {
  if (facts.isBot) return ALL_VIEW_SCOPE;
  const groups = viewGroupsOf({ isAdmin: facts.isAdmin, roleKeys: facts.roleKeys });
  const isManager = groups.includes("manager");
  // Manager chưa là thành viên team nào nhưng quản lý đúng 1 team → coi team đó là team của mình (khách mới tạo nhận team này).
  const ownTeamId = facts.teamId ?? (isManager && facts.managedTeamIds.length === 1 ? facts.managedTeamIds[0] : null);
  if (groups.includes("ceo")) {
    const finTaskReadOnly = isFinanceTaskReadOnly({ isAdmin: facts.isAdmin, roleKeys: facts.roleKeys });
    const scope: WorkViewScope = finTaskReadOnly ? { kind: "all", ownTeamId, finTaskReadOnly } : { kind: "all", ownTeamId };
    return facts.roleKeys.some((k) => CEO_ROLE_KEYS.includes(k)) ? { ...scope, ceo: true } : scope;
  }
  const own = facts.teamId ? [facts.teamId] : [];
  const managed = isManager ? [...new Set([...facts.managedTeamIds, ...own])].sort() : [];
  const clientTeamIds = isManager ? managed : groups.includes("staff") ? own : [];
  return { kind: "limited", userId: facts.userId, groups, clientTeamIds, internalTeamIds: managed, ownTeamId };
}

// ---------- Việc ----------

/** Dữ kiện của 1 việc để quyết người xem thấy hay không (cùng luật với workViewWhere). */
export interface ViewItemFacts {
  area: WorkAreaValue | null;
  workspace: WorkWorkspaceValue | null;
  assigneeId: string | null;
  reporterId: string | null;
  /** Người phụ trách Deal (cột ownerId) — tính như người làm. */
  ownerId?: string | null;
  /** Riêng tư = việc có Mức bảo mật. */
  isPrivate: boolean;
  /** Team V6.3 (User.team_id) của người làm / người tạo. */
  assigneeTeamId: string | null;
  reporterTeamId: string | null;
  /** team_id của từng khách của việc — khách gắn (bảng gắn khách) + khách của Deal (null = khách chưa gắn team). */
  customerTeamIds: readonly (string | null)[];
  /** Người phụ trách của từng khách gắn với việc — người phụ trách luôn tính là team của khách đó. */
  customerOwnerIds: readonly (string | null)[];
  /** Người làm / người tạo của các việc con (bảng Subtask) — việc con không có Không gian riêng, đi theo việc cha. */
  subtaskPeopleIds?: readonly (string | null)[];
}

const has = (scope: Extract<WorkViewScope, { kind: "limited" }>, g: ViewGroup) => scope.groups.includes(g);

/** Người xem thấy việc này không (xét riêng lớp V6.3 — thành viên space / Mức bảo mật / HR & FIN kiểm ở chỗ khác). */
export function canViewWorkItem(scope: WorkViewScope, item: ViewItemFacts): boolean {
  if (scope.kind === "all") return true;
  if (item.assigneeId === scope.userId || item.reporterId === scope.userId || item.ownerId === scope.userId) return true;
  if (item.subtaskPeopleIds?.includes(scope.userId)) return true;
  const area = item.area ?? "INTERNAL";
  if (area === "FINANCE") return has(scope, "finance");
  if (area === "PEOPLE") return has(scope, "people");
  if (area === "CLIENTS") {
    if (item.workspace === "finance_legal" && has(scope, "finance")) return true;
    if (!has(scope, "manager") && !has(scope, "staff")) return false;
    if (item.isPrivate) return false;
    if (item.customerOwnerIds.includes(scope.userId)) return true;
    return item.customerTeamIds.some((t) => t !== null && scope.clientTeamIds.includes(t));
  }
  if (!has(scope, "manager")) return false;
  const teams = scope.internalTeamIds;
  return [item.assigneeTeamId, item.reporterTeamId].some((t) => t !== null && teams.includes(t));
}

/**
 * Điều kiện Prisma cùng luật canViewWorkItem. {} = không giới hạn (CEO / Admin / bot). Luôn gộp bằng AND với luật cũ.
 */
export function workViewWhere(scope: WorkViewScope): Prisma.WorkItemWhereInput {
  if (scope.kind === "all") return {};
  const uid = scope.userId;
  const or: Prisma.WorkItemWhereInput[] = [
    { assigneeId: uid },
    { reporterId: uid },
    { ownerId: uid },
    { subtasks: { some: { OR: [{ assigneeId: uid }, { reporterId: uid }] } } },
  ];
  if (has(scope, "finance")) or.push({ area: "FINANCE" }, { area: "CLIENTS", workspace: "finance_legal" });
  if (has(scope, "people")) or.push({ area: "PEOPLE" });
  if (has(scope, "manager") || has(scope, "staff")) {
    const teams = scope.clientTeamIds;
    const customer: Prisma.CrmCustomerWhereInput[] = [{ ownerId: uid }];
    if (teams.length > 0) customer.push({ teamId: { in: [...teams] } });
    const ofItem: Prisma.WorkItemWhereInput[] = [
      // Khách của việc: bảng gắn khách (việc khách — OGS-61 / OGS-171) hoặc cột customerId (Deal).
      { crmCustomerLinks: { some: { customer: { OR: customer } } } },
      { customer: { is: { OR: customer } } },
    ];
    or.push({ area: "CLIENTS", securityLevelId: null, OR: ofItem });
  }
  if (has(scope, "manager") && scope.internalTeamIds.length > 0) {
    const inTeams: Prisma.UserWhereInput = { teamId: { in: [...scope.internalTeamIds] } };
    or.push({
      // OGS-355: General xem như OS (canViewWorkItem: area khác FINANCE / PEOPLE / CLIENTS đi chung nhánh Nội bộ).
      AND: [{ OR: [{ area: "INTERNAL" }, { area: "GENERAL" }, { area: null }] }, { OR: [{ assignee: { is: inTeams } }, { reporter: { is: inTeams } }] }],
    });
  }
  return { AND: [{ OR: or }] };
}

// ---------- Hồ sơ khách ----------

/**
 * Người xem mở được hồ sơ khách không: CEO / Finance mọi khách; Manager / Staff khách gắn team mình (team_id của khách) hoặc mình phụ trách;
 * People không. Khách chưa gắn team: chỉ CEO, Finance, người phụ trách.
 */
export function canOpenCustomer(scope: WorkViewScope, customer: { ownerId: string | null; teamId: string | null }): boolean {
  if (scope.kind === "all") return true;
  if (has(scope, "finance")) return true;
  if (!has(scope, "manager") && !has(scope, "staff")) return false;
  if (customer.ownerId === scope.userId) return true;
  return customer.teamId !== null && scope.clientTeamIds.includes(customer.teamId);
}

/** Điều kiện Prisma cùng luật canOpenCustomer. {} = không giới hạn. */
export function customerViewWhere(scope: WorkViewScope): Prisma.CrmCustomerWhereInput {
  if (scope.kind === "all" || has(scope, "finance")) return {};
  if (!has(scope, "manager") && !has(scope, "staff")) return { AND: [{ id: { in: [] } }] };
  const or: Prisma.CrmCustomerWhereInput[] = [{ ownerId: scope.userId }];
  if (scope.clientTeamIds.length > 0) or.push({ teamId: { in: [...scope.clientTeamIds] } });
  return { AND: [{ OR: or }] };
}

/**
 * OGS-170 — dự án gắn khách (bảng nối crm_customer_project) chỉ xem được khi ít nhất 1 khách gắn dự án nằm trong phạm vi xem khách
 * (canOpenCustomer). Dự án không gắn khách → true (giữ luật xem dự án hiện có). Dùng cho API agent /projects và /projects/:id.
 */
export function canViewCustomerProject(scope: WorkViewScope, customers: readonly { ownerId: string | null; teamId: string | null }[]): boolean {
  return customers.length === 0 || customers.some((c) => canOpenCustomer(scope, c));
}

/** Điều kiện Prisma cùng luật canViewCustomerProject. {} = không giới hạn. Luôn gộp bằng AND với luật xem dự án hiện có. */
export function customerProjectViewWhere(scope: WorkViewScope): Prisma.SpaceProjectWhereInput {
  const customer = customerViewWhere(scope);
  if (Object.keys(customer).length === 0) return {};
  return { OR: [{ crmCustomerLinks: { none: {} } }, { crmCustomerLinks: { some: { customer } } }] };
}

/**
 * team_id gán cho khách MỚI do người này tạo (Anna chốt 19/12): team của người tạo theo bảng teams (User.team_id; Manager chưa vào team
 * nào mà quản lý đúng 1 team → team đó). Bot / người không có team → null (CEO / Admin gắn team sau ở hồ sơ khách).
 */
export function newCustomerTeamId(scope: WorkViewScope): string | null {
  return scope.ownTeamId ?? null;
}

/**
 * Ai gắn / đổi nhóm phụ trách (team_id) của khách: chỉ CEO / Admin hệ thống (Anna chốt 19/12 — CEO hoặc Admin gắn team cho khách cũ).
 * Bot (phạm vi "all" vì giữ luật cũ) không được.
 */
export function canSetCustomerTeam(scope: WorkViewScope, isBot: boolean): boolean {
  return scope.kind === "all" && !isBot;
}

/**
 * OGS-201: mức quyền trên 1 việc Không gian Finance bị chặn với CEO chỉ xem (finTaskReadOnly): tạo / sửa / xoá (kể cả "của mình") và
 * quản trị space. Xem, bình luận, duyệt (decideTaskReview chỉ cần xem) vẫn được.
 */
export const FIN_TASK_WRITE_KEYS: readonly string[] = ["issue.create", "issue.edit", "issue.edit_own", "issue.delete", "issue.delete_own", "space.manage"];

/** Người xem bị chặn ghi việc ở Không gian `area` với quyền `permissionKey` (đã quy về key space — resolveSpacePermission). */
export function finTaskWriteBlocked(scope: WorkViewScope | undefined, area: string | null | undefined, permissionKey: string): boolean {
  return area === "FINANCE" && scope?.kind === "all" && scope.finTaskReadOnly === true && FIN_TASK_WRITE_KEYS.includes(permissionKey);
}

/**
 * Finance chỉ đọc hồ sơ khách (OGS-174). OGS-329 (gộp quyền nhiều vai): kiêm Quản lý kinh doanh / Nhân viên kinh doanh thì không còn
 * chỉ đọc — quyền sửa theo vai kinh doanh (customer.edit / edit_own của space). Chỉ có Finance (kể cả Tài chính & Nhân sự) vẫn chỉ đọc.
 */
export function isCustomerReadOnly(scope: WorkViewScope): boolean {
  return scope.kind === "limited" && has(scope, "finance") && !has(scope, "manager") && !has(scope, "staff");
}

/** Quyền space thuộc nhóm SỬA hồ sơ khách (Finance bị chặn): customer.* trừ các quyền xem / xuất. */
export function isCustomerWriteKey(key: string): boolean {
  return key.startsWith("customer.") && !key.endsWith(".view") && key !== "customer.export";
}

// ---------- Ngữ cảnh tối thiểu (spec mục 7) ----------

/**
 * Trường Deal / tài chính của việc bị bỏ ở MÁY CHỦ khi người xem không mở được hồ sơ khách của việc (Staff được giao việc của khách
 * team khác): chỉ còn tên khách. Dùng cho getWorkItem (panel chi tiết việc).
 */
export const DEAL_CONTEXT_FIELDS = [
  "dealValue", "profit", "quantity", "currency", "probability", "paymentDate", "installDate", "stageId", "stage", "leadSourceId",
  "leadById", "leadDate", "referrerName", "serviceCategoryId", "channel", "expectedCloseDate", "followUpDate",
  "nextAction", "quoteUrl", "quoteVersion", "lossReason", "nmvTarget", "approvedBudget", "measureFrom", "measureTo", "handoverProjectId",
] as const;

const DEAL_CONTEXT_SET = new Set<string>(DEAL_CONTEXT_FIELDS);

/**
 * Bản việc chỉ còn ngữ cảnh tối thiểu: các trường Deal / tài chính = null, khách chỉ còn id + tên, lịch sử bỏ các dòng đổi trường Deal.
 * Không đổi kiểu (client vẫn nhận cùng shape).
 */
export function withMinimalCustomerContext<T extends object>(item: T): T {
  const out = { ...item } as Record<string, unknown>;
  for (const key of DEAL_CONTEXT_FIELDS) if (key in out) out[key] = null;
  const customer = out.customer as { id?: unknown; name?: unknown } | null | undefined;
  if (customer && typeof customer === "object") out.customer = { id: customer.id, name: customer.name, company: null };
  if (Array.isArray(out.activities)) {
    out.activities = (out.activities as { field?: unknown }[]).filter((a) => typeof a.field !== "string" || !DEAL_CONTEXT_SET.has(a.field));
  }
  return out as T;
}

/** Câu lỗi (đã đăng ký ở src/i18n/server-error-sources.ts — banKhongCoQuyenMoHoSoKhach, chiCeoHoacAdminGanNhom, nhomPhuTrachKhongTonTai). */
export const WORK_VIEW_MSG = {
  customerDenied: "Bạn không có quyền mở hồ sơ khách này — khách thuộc nhóm khác",
  customerTeamDenied: "Chỉ CEO hoặc Admin được gắn nhóm phụ trách cho khách",
  customerTeamNotFound: "Nhóm phụ trách không tồn tại hoặc đã ngừng dùng — chọn nhóm khác",
} as const;
