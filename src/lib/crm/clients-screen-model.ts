// OGS-247 — màn "Khách hàng" theo Mockup V6.3 (W06): 6 tab ở CẤP TRANG của không gian Clients (/spaces/<id>/customers?tab=&customer=).
// THUẦN (server + client + test) — test: clients-screen-model.test.ts.
//  - Thứ tự tab: Danh sách · Tình trạng · Tổng quan · Thông tin & Đầu mối · Working link (OGS-271) · Danh mục việc · Vận hành thương mại.
//    Không ?tab → Danh sách.
//  - Vai (spec mục 8): CEO mọi khách, 6 tab, tạo được; Finance mọi khách, chỉ xem, 5 tab (không Vận hành thương mại — mở link thẳng tab đó
//    → Tổng quan); Commercial Manager khách đội mình, 6 tab, tạo được; Commercial Staff khách đội mình, 6 tab, không tạo; People không vào.
//    Vai lấy theo nhóm vai của OGS-174 (WorkViewScope) — cùng luật phạm vi khách customerViewWhere. Máy chủ kiểm lại mọi thao tác ghi.
//  - Khách đang chọn (?customer=) dùng chung cho 4 tab Tổng quan · Thông tin & Đầu mối · Working link · Danh mục việc: link đổi giữa các tab
//    này giữ ?customer=.

import type { WorkViewScope } from "@/lib/tasks/work-view-model";
import { canCreateClient, isClientStatus, type ClientStatusValue } from "@/lib/crm/client-status-model";
import type { V63Role } from "@/lib/rbac/v63-model";
import type { GrowthSource } from "@/lib/crm/growth-source-model";

export const CLIENTS_TABS = ["list", "status", "overview", "info", "links", "catalog", "commerce"] as const;
export type ClientsTab = (typeof CLIENTS_TABS)[number];

/** Tab có ô chọn "Khách hàng" dùng chung (giữ ?customer= khi đổi qua lại). */
export const CUSTOMER_SCOPED_TABS: readonly ClientsTab[] = ["overview", "info", "links", "catalog"];

export const isClientsTab = (v: unknown): v is ClientsTab => typeof v === "string" && (CLIENTS_TABS as readonly string[]).includes(v);

/** Nhóm vai của người xem trên màn Khách hàng. "none" = không vào được (People, người không thuộc nhóm nào). */
export type ClientsViewerKind = "ceo" | "finance" | "manager" | "staff" | "none";

export interface ClientsViewer {
  kind: ClientsViewerKind;
  /** Khoá vai hiển thị ở dòng nhỏ đầu trang (common.v63Nav.role.<khoá>). */
  roleKey: V63Role;
  /** Mọi khách (CEO, Finance) hay khách đội mình (Manager, Staff). */
  seesAllClients: boolean;
  /** Tạo khách, tạo Nhãn hàng (CEO, Commercial Manager — canCreateClient). */
  canCreate: boolean;
  /** Sửa thông tin khách, thêm đầu mối, áp mẫu việc: chỉ CEO và Commercial Manager. */
  canManage: boolean;
  /** Thấy Đã thu / Còn phải thu (quyền money.collected.view — CEO, Finance). */
  canSeeMoney: boolean;
  /** Thấy tab Vận hành thương mại (CEO, Manager, Staff — không Finance). */
  canSeeCommerce: boolean;
}

const KIND_ROLE: Record<Exclude<ClientsViewerKind, "none">, V63Role> = { ceo: "ceo", finance: "fin", manager: "mgr", staff: "staff" };

/** Nhóm vai theo phạm vi xem (OGS-174). Finance kiêm vai khác vẫn tính là Finance (chỉ đọc hồ sơ khách — isCustomerReadOnly). */
export function clientsViewerKind(scope: WorkViewScope): ClientsViewerKind {
  if (scope.kind === "all") return "ceo";
  if (scope.groups.includes("finance")) return "finance";
  if (scope.groups.includes("manager")) return "manager";
  if (scope.groups.includes("staff")) return "staff";
  return "none";
}

export function clientsViewerOf(input: { scope: WorkViewScope; isBot: boolean; canSeeMoney: boolean; v63Role: V63Role | null }): ClientsViewer {
  const kind = clientsViewerKind(input.scope);
  const canCreate = kind !== "none" && canCreateClient(input.scope, input.isBot);
  return {
    kind,
    roleKey: input.v63Role ?? (kind === "none" ? "ppl" : KIND_ROLE[kind]),
    seesAllClients: kind === "ceo" || kind === "finance",
    canCreate,
    canManage: canCreate,
    canSeeMoney: input.canSeeMoney,
    canSeeCommerce: kind === "ceo" || kind === "manager" || kind === "staff",
  };
}

