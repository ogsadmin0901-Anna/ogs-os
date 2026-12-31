// OGS-356 — Client Studio V3 (khung US0): màn "Khách hàng" (/spaces/<id>/customers) còn 4 tab ở cấp trang — Danh sách · Client 360 ·
// Working link · Công việc (?tab=list|client|links|work). THUẦN (server + client + test) — test: clients-screen-model.test.ts.
//  - Một ô chọn khách dùng chung cho cả 4 tab (?customer=): đổi tab giữ khách, không tự chọn khách đầu tiên.
//  - Link cũ (7 tab OGS-247 / hồ sơ /customers/<id>) chuyển hướng ở máy chủ sang tab mới (canonicalClientsSearch / legacyProfileHref).
//  - Quyền theo vai (bảng phần 3, Anna chốt 28/12): CEO / Admin mọi khách, mọi thao tác; Quản lý kinh doanh khách team mình + khách mình phụ
//    trách, tạo / sửa / áp mẫu; Staff như Quản lý nhưng không tạo / sửa khách, không áp mẫu; Tài chính mọi khách, tạo / sửa việc ở tab Công việc (Anna 29/12); Nhân sự 403.
//    Tab Công việc lọc theo khối việc (work_item.area — workAreaWhere): CEO mọi khối, Quản lý / Staff khối Client, Tài chính khối FIN (gồm việc
//    FIN gắn khách: area CLIENTS + workspace finance_legal).
//    Vai lấy theo nhóm vai OGS-174 (WorkViewScope) — cùng luật phạm vi khách customerViewWhere. Máy chủ kiểm lại mọi lượt gọi.

import type { Prisma } from "@prisma/client";
import type { WorkViewScope } from "@/lib/tasks/work-view-model";
import { CEO_ROLE_KEYS, FINANCE_ROLE_KEYS, type WorkAreaValue } from "@/lib/tasks/task-area-model";
import { CLIENT_STATUSES, canCreateClient, isClientStatus, type ClientStatusValue } from "@/lib/crm/client-status-model";
import { parseV63Roles, v63HasRole, type V63Role, type V63RoleInput } from "@/lib/rbac/v63-model";
import { parseGrowthSourceParam, type GrowthSource } from "@/lib/crm/growth-source-model";
import { parseClientWorkServiceParam, type ClientWorkChip } from "@/lib/crm/clients-work-model";
import { isWorkStatus, type WorkStatus } from "@/lib/work-item-status";

export const CLIENTS_TABS = ["list", "client", "links", "work"] as const;
export type ClientsTab = (typeof CLIENTS_TABS)[number];

/** Biểu tượng chữ của từng tab (mockup 2/4). */
export const CLIENTS_TAB_ICON: Readonly<Record<ClientsTab, string>> = { list: "▤", client: "◉", links: "▣", work: "☑" };

export const isClientsTab = (v: unknown): v is ClientsTab => typeof v === "string" && (CLIENTS_TABS as readonly string[]).includes(v);

/** Nhóm vai của người xem trên màn Khách hàng. "none" = không vào được (Nhân sự, người không thuộc nhóm nào) → 403. */
export type ClientsViewerKind = "ceo" | "finance" | "manager" | "staff" | "none";

/** Thao tác được làm trên màn (giao diện ẩn nút theo đây; máy chủ kiểm lại ở từng action / API). */
export interface ClientsActions {
  /** Tạo khách, tạo Nhãn hàng: CEO, Quản lý kinh doanh. */
  createClient: boolean;
  /** Sửa thông tin khách: CEO, Quản lý kinh doanh. */
  editClient: boolean;
  /** Thêm đầu mối: CEO, Quản lý kinh doanh (Staff, Tài chính không). */
  addContact: boolean;
  /** Kéo thẻ Kanban: CEO, Quản lý kinh doanh (Staff chỉ xem). */
  dragKanban: boolean;
  /** Thêm Working link: mọi vai vào được, trừ Tài chính. */
  addLink: boolean;
  /** Tạo việc: mọi vai vào được, trừ Tài chính. */
  createTask: boolean;
  /** Áp mẫu việc: CEO, Quản lý kinh doanh. */
  applyTemplate: boolean;
  /** OGS-360: tab Công việc — tick Done, kéo Kanban: mọi vai vào được, trừ Tài chính (chỉ xem). */
  editWork: boolean;
}

