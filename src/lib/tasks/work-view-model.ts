import type { Prisma } from "@prisma/client";
import {
  CEO_ROLE_KEY,
  FINANCE_ROLE_KEYS,
  MANAGER_ROLE_KEYS,
  PEOPLE_ROLE_KEYS,
  type WorkAreaValue,
  type WorkWorkspaceValue,
} from "@/lib/tasks/task-area-model";

// OGS-174 — Quyền XEM việc theo Không gian (bảng quyền V6.3). Luật THUẦN (không import db) dùng chung mọi đường đọc việc:
// readableWorkItemWhere / loadVisibleWorkItem, filterVisibleWorkItems, Lịch, Tất cả việc, Việc của tôi, tìm kiếm, số đếm, API /api/v1/tasks.
// Lớp này CHỒNG LÊN luật cũ (thành viên space + Mức bảo mật + luật HR & FIN của OGS-148), không thay. Test: work-view-model.test.ts.
//
// Vai trò (spec mục 8 + Anna chốt 19/12): CEO = role "ceo" hoặc Admin hệ thống · Finance = kế toán · People = HR Admin · Manager = vai
// Commercial Manager (role "commercial_manager", gán ở Tài khoản & quyền — KHÔNG suy ra từ trưởng phòng) · Staff = người còn lại.
// Nhiều vai trò → hợp quyền. Bot (enum SYSTEM) giữ luật cũ (không áp lớp này).
//
// Bảng quyền:
//  - Nội bộ (area INTERNAL hoặc chưa có area): CEO tất cả · Manager việc gắn team mình, hoặc người làm / người tạo thuộc team mình ·
//    Staff / Finance / People chỉ việc mình tạo hoặc được giao.
//  - Clients (workspace client = Commercial): CEO tất cả · Manager / Staff việc của khách team mình (team_id của khách) hoặc việc gắn
//    team mình (team_id của việc), trừ việc Riêng tư · Finance không · People không.
//  - Clients, việc FIN gắn khách (workspace finance_legal): CEO / Finance mọi khách · Manager / Staff như Clients.
//  - Finance (area FINANCE): CEO, Finance. People (area PEOPLE): CEO, People.
//  - Luôn thấy: việc mình là người làm, người tạo hoặc người phụ trách Deal; việc có việc con (bảng Subtask) mình làm / tạo — việc con đi theo việc cha, không
//    mở được việc cha thì không mở được việc con của mình.
// Team gắn trên TỪNG khách (crm_customer.team_id) và TỪNG việc (work_item.team_id) — Anna chốt 16/12 và 19/12, không suy ra từ phòng ban
// của người phụ trách. Khách chưa gắn team: chỉ CEO, Finance và người phụ trách khách thấy. Người phụ trách khách luôn thấy khách mình.
// Team của người = phòng ban chính (hồ sơ nhân viên). Staff: phòng đó. Manager: phòng đó + các phòng con.

export type ViewGroup = "ceo" | "finance" | "people" | "manager" | "staff";

/** Dữ liệu người xem nạp từ DB (mỗi lượt đọc nạp lại — đổi phòng ban / vai trò có hiệu lực ngay). */
export interface ViewerFacts {
  userId: string;
  /** Admin hệ thống: enum ADMIN hoặc role có isAdmin — tính là CEO. */
  isAdmin: boolean;
  /** Tài khoản bot (enum SYSTEM): giữ luật cũ. */
  isBot: boolean;
  /** Key các role toàn app được gán. */
  roleKeys: readonly string[];
  /** Phòng ban chính (sơ đồ HR) = team của người. */
  primaryDeptId: string | null;
  /** Cây phòng ban (chỉ cần khi là Manager — tính phòng con). */
  departments: readonly { id: string; parentId: string | null }[];
}

/** Phạm vi xem đã tính sẵn — gắn vào session mỗi lượt xác thực. "all" = không giới hạn thêm (CEO / Admin / bot). */
export type WorkViewScope =
  | { kind: "all" }
  | {
      kind: "limited";
      userId: string;
      groups: readonly ViewGroup[];
      /** Team dùng cho khách / việc Clients: Manager → phòng ban chính + phòng con; Staff → phòng ban chính. */
      clientTeamIds: readonly string[];
      /** Team dùng cho Nội bộ: chỉ Manager (phòng ban chính + phòng con). */
      internalTeamIds: readonly string[];
      /** Phòng ban chính của người xem — gán cho khách người này tạo (Manager / Staff). */
      ownTeamId: string | null;
    };

export const ALL_VIEW_SCOPE: WorkViewScope = { kind: "all" };

/**
 * Nhóm vai trò theo spec mục 8. Cùng cách gộp với allowedAreas (OGS-171): Manager = có role commercial_manager; có role khác kế toán /
 * HR Admin / Commercial Manager (hoặc chưa có role nào) → thêm Staff; nhiều vai trò → hợp quyền.
 */