/** Tab người xem thấy, đúng thứ tự Mockup (Finance không có Vận hành thương mại; People không có tab nào). */
export function visibleClientsTabs(viewer: Pick<ClientsViewer, "kind" | "canSeeCommerce">): ClientsTab[] {
  if (viewer.kind === "none") return [];
  return CLIENTS_TABS.filter((t) => t !== "commerce" || viewer.canSeeCommerce);
}

type Raw = string | string[] | undefined | null;
const first = (raw: Raw): string | undefined => (Array.isArray(raw) ? raw[0] : (raw ?? undefined));

/**
 * ?tab= → tab đang mở. Không có / lạ → Danh sách. Tab người xem không được thấy (Finance mở thẳng Vận hành thương mại) → Tổng quan (spec
 * mục 9), máy chủ không dựng nội dung tab đó.
 */
export function resolveClientsTab(raw: Raw, visible: readonly ClientsTab[]): ClientsTab {
  const v = first(raw);
  if (!isClientsTab(v)) return "list";
  if (visible.includes(v)) return v;
  return "overview";
}

/** ?customer= hợp lệ (dạng id) → id; không thì null (= Tất cả khách hàng). */
export function parseClientParam(raw: Raw): string | null {
  const v = first(raw);
  return typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : null;
}

/** Đường dẫn gốc của màn Khách hàng trong 1 space. */
export const clientsBase = (spaceId: string) => `/spaces/${spaceId}/customers`;

/**
 * Link 1 tab. Danh sách = đường dẫn gốc (không ?tab). Khách đang chọn chỉ đi kèm 3 tab dùng chung ô chọn Khách hàng; tab con theo nguồn
 * tăng trưởng (?source=) chỉ đi kèm tab Vận hành thương mại.
 */
export function clientsTabHref(spaceId: string, tab: ClientsTab, customerId?: string | null, source?: GrowthSource | null): string {
  const q = new URLSearchParams();
  if (tab !== "list") q.set("tab", tab);
  if (customerId && CUSTOMER_SCOPED_TABS.includes(tab)) q.set("customer", customerId);
  if (source && tab === "commerce") q.set("source", source);
  const s = q.toString();
  return s ? `${clientsBase(spaceId)}?${s}` : clientsBase(spaceId);
}

/** Tab Vận hành thương mại, đúng tab con của nguồn (null = Tất cả). */
export const commerceTabHref = (spaceId: string, source: GrowthSource | null) => clientsTabHref(spaceId, "commerce", null, source);

/** Màn Áp mẫu việc (W08) cho 1 nguồn tăng trưởng. */
export const applyTemplateHref = (spaceId: string, source: GrowthSource) => `${clientsBase(spaceId)}/apply-template?source=${source}`;

/**
 * Link cũ hồ sơ khách /customers/<id>?tab= (OGS-210, đã bỏ — G6): về màn Khách hàng, chọn sẵn khách đó. ?tab=info / catalog → đúng tab đó;
 * ?tab=commerce → tab Vận hành thương mại (không có ô chọn khách); còn lại (overview, finance, deals… hay không có) → tab Tổng quan.
 */
export function legacyProfileHref(spaceId: string, customerId: string, rawTab?: string | string[] | null): string {
  const tab = first(rawTab);
  if (tab === "info" || tab === "catalog") return clientsTabHref(spaceId, tab, customerId);
  if (tab === "commerce") return clientsTabHref(spaceId, "commerce");
  return clientsTabHref(spaceId, "overview", customerId);
}

/** Tab có trên URL nhưng người xem không được thấy (Finance mở thẳng Vận hành thương mại) → phải đổi URL về tab Tổng quan. */
export function hiddenTabRequested(raw: Raw, visible: readonly ClientsTab[]): boolean {
  const v = first(raw);
  return isClientsTab(v) && !visible.includes(v);
}

/** Màn Tạo khách hàng (W24). */
export const clientsCreateHref = (spaceId: string) => `${clientsBase(spaceId)}/new`;

/** OGS-367: tham số mở sẵn drawer Tạo khách hàng ở tab Danh sách (/customers/new chuyển về đây khi cờ createStudio.client bật). */
export const CLIENTS_CREATE_PARAM = "create";
export const clientsCreateDrawerHref = (spaceId: string) => `${clientsBase(spaceId)}?${CLIENTS_CREATE_PARAM}=1`;