export interface ClientsViewer {
  kind: ClientsViewerKind;
  /** Vào được màn không (Nhân sự / không nhóm → false: trang 403, API 403). */
  canEnter: boolean;
  /** Khoá vai hiển thị (common.v63Nav.role.<khoá>) — vai chính. */
  roleKey: V63Role;
  /** OGS-329: mọi vai hiển thị (vai chính đứng đầu) — trang hiện cách nhau bằng dấu phẩy. */
  roleKeys: V63Role[];
  /** Mọi khách (CEO, Tài chính) hay khách team mình + khách mình phụ trách (Quản lý, Staff). */
  seesAllClients: boolean;
  /** = can.createClient (giữ tên cũ cho chỗ gọi cũ). */
  canCreate: boolean;
  /** = can.editClient (giữ tên cũ cho chỗ gọi cũ). */
  canManage: boolean;
  /** Thấy Đã thu / Còn phải thu (quyền money.collected.view — CEO, Tài chính). Dùng cho khối "Tổng quan danh mục" (canSeePortfolioMoney). */
  canSeeMoney: boolean;
  /**
   * OGS-398: thấy khối "Tài chính khách hàng" của Client 360 — chỉ người có vai THẬT CEO / Tài chính (v63_ceo / v63_fin / v63_finppl),
   * không xét quyền money.collected.view; Admin không có các vai đó → không thấy (canSeeClientFinance).
   */
  canSeeClientFinance: boolean;
  can: ClientsActions;
  /** Khối việc thấy ở tab Công việc; null = mọi khối (CEO). */
  workAreas: readonly WorkAreaValue[] | null;
}

const KIND_ROLE: Record<Exclude<ClientsViewerKind, "none">, V63Role> = { ceo: "ceo", finance: "fin", manager: "mgr", staff: "staff" };

const NO_ACTIONS: ClientsActions = {
  createClient: false,
  editClient: false,
  addContact: false,
  dragKanban: false,
  addLink: false,
  createTask: false,
  applyTemplate: false,
  editWork: false,
};

/**
 * Nhóm vai CHÍNH theo phạm vi xem (OGS-174) — quyết phạm vi khách (Tài chính mọi khách) và dòng tiền. Tài chính kiêm vai khác vẫn tính là
 * Tài chính ở đây; thao tác được làm và khối việc thì tính GỘP mọi nhóm (OGS-329 — clientsViewerOf).
 */
export function clientsViewerKind(scope: WorkViewScope): ClientsViewerKind {
  if (scope.kind === "all") return "ceo";
  if (scope.groups.includes("finance")) return "finance";
  if (scope.groups.includes("manager")) return "manager";
  if (scope.groups.includes("staff")) return "staff";
  return "none";
}

/** Khối việc của tab Công việc theo vai (Anna chốt 28/12: "của team nào team đó tự xem, CEO mới được xem hết"). */
export function clientsWorkAreas(kind: ClientsViewerKind): readonly WorkAreaValue[] | null {
  if (kind === "ceo") return null;
  if (kind === "finance") return ["FINANCE"];
  if (kind === "manager" || kind === "staff") return ["CLIENTS"];
  return [];
}

/** OGS-329: khối việc gộp của mọi nhóm vai (Tài chính kiêm Quản lý → khối FIN + Client). CEO → null (mọi khối). */
function scopeWorkAreas(scope: WorkViewScope): readonly WorkAreaValue[] | null {
  if (scope.kind === "all") return null;
  const out: WorkAreaValue[] = [];
  if (scope.groups.includes("finance")) out.push("FINANCE");
  if (scope.groups.includes("manager") || scope.groups.includes("staff")) out.push("CLIENTS");
  return out;
}

/**
 * Tạo việc / Áp mẫu / đổi trạng thái ở tab Công việc của Client Studio: mọi vai vào được màn (CEO, Tài chính, Quản lý, Staff — người thật).
 * Anna 29/12 10:16: Tài chính không còn chỉ xem, được tạo và sửa việc (thay luật OGS-360 mục 8 cũ). Phạm vi việc vẫn theo khối (clientsWorkAreas);
 * bot chỉ xem.
 */
export function isClientsWorkWriter(scope: WorkViewScope, isBot: boolean): boolean {
  return !isBot && clientsViewerKind(scope) !== "none";
}

/** Key role tính là vai CEO / Tài chính (v63_ceo, v63_fin, v63_finppl) — OGS-398. */
const CLIENT_FINANCE_ROLE_KEYS: readonly string[] = [...CEO_ROLE_KEYS, ...FINANCE_ROLE_KEYS];