export function viewGroupsOf(input: { isAdmin: boolean; roleKeys: readonly string[] }): ViewGroup[] {
  if (input.isAdmin || input.roleKeys.includes(CEO_ROLE_KEY)) return ["ceo"];
  const groups: ViewGroup[] = [];
  if (input.roleKeys.some((k) => FINANCE_ROLE_KEYS.includes(k))) groups.push("finance");
  if (input.roleKeys.some((k) => PEOPLE_ROLE_KEYS.includes(k))) groups.push("people");
  if (input.roleKeys.some((k) => MANAGER_ROLE_KEYS.includes(k))) groups.push("manager");
  const special = new Set([...FINANCE_ROLE_KEYS, ...PEOPLE_ROLE_KEYS, ...MANAGER_ROLE_KEYS]);
  if (input.roleKeys.length === 0 || input.roleKeys.some((k) => !special.has(k))) groups.push("staff");
  return groups;
}

/** Các phòng `rootIds` + mọi phòng con cháu (chịu được dữ liệu vòng lặp). */
export function deptSubtree(rootIds: readonly string[], departments: readonly { id: string; parentId: string | null }[]): string[] {
  const children = new Map<string, string[]>();
  for (const d of departments) {
    if (!d.parentId) continue;
    const list = children.get(d.parentId) ?? [];
    list.push(d.id);
    children.set(d.parentId, list);
  }
  const seen = new Set<string>();
  const stack = [...rootIds];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(children.get(id) ?? []));
  }
  return [...seen].sort();
}

export function workViewScopeOf(facts: ViewerFacts): WorkViewScope {
  if (facts.isBot) return ALL_VIEW_SCOPE;
  const groups = viewGroupsOf({ isAdmin: facts.isAdmin, roleKeys: facts.roleKeys });
  if (groups.includes("ceo")) return ALL_VIEW_SCOPE;
  const own = facts.primaryDeptId ? [facts.primaryDeptId] : [];
  const managed = groups.includes("manager") ? deptSubtree(own, facts.departments) : [];
  const clientTeamIds = groups.includes("manager") ? managed : groups.includes("staff") ? own : [];
  return { kind: "limited", userId: facts.userId, groups, clientTeamIds, internalTeamIds: managed, ownTeamId: facts.primaryDeptId };
}

// ---------- Việc ----------

/** Dữ kiện của 1 việc để quyết người xem thấy hay không (cùng luật với workViewWhere). */
export interface ViewItemFacts {
  area: WorkAreaValue | null;
  workspace: WorkWorkspaceValue | null;
  teamId: string | null;
  assigneeId: string | null;
  reporterId: string | null;
  /** Người phụ trách Deal (cột ownerId) — tính như người làm. */
  ownerId?: string | null;
  /** Riêng tư = việc có Mức bảo mật. */
  isPrivate: boolean;
  /** Phòng ban chính của người làm / người tạo. */
  assigneeDeptId: string | null;
  reporterDeptId: string | null;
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
    return [item.teamId, ...item.customerTeamIds].some((t) => t !== null && scope.clientTeamIds.includes(t));
  }
  if (!has(scope, "manager")) return false;
  const teams = scope.internalTeamIds;
  return [item.teamId, item.assigneeDeptId, item.reporterDeptId].some((t) => t !== null && teams.includes(t));
}

/** Điều kiện Prisma trên User: phòng ban chính thuộc `ids`. */
function userInDepts(ids: readonly string[]): Prisma.UserWhereInput {
  return { employee: { is: { departmentId: { in: [...ids] } } } };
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
    if (teams.length > 0) ofItem.push({ teamId: { in: [...teams] } });
    or.push({ area: "CLIENTS", securityLevelId: null, OR: ofItem });
  }
  if (has(scope, "manager") && scope.internalTeamIds.length > 0) {
    const teams = scope.internalTeamIds;
    or.push({
      AND: [
        { OR: [{ area: "INTERNAL" }, { area: null }] },
        { OR: [{ teamId: { in: [...teams] } }, { assignee: { is: userInDepts(teams) } }, { reporter: { is: userInDepts(teams) } }] },
      ],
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
 * team_id gán cho khách MỚI do người này tạo (OGS-170 / OGS-174): Manager / Staff → phòng ban chính của người tạo (để còn thấy khách
 * mình vừa tạo theo team); CEO / Admin / bot / người không có phòng → null (CEO / Admin gắn team sau ở hồ sơ khách).
 */
export function newCustomerTeamId(scope: WorkViewScope): string | null {
  if (scope.kind === "all") return null;
  return has(scope, "manager") || has(scope, "staff") ? scope.ownTeamId : null;
}

/**
 * Ai gắn / đổi nhóm phụ trách (team_id) của khách: chỉ CEO / Admin hệ thống (Anna chốt 19/12 — CEO hoặc Admin gắn team cho khách cũ).
 * Bot (phạm vi "all" vì giữ luật cũ) không được.
 */
export function canSetCustomerTeam(scope: WorkViewScope, isBot: boolean): boolean {
  return scope.kind === "all" && !isBot;
}

/** Finance chỉ đọc hồ sơ khách (kể cả khi có thêm vai trò khác). */
export function isCustomerReadOnly(scope: WorkViewScope): boolean {
  return scope.kind === "limited" && has(scope, "finance");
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