/** Màn Tạo Nhãn hàng (W19) — mở từ tab Tổng quan; có khách đang chọn thì ô Khách hàng cha chỉ đọc. */
export function brandCreateHref(spaceId: string, customerId?: string | null): string {
  return customerId ? `${clientsBase(spaceId)}/brands/new?customer=${encodeURIComponent(customerId)}` : `${clientsBase(spaceId)}/brands/new`;
}

/** Trang Nhãn hàng (W25) của 1 nhãn. */
export const brandPagePath = (spaceId: string, customerId: string, brandId: string) => `${clientsBase(spaceId)}/${customerId}/brands/${brandId}`;

/**
 * Bấm 1 dòng khách ở tab Danh sách (Anna chốt 24/12): mở trang Nhãn hàng của khách đó (nhãn đang dùng đầu tiên theo tên). Khách chưa có nhãn
 * nào → tab Tổng quan với khách đó đang chọn (ở đó có nút "+ Tạo Nhãn hàng").
 */
export function clientRowHref(spaceId: string, row: { id: string; firstBrandId: string | null }): string {
  return row.firstBrandId ? brandPagePath(spaceId, row.id, row.firstBrandId) : clientsTabHref(spaceId, "overview", row.id);
}

/** Đường dẫn thuộc màn Khách hàng V6.3 (màn chính + 2 màn tạo + Áp mẫu việc) — không có chuỗi breadcrumb, không thanh tab cũ của space. */
export function isClientsScreenPath(pathname: string): boolean {
  return /^\/spaces\/[^/]+\/customers(\/new|\/brands\/new|\/apply-template)?\/?$/.test(pathname);
}

/** Cả khu khách của space (màn Khách hàng, hồ sơ cũ, trang Nhãn hàng) — không hiện thanh tab cũ của space (Việc chưa xếp, Việc…). */
export function isClientsAreaPath(pathname: string): boolean {
  return /^\/spaces\/[^/]+\/customers(\/|$)/.test(pathname);
}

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

/** Ô Tìm của tab Danh sách: tên khách, mã CUS hoặc tên PIC. */
export function matchesClientSearch(row: { name: string; code: string | null; picName: string | null }, query: string): boolean {
  const q = foldSearch(query);
  if (!q) return true;
  return [row.name, row.code ?? "", row.picName ?? ""].some((s) => foldSearch(s).includes(q));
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
export function filterClientRows<T extends Pick<ClientRow, "name" | "code" | "status" | "pic">>(rows: readonly T[], f: ClientListFilter): T[] {
  return rows.filter((r) => matchesStatusFilter(r.status, f.status) && matchesClientSearch({ name: r.name, code: r.code, picName: r.pic?.name ?? null }, f.query));
}

// ---------- Sắp xếp theo cột (OGS-299) ----------

/** Dòng tab Danh sách: khách + số liệu chỉ đọc cho cột thêm của máy tính (Ngành, Số nhãn, Số dự án đang chạy). */
export interface ClientListRow extends ClientRow {
  /** Ngành của các nhãn đang dùng (không trùng, theo tên). */
  industries: string[];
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

const STATUS_RANK: Readonly<Record<string, number>> = { PITCHING: 0, ACTIVE: 1, PAUSED: 2, INACTIVE: 3, CANCELLED: 4 };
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

const CLIENT_STATUS_TONE: Readonly<Record<string, ClientTagTone>> = { PAUSED: "orange", CANCELLED: "red" };
export const clientStatusTone = (status: string): ClientTagTone => CLIENT_STATUS_TONE[status] ?? "plain";

/** Tone của Status HĐ (theo mã CONTRACT_STATUS_CODE). */
const CONTRACT_TONE: Readonly<Record<string, ClientTagTone>> = { REVIEW: "gray", AWAITING_SIGNATURE: "gray", PAUSED: "orange", CANCELLED: "red" };
export const contractStatusTone = (code: string | null): ClientTagTone => (code ? (CONTRACT_TONE[code] ?? "plain") : "plain");

// ---------- Màn Áp mẫu việc (W08) ----------

export const CLIENT_APPLY_MSG = {
  manageDenied: "Chỉ CEO và Quản lý kinh doanh áp được mẫu việc",
  alreadyApplied: "Mẫu này đã áp cho dự án này, không tạo trùng.",
  wrongSource: "Mẫu việc không thuộc nguồn tăng trưởng này",
} as const;