/**
 * OGS-398 (Anna 30/12: "Chỉ có FIN & CEO"): khối "Tài chính khách hàng" của Client 360 chỉ hiện khi người dùng có vai thật CEO hoặc Tài chính
 * (gồm Tài chính & Nhân sự) — xét key role được gán (nhiều vai → có 1 vai CEO / Tài chính là đủ, TASK-0383) hoặc vai V6.3 (OGS-329: 1 vai
 * hoặc danh sách vai — có 1 vai CEO / Tài chính là đủ). KHÔNG xét quyền money.collected.view và KHÔNG tính Admin là CEO. Bot không xem.
 */
export function canSeeClientFinance(input: { roleKeys: readonly string[]; v63Role: V63RoleInput; isBot: boolean }): boolean {
  if (input.isBot) return false;
  if (input.roleKeys.some((k) => CLIENT_FINANCE_ROLE_KEYS.includes(k))) return true;
  return v63HasRole(input.v63Role, "ceo") || v63HasRole(input.v63Role, "fin");
}

/**
 * Hàm quyền chung của Client Studio: vào được không, phạm vi khách, thao tác được làm, khối việc được thấy. OGS-329: gộp quyền mọi nhóm vai
 * — có nhóm Quản lý kinh doanh (kể cả kiêm Tài chính) thì tạo / sửa khách; có Quản lý / Staff (kể cả kiêm Tài chính) thì thêm Working link.
 * Chỉ Tài chính: hồ sơ khách chỉ xem (OGS-174), không thêm link; tab Công việc tạo / sửa việc khối FIN (Anna 29/12).
 * `v63Role` = 1 vai hoặc danh sách vai V6.3 (OGS-329). `roleKeys` = key role được gán (thiếu → coi như không có vai CEO / Tài chính theo key).
 */
export function clientsViewerOf(input: {
  scope: WorkViewScope;
  isBot: boolean;
  canSeeMoney: boolean;
  v63Role: V63RoleInput;
  roleKeys?: readonly string[];
}): ClientsViewer {
  const kind = clientsViewerKind(input.scope);
  const manage = kind !== "none" && canCreateClient(input.scope, input.isBot);
  const writer = isClientsWorkWriter(input.scope, input.isBot);
  // OGS-329: có nhóm vai kinh doanh (CEO / Quản lý / Staff) — tài khoản kiêm Tài chính vẫn được thao tác của vai kinh doanh.
  const commercial = input.scope.kind === "all" || input.scope.groups.includes("manager") || input.scope.groups.includes("staff");
  const can: ClientsActions =
    kind === "none"
      ? NO_ACTIONS
      : {
          createClient: manage,
          editClient: manage,
          addContact: manage,
          dragKanban: manage,
          // Working link giữ luật cũ: chỉ Tài chính không thêm link (canAddWorkingLink) — kiêm vai kinh doanh thì thêm được (OGS-329).
          addLink: writer && commercial,
          createTask: writer,
          // Áp mẫu như Tạo việc — mọi vai vào được tab (kể cả Tài chính từ 29/12); trước OGS-360 chỉ CEO + Quản lý.
          applyTemplate: writer,
          editWork: writer,
        };
  const roles = parseV63Roles(input.v63Role);
  const roleKeys: V63Role[] = roles.length ? roles : [kind === "none" ? "ppl" : KIND_ROLE[kind]];
  return {
    kind,
    canEnter: kind !== "none",
    roleKey: roleKeys[0],
    roleKeys,
    seesAllClients: kind === "ceo" || kind === "finance",
    canCreate: can.createClient,
    canManage: can.editClient,
    canSeeMoney: kind !== "none" && input.canSeeMoney,
    canSeeClientFinance: kind !== "none" && canSeeClientFinance({ roleKeys: input.roleKeys ?? [], v63Role: input.v63Role, isBot: input.isBot }),
    can,
    workAreas: kind === "none" ? [] : scopeWorkAreas(input.scope),
  };
}

/** Workspace của việc Tài chính tạo ở Không gian Clients (OGS-171 — area CLIENTS + workspace finance_legal, việc FIN gắn khách). */
const FIN_WORKSPACE = "finance_legal";

/**
 * Việc thuộc khối được thấy không (null = mọi khối). Việc chưa có khối chỉ CEO thấy.
 * OGS-360 (Tester 29/12): khối FIN gồm việc area FINANCE VÀ việc FIN gắn khách (area CLIENTS + workspace finance_legal — việc Tài chính tạo ở tab
 * Công việc). Việc FIN gắn khách KHÔNG thuộc khối Client (Quản lý / Staff không thấy — như finClientHiddenWhere OGS-187).
 */
export function isWorkAreaVisible(areas: readonly WorkAreaValue[] | null, area: string | null | undefined, workspace?: string | null): boolean {
  if (areas === null) return true;
  if (!area) return false;
  const finClient = area === "CLIENTS" && workspace === FIN_WORKSPACE;
  if (finClient) return areas.includes("FINANCE");
  return (areas as readonly string[]).includes(area);
}

/** Điều kiện DB cùng luật isWorkAreaVisible (null = mọi khối → {}; mảng rỗng → không việc nào). */
export function workAreaWhere(areas: readonly WorkAreaValue[] | null): Prisma.WorkItemWhereInput {
  if (areas === null) return {};
  const or: Prisma.WorkItemWhereInput[] = [];
  const plain = areas.filter((a) => a !== "CLIENTS");
  if (plain.length > 0) or.push({ area: { in: [...plain] } });
  // Khối Client: bỏ việc FIN gắn khách (workspace finance_legal) — workspace null vẫn là việc Client.
  if (areas.includes("CLIENTS")) or.push({ area: "CLIENTS", OR: [{ workspace: null }, { workspace: { not: FIN_WORKSPACE } }] });
  // Khối FIN: thêm việc FIN gắn khách.
  if (areas.includes("FINANCE")) or.push({ area: "CLIENTS", workspace: FIN_WORKSPACE });
  return or.length === 0 ? { id: { in: [] } } : { OR: or };
}

// ---------- URL ----------

type Raw = string | string[] | undefined | null;
const first = (raw: Raw): string | undefined => (Array.isArray(raw) ? raw[0] : (raw ?? undefined));

/** ?tab= → tab đang mở. Không có / lạ → Danh sách (URL lạ đã được canonicalClientsSearch đổi trước). */
export function resolveClientsTab(raw: Raw): ClientsTab {
  const v = first(raw);
  return isClientsTab(v) ? v : "list";
}

/** ?customer= hợp lệ (dạng id) → id; không thì null (= Tất cả khách hàng). */
export function parseClientParam(raw: Raw): string | null {
  const v = first(raw);
  return typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : null;
}

/** Danh sách: ?view=kanban → bảng Kanban theo trạng thái; còn lại → bảng danh sách. */
export type ClientsListView = "table" | "kanban";
export const parseClientsListView = (raw: Raw): ClientsListView => (first(raw) === "kanban" ? "kanban" : "table");

/** Client 360: ?section=info → khối Thông tin & pháp lý (kèm Đầu mối); còn lại → Tổng quan. */
export type ClientSection = "overview" | "info";
export const parseClientSection = (raw: Raw): ClientSection => (first(raw) === "info" ? "info" : "overview");

/** Giá trị ?service= của tab Công việc cho chip "Tất cả". */
export const ALL_SERVICES = "all";

/**
 * OGS-360: tab Công việc — ?service= (link cũ "Vận hành thương mại" / link sau Áp mẫu) mở đúng chip: "all" → Tất cả · mã nguồn → chip đó ·
 * "other" → Khác. Thiếu / lạ → null (tab dùng lựa chọn đã lưu).
 */
export const parseWorkChip = (raw: Raw): ClientWorkChip | null => parseClientWorkServiceParam(first(raw));

/**
 * OGS-358 — tab Công việc · Danh mục việc: ?status=<trạng thái việc> chọn sẵn ô lọc Trạng thái (bấm dòng trạng thái ở Tiến độ công việc của
 * Client 360). Giá trị lạ → không lọc.
 */
export function parseWorkStatusParam(raw: Raw): WorkStatus | null {
  const v = first(raw);
  return isWorkStatus(v) ? v : null;
}

/** Đường dẫn gốc của màn Khách hàng trong 1 space. */
export const clientsBase = (spaceId: string) => `/spaces/${spaceId}/customers`;

/** Tham số thêm của 1 tab (giữ ?customer= riêng). */
export interface ClientsTabExtra {
  view?: ClientsListView | null;
  section?: ClientSection | null;
  /** Tab Công việc: chip dịch vụ mở sẵn ("all" / nguồn / "other"); null / bỏ qua = lựa chọn đã lưu. */
  service?: ClientWorkChip | null;
  /** Tab Công việc: chọn sẵn ô lọc Trạng thái (OGS-358 — bấm dòng trạng thái ở Tiến độ công việc của Client 360). */
  status?: WorkStatus | null;
}

/** Link 1 tab (luôn có ?tab=), giữ khách đang chọn ở MỌI tab. */
export function clientsTabHref(spaceId: string, tab: ClientsTab, customerId?: string | null, extra: ClientsTabExtra = {}): string {
  const q = new URLSearchParams();
  q.set("tab", tab);
  if (tab === "list" && extra.view === "kanban") q.set("view", "kanban");
  if (tab === "client" && extra.section === "info") q.set("section", "info");
  if (tab === "work" && extra.service) q.set("service", extra.service);
  if (tab === "work" && !extra.service && extra.status) q.set("status", extra.status);
  if (customerId) q.set("customer", customerId);
  return `${clientsBase(spaceId)}?${q.toString()}`;
}

/** Tab Công việc, mở đúng chip nguồn (null = Tất cả). */
export const commerceTabHref = (spaceId: string, source: GrowthSource | null, customerId?: string | null) =>
  clientsTabHref(spaceId, "work", customerId, { service: source ?? ALL_SERVICES });

/** Màn Áp mẫu việc (W08) cho 1 nguồn tăng trưởng. */
export const applyTemplateHref = (spaceId: string, source: GrowthSource) => `${clientsBase(spaceId)}/apply-template?source=${source}`;

/** Bộ tham số URL (searchParams của trang). */
export type ClientsSearch = Readonly<Record<string, string | string[] | undefined>>;

const toParams = (sp: ClientsSearch): URLSearchParams => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (v === undefined) continue;
    for (const one of Array.isArray(v) ? v : [v]) q.append(k, one);
  }
  return q;
};

/**
 * Chuyển link cũ sang dạng 4 tab (spec mục 9), giữ các tham số khác. Trả "?…" mới khi phải chuyển hướng, null khi URL đã đúng.
 *  list → list · status → list&view=kanban · overview → client · info → client&section=info · links → links · catalog → work ·
 *  commerce&source=S → work&service=S (không có nguồn → service=all) · tab lạ → list · thiếu tab → giữ nguyên (= Danh sách).
 * `pathCustomerId` = id trong đường dẫn cũ /customers/<id>: luôn chuyển, kèm customer=<id>; thiếu tab / tab lạ → Client 360.
 */
export function canonicalClientsSearch(sp: ClientsSearch, pathCustomerId?: string | null): string | null {
  const q = toParams(sp);
  const raw = q.get("tab");
  let changed = q.getAll("tab").length > 1;
  const setTab = (tab: ClientsTab) => {
    if (raw !== tab || changed) changed = true;
    q.set("tab", tab);
  };
  if (pathCustomerId) {
    q.set("customer", pathCustomerId);
    changed = true;
  }
  switch (raw) {
    case null:
      if (pathCustomerId) setTab("client");
      break;
    case "list":
    case "client":
    case "links":
    case "work":
      setTab(raw);
      break;
    case "status":
      setTab("list");
      q.set("view", "kanban");
      break;
    case "overview":
      setTab("client");
      break;
    case "info":
      setTab("client");
      q.set("section", "info");
      break;
    case "catalog":
      setTab("work");
      break;
    case "commerce": {
      setTab("work");
      q.set("service", parseGrowthSourceParam(q.get("source")) ?? ALL_SERVICES);
      q.delete("source");
      break;
    }
    default:
      // Tab lạ: màn chính → Danh sách; hồ sơ cũ (finance, deals… của hồ sơ 5 tab) → Client 360 của khách đó.
      setTab(pathCustomerId ? "client" : "list");
  }
  if (!changed) return null;
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** Link cũ hồ sơ khách /customers/<id>?tab= → màn Khách hàng 4 tab, chọn sẵn khách đó (spec mục 9). */
export function legacyProfileHref(spaceId: string, customerId: string, sp: ClientsSearch = {}): string {
  return `${clientsBase(spaceId)}${canonicalClientsSearch(sp, customerId) ?? ""}`;
}

/** Màn Tạo khách hàng (W24). */
export const clientsCreateHref = (spaceId: string) => `${clientsBase(spaceId)}/new`;

/** OGS-367: tham số mở sẵn drawer Tạo khách hàng ở màn Khách hàng (/customers/new chuyển về đây khi cờ createStudio.client bật). */
export const CLIENTS_CREATE_PARAM = "create";
export const clientsCreateDrawerHref = (spaceId: string) => `${clientsBase(spaceId)}?tab=list&${CLIENTS_CREATE_PARAM}=1`;

/** Màn Tạo Nhãn hàng (W19) — có khách đang chọn thì ô Khách hàng cha chỉ đọc. */
export function brandCreateHref(spaceId: string, customerId?: string | null): string {
  return customerId ? `${clientsBase(spaceId)}/brands/new?customer=${encodeURIComponent(customerId)}` : `${clientsBase(spaceId)}/brands/new`;
}

/** Trang Nhãn hàng (W25) của 1 nhãn. */
export const brandPagePath = (spaceId: string, customerId: string, brandId: string) => `${clientsBase(spaceId)}/${customerId}/brands/${brandId}`;

/** Bấm 1 dòng / thẻ khách ở tab Danh sách (OGS-356, spec mục 9): mở Client 360 của khách đó (không mở trang Nhãn hàng). */
export function clientRowHref(spaceId: string, row: { id: string }): string {
  return clientsTabHref(spaceId, "client", row.id);
}

/** Đường dẫn thuộc màn Khách hàng (màn chính + 2 màn tạo + Áp mẫu việc) — không có chuỗi breadcrumb, không thanh tab cũ của space. */
export function isClientsScreenPath(pathname: string): boolean {
  return /^\/spaces\/[^/]+\/customers(\/new|\/brands\/new|\/apply-template)?\/?$/.test(pathname);
}

/** Đúng màn chính Client Studio — trang tự in phần đầu (CLIENT MANAGEMENT · Khách hàng Studio) nên khung không in tiêu đề trang. */
export function isClientsStudioPath(pathname: string): boolean {
  return /^\/spaces\/[^/]+\/customers\/?$/.test(pathname);
}

/** Cả khu khách của space (màn Khách hàng, hồ sơ cũ, trang Nhãn hàng) — không hiện thanh tab cũ của space (Việc chưa xếp, Việc…). */
export function isClientsAreaPath(pathname: string): boolean {
  return /^\/spaces\/[^/]+\/customers(\/|$)/.test(pathname);
}

// ---------- Khung: ô Phạm vi khách hàng + nút chính ----------

/** Khách đang chọn có trong phạm vi người xem không: ngoài phạm vi / không tồn tại → null (ô chọn về "Tất cả khách hàng"). */
export function selectedInScope<T extends { id: string }>(rows: readonly T[], customerId: string | null): T | null {
  return customerId ? (rows.find((r) => r.id === customerId) ?? null) : null;
}

/** Nút chính góc phải theo tab + vai (spec mục 7). null = ẩn. */
export type ClientsMainAction = "createClient" | "addContact" | "addLink" | "createTask";

export function clientsMainAction(tab: ClientsTab, viewer: Pick<ClientsViewer, "can">, hasCustomer: boolean): ClientsMainAction | null {
  switch (tab) {
    case "list":
      return viewer.can.createClient ? "createClient" : null;
    case "client":
      return viewer.can.addContact && hasCustomer ? "addContact" : null;
    case "links":
      return viewer.can.addLink ? "addLink" : null;
    case "work":
      return viewer.can.createTask ? "createTask" : null;
  }
}

/** Sự kiện trình duyệt: nút chính ở đầu màn nhờ thân tab mở hộp Thêm đầu mối / Thêm link (detail = ClientsMainAction). */
export const CLIENTS_MAIN_ACTION_EVENT = "ogs:clients-main-action";
/** Sự kiện trình duyệt: nút "Bỏ lọc" — thân tab dựng lại (xoá ô tìm / bộ lọc đang gõ). */
export const CLIENTS_RESET_EVENT = "ogs:clients-reset";

// ---------- Tab Danh sách ----------

/** 1 khách trong phạm vi người xem (tab Danh sách + ô chọn Khách hàng). */
export interface ClientRow {
  id: string;
  name: string;
  code: string | null;
  status: ClientStatusValue;
  pic: { id: string; name: string } | null;
  /** Nhãn đang dùng đầu tiên (theo tên) — bấm dòng mở trang Nhãn hàng của nhãn này; null = khách chưa có nhãn. */
  firstBrandId: string | null;
}

/** Khách đang chọn ở ô "Khách hàng" (thẻ đầu tab Tổng quan). */
export interface SelectedClient {
  id: string;
  name: string;
  code: string | null;
  status: ClientStatusValue;
  picName: string | null;
}

/** Bỏ dấu + chữ thường để tìm ("thang" khớp "Thắng"). */
export function foldSearch(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/đ/gi, "d").toLowerCase().replace(/\s+/g, " ").trim();
}

/** Ô Tìm của tab Danh sách: tên khách, mã CUS, tên PIC hoặc (OGS-357) tên Nhãn hàng đang dùng — không phân biệt dấu / hoa thường. */
export function matchesClientSearch(
  row: { name: string; code: string | null; picName: string | null; brandNames?: readonly string[] },
  query: string,
): boolean {
  const q = foldSearch(query);
  if (!q) return true;
  return [row.name, row.code ?? "", row.picName ?? "", ...(row.brandNames ?? [])].some((s) => foldSearch(s).includes(q));
}

/** Ô Trạng thái: "Đang theo dõi" = mọi khách trừ Ngưng hoạt động / Đã hủy (OGS-299 — mặc định của tab Danh sách). */
export const TRACKING_STATUS_FILTER = "tracking";

/** Bộ lọc tab Danh sách (OGS-264): ô Tìm + ô Trạng thái ("" = Tất cả trạng thái, "tracking" = Đang theo dõi). */
export interface ClientListFilter {
  query: string;
  status: ClientStatusValue | "" | typeof TRACKING_STATUS_FILTER;
}

/** OGS-299: vào tab lần đầu ô Trạng thái là "Đang theo dõi". */
export const DEFAULT_CLIENT_LIST_STATUS: ClientListFilter["status"] = TRACKING_STATUS_FILTER;

/** Khách còn theo dõi (không phải Ngưng hoạt động / Đã hủy). */
export const isTrackedClientStatus = (status: string): boolean => status !== "INACTIVE" && status !== "CANCELLED";

/** Giá trị ô Trạng thái từ CustomSelect (chuỗi lạ → Tất cả). */
export function parseClientListStatus(v: string): ClientListFilter["status"] {
  if (v === TRACKING_STATUS_FILTER) return TRACKING_STATUS_FILTER;
  return isClientStatus(v) ? v : "";
}

/** Đang tìm hoặc đang lọc trạng thái (kể cả "Đang theo dõi") → dòng đếm thêm "· đang hiện n", Xuất Excel chỉ xuất các khách đang hiện. */
export const isClientListFiltered = (f: ClientListFilter): boolean => foldSearch(f.query) !== "" || f.status !== "";

function matchesStatusFilter(status: string, f: ClientListFilter["status"]): boolean {
  if (f === "") return true;
  if (f === TRACKING_STATUS_FILTER) return isTrackedClientStatus(status);
  return status === f;
}

/** Khách khớp cả ô Tìm lẫn ô Trạng thái. */
export function filterClientRows<T extends Pick<ClientRow, "name" | "code" | "status" | "pic"> & { brandNames?: readonly string[] }>(
  rows: readonly T[],
  f: ClientListFilter,
): T[] {
  return rows.filter(
    (r) =>
      matchesStatusFilter(r.status, f.status) &&
      matchesClientSearch({ name: r.name, code: r.code, picName: r.pic?.name ?? null, brandNames: r.brandNames }, f.query),
  );
}

// ---------- Sắp xếp theo cột (OGS-299) ----------

/** Dòng tab Danh sách: khách + số liệu chỉ đọc cho cột thêm của máy tính (Ngành, Số nhãn, Số dự án đang chạy). */
export interface ClientListRow extends ClientRow {
  /** Ngành của các nhãn đang dùng (không trùng, theo tên). */
  industries: string[];
  /** OGS-357: tên các nhãn đang dùng (không trùng, theo tên) — cột Nhãn + ô Tìm. */
  brandNames: string[];
  brandCount: number;
  runningProjectCount: number;
}

export const CLIENT_SORT_KEYS = ["name", "status", "pic", "industry", "brands", "projects"] as const;
export type ClientSortKey = (typeof CLIENT_SORT_KEYS)[number];
export type ClientListSort = { key: ClientSortKey; dir: "asc" | "desc" } | null;

export const isClientSortKey = (v: string): v is ClientSortKey => (CLIENT_SORT_KEYS as readonly string[]).includes(v);

/** Bấm tiêu đề cột: cột mới → tăng; bấm lại cùng cột → đảo chiều. */
export function nextClientSort(current: ClientListSort, key: ClientSortKey): ClientListSort {
  if (current?.key === key) return { key, dir: current.dir === "asc" ? "desc" : "asc" };
  return { key, dir: "asc" };
}

/** Thứ tự cột Trạng thái = thứ tự CLIENT_STATUSES (OGS-356: Đang đàm phán HĐ giữa Đang chào dịch vụ và Đang hoạt động). */
const STATUS_RANK: Readonly<Record<string, number>> = Object.fromEntries(CLIENT_STATUSES.map((s, i) => [s, i]));
const viCompare = (a: string, b: string) => a.localeCompare(b, "vi", { sensitivity: "base" });

type SortableClient = Pick<ClientRow, "name" | "code" | "status" | "pic"> & Partial<Pick<ClientListRow, "industries" | "brandCount" | "runningProjectCount">>;

/** So 2 giá trị của 1 cột; null = ô trống ("—") — luôn xếp cuối dù tăng hay giảm. */
function sortValue(row: SortableClient, key: ClientSortKey): string | number | null {
  switch (key) {
    case "name":
      return row.name;
    case "status":
      return STATUS_RANK[row.status] ?? 99;
    case "pic":
      return row.pic?.name ?? null;
    case "industry":
      return row.industries && row.industries.length > 0 ? row.industries.join(", ") : null;
    case "brands":
      return row.brandCount ?? 0;
    case "projects":
      return row.runningProjectCount ?? 0;
  }
}

/**
 * Thứ tự dòng tab Danh sách. Chưa bấm cột nào: khách còn theo dõi trước, Ngưng hoạt động / Đã hủy cuối; trong mỗi nhóm theo mã CUS
 * (compareClientRows). Đã bấm cột: theo cột đó (ô trống cuối), trùng giá trị → theo mã CUS.
 */
export function sortClientRows<T extends SortableClient>(rows: readonly T[], sort: ClientListSort): T[] {
  return [...rows].sort((a, b) => {
    if (!sort) {
      const ta = isTrackedClientStatus(a.status);
      if (ta !== isTrackedClientStatus(b.status)) return ta ? -1 : 1;
      return compareClientRows(a, b);
    }
    const va = sortValue(a, sort.key);
    const vb = sortValue(b, sort.key);
    if (va === null || vb === null) {
      if (va !== vb) return va === null ? 1 : -1;
      return compareClientRows(a, b);
    }
    const diff = typeof va === "number" && typeof vb === "number" ? va - vb : viCompare(String(va), String(vb));
    if (diff !== 0) return sort.dir === "asc" ? diff : -diff;
    return compareClientRows(a, b);
  });
}

/** Tách mã khách thành tiền tố + số (CUS001 → ["CUS", 1]); mã không có số → số = vô cực. */
function codeParts(code: string | null): [string, number] {
  const m = /^([^\d]*)(\d+)/.exec(code ?? "");
  return m ? [m[1].toUpperCase(), Number(m[2])] : [(code ?? "").toUpperCase(), Number.POSITIVE_INFINITY];
}

/** Thứ tự dòng: mã CUS tăng dần (như dữ liệu mẫu của Mockup), khách chưa có mã cuối cùng; cùng mã → theo tên. */
export function compareClientRows(a: { code: string | null; name: string }, b: { code: string | null; name: string }): number {
  if (!a.code !== !b.code) return a.code ? -1 : 1;
  const [pa, na] = codeParts(a.code);
  const [pb, nb] = codeParts(b.code);
  if (pa !== pb) return pa < pb ? -1 : 1;
  if (na !== nb) return na < nb ? -1 : 1;
  return a.name.localeCompare(b.name, "vi");
}

// ---------- Tag trạng thái (Phần 0) ----------

/**
 * Kiểu tag (viên tròn viền mảnh, chữ màu chữ thường, màu chỉ ở chấm trước chữ): chấm cam = Tạm hoãn, Chờ duyệt; chấm đỏ = Đã hủy (cả Hủy HĐ);
 * chấm xám = Đang ký hợp đồng, Đang đàm phán / review hợp đồng; còn lại nền xám nhạt, không chấm.
 */
export type ClientTagTone = "plain" | "orange" | "red" | "gray";

const CLIENT_STATUS_TONE: Readonly<Record<string, ClientTagTone>> = { NEGOTIATING: "gray", PAUSED: "orange", CANCELLED: "red" };
export const clientStatusTone = (status: string): ClientTagTone => CLIENT_STATUS_TONE[status] ?? "plain";

/** Tone của Status HĐ (theo mã CONTRACT_STATUS_CODE). */
const CONTRACT_TONE: Readonly<Record<string, ClientTagTone>> = { REVIEW: "gray", AWAITING_SIGNATURE: "gray", PAUSED: "orange", CANCELLED: "red" };
export const contractStatusTone = (code: string | null): ClientTagTone => (code ? (CONTRACT_TONE[code] ?? "plain") : "plain");

// ---------- Màn Áp mẫu việc (W08) ----------

export const CLIENT_APPLY_MSG = {
  manageDenied: "Tài chính chỉ xem, không áp được mẫu việc",
  alreadyApplied: "Mẫu này đã áp cho dự án này, không tạo trùng.",
  wrongSource: "Mẫu việc không thuộc nguồn tăng trưởng này",
} as const;
