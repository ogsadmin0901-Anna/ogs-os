import { z } from "zod";
import type { UserGrants } from "@/lib/rbac/permission-model";
import { hasPermission } from "@/lib/rbac/permission-model";
import { DEFAULT_SHARING_LEVEL, SHARING_LEVELS, sharingLevelWhere, type SharingLevelCode, type SharingViewer } from "@/lib/sharing-level";
import { isRichHtml } from "@/lib/feedback-description";
import { hasRichContent } from "@/lib/rich-media";

// Company Hub (OGS-34, OGS-99) — luật THUẦN: danh mục, người xem, điều kiện lọc DB, kiểm link, loại link (icon), link /copy của
// Google, nhóm dữ liệu, kiểm dữ liệu nhập (nội dung + nhiều link + file). Test: hub-model.test.ts. Chữ hiển thị KHÔNG nằm ở đây
// (mã → chữ qua bộ dịch hub-i18n.ts).

// ---------- Tab ----------

export const HUB_TABS = ["info", "templates", "training", "market"] as const;
export type HubTab = (typeof HUB_TABS)[number];

/** ?tab= lạ / trống → Company Info. */
export function parseHubTab(value: unknown): HubTab {
  return typeof value === "string" && (HUB_TABS as readonly string[]).includes(value) ? (value as HubTab) : "info";
}

/** Từ khoá ô tìm (?q=): cắt khoảng trắng, tối đa 100 ký tự; trống → "". */
export function normalizeHubQuery(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, 100) : "";
}

/** Trang chi tiết của 1 dòng (link chia sẻ được). */
export function hubDetailHref(tab: HubTab, id: string): string {
  return `/company-hub/${tab}/${encodeURIComponent(id)}`;
}

export function hubTabHref(tab: HubTab, q?: string): string {
  const params = new URLSearchParams();
  if (tab !== "info") params.set("tab", tab);
  if (q) params.set("q", q);
  const s = params.toString();
  return s ? `/company-hub?${s}` : "/company-hub";
}

// ---------- Danh mục (mã lưu DB; chữ ở bộ dịch) ----------

export const INFO_KINDS = ["PROFILE", "LOGO", "CREDENTIAL", "MASTER_QUOTATION", "OTHER"] as const;
export type InfoKind = (typeof INFO_KINDS)[number];

export const TEMPLATE_KINDS = ["QUOTE", "CONTRACT", "ANNEX", "ACCEPTANCE", "SOP"] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];

/** Nháp → Đang dùng → Ngưng dùng (người quản lý đổi tự do). */
export const TEMPLATE_STATUSES = ["DRAFT", "ACTIVE", "RETIRED"] as const;
export type TemplateStatus = (typeof TEMPLATE_STATUSES)[number];

export const TRAINING_KINDS = ["DOC", "TEST"] as const;
export type TrainingKind = (typeof TRAINING_KINDS)[number];

export const MARKET_CATEGORIES = ["SHOPEE", "TIKTOK", "METRIC", "AI", "CROSS_BORDER", "SKINCARE", "MACRO", "MICRO"] as const;
export type MarketCategory = (typeof MARKET_CATEGORIES)[number];

export const MARKET_STATUSES = ["PENDING", "APPROVED"] as const;
export type MarketStatus = (typeof MARKET_STATUSES)[number];

// ---------- Bộ phận + Nhóm (OGS-207) ----------

/** Bộ phận của tài liệu — chỉ để LỌC (không phân quyền). "all" = Tất cả bộ phận (mặc định, cũng là "không lọc" ở thanh lọc). */
export const HUB_DEPARTMENTS = ["all", "ceo", "commercial", "fin", "people"] as const;
export type HubDepartment = (typeof HUB_DEPARTMENTS)[number];

/** Nhóm (chip) cố định của từng tab, đúng thứ tự hiện. Tài liệu cũ không khớp nhóm → null (chỉ nằm trong chip "Tất cả"). */
export const HUB_GROUPS = {
  info: ["company_profile", "brand", "policy"],
  templates: ["quote_contract", "sop_ops", "sop_fin"],
  training: ["os_guide", "ecom_training", "reference"],
  market: ["shopee", "tiktok", "metric", "ai", "others"],
} as const satisfies Record<HubTab, readonly string[]>;
export type HubGroupKey<T extends HubTab = HubTab> = (typeof HUB_GROUPS)[T][number];

export function isHubGroupOf(tab: HubTab, value: unknown): value is HubGroupKey {
  return typeof value === "string" && (HUB_GROUPS[tab] as readonly string[]).includes(value);
}

/**
 * Chip lọc + cột "Nhóm" của bảng (OGS-252): 3 tab đầu theo trường Nhóm (groupKey, HUB_GROUPS); Market Update theo Chuyên mục
 * (category, 8 giá trị) — trường Nhóm 5 giá trị của bản tin vẫn lưu như cũ nhưng không còn là chip. Đường dẫn cũ ?group=shopee…
 * của Market không khớp chip nào → "Tất cả".
 */
export const HUB_CHIP_GROUPS: Record<HubTab, readonly string[]> = {
  info: HUB_GROUPS.info,
  templates: HUB_GROUPS.templates,
  training: HUB_GROUPS.training,
  market: MARKET_CATEGORIES,
};

/** Trường DB mà chip của tab lọc theo. */
export function hubChipField(tab: HubTab): "groupKey" | "category" {
  return tab === "market" ? "category" : "groupKey";
}

/** Khoá chữ (bộ dịch) của 1 chip / nhãn ở cột Nhóm. */
export function hubChipLabelKey(tab: HubTab, key: string): string {
  return tab === "market" ? `marketCategory.${key}` : `hubGroup.${key}`;
}

export function isHubChipOf(tab: HubTab, value: unknown): value is string {
  return typeof value === "string" && HUB_CHIP_GROUPS[tab].includes(value);
}

/**
 * Giá trị của bộ lọc "Loại tài liệu" theo tab: Loại (Info, Templates), Tài liệu / Bài kiểm tra (Training). Market Update không có ô này
 * (OGS-252): Chuyên mục đã là chip — đường dẫn cũ ?type=<chuyên mục> được đổi thành chip (parseHubFilters).
 */
export const HUB_TYPE_VALUES: Record<HubTab, readonly string[]> = {
  info: INFO_KINDS,
  templates: TEMPLATE_KINDS,
  training: TRAINING_KINDS,
  market: [],
};

/** Khoá chữ (bộ dịch) của 1 giá trị "Loại tài liệu". */
export function hubTypeLabelKey(tab: HubTab, value: string): string {
  const prefix = { info: "infoKind", templates: "templateKind", training: "trainingKind", market: "marketCategory" }[tab];
  return `${prefix}.${value}`;
}

// ---------- Bộ lọc trên đường dẫn (OGS-207) ----------

/**
 * Bộ lọc của 1 tab (đường dẫn: dept, type, from, to, group, q; Templates thêm status, service — 2 ô lọc cũ của tab Templates). Giá trị
 * sai → null (= không lọc). Từ > Đến → giữ 2 ngày để hiện lại trên ô, `dateError` = true và KHÔNG lọc theo ngày.
 */
export interface HubFilters {
  q: string;
  dept: Exclude<HubDepartment, "all"> | null;
  type: string | null;
  from: string | null;
  to: string | null;
  group: string | null;
  status: string | null;
  service: string | null;
}

export const EMPTY_HUB_FILTERS: HubFilters = { q: "", dept: null, type: null, from: null, to: null, group: null, status: null, service: null };

export type HubSearchParams = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);
const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** "YYYY-MM-DD" là ngày có thật (không nhận 2026-02-30). */
export function isYmd(value: unknown): value is string {
  if (typeof value !== "string" || !YMD.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function parseHubFilters(tab: HubTab, sp: HubSearchParams): HubFilters {
  const dept = first(sp.dept);
  const type = first(sp.type);
  const group = first(sp.group);
  const status = first(sp.status);
  const service = first(sp.service)?.trim().slice(0, 100);
  const from = first(sp.from);
  const to = first(sp.to);
  return {
    q: normalizeHubQuery(first(sp.q)),
    dept: dept && dept !== "all" && (HUB_DEPARTMENTS as readonly string[]).includes(dept) ? (dept as HubFilters["dept"]) : null,
    type: type && HUB_TYPE_VALUES[tab].includes(type) ? type : null,
    from: isYmd(from) ? from : null,
    to: isYmd(to) ? to : null,
    group: isHubChipOf(tab, group) ? group : tab === "market" && isHubChipOf(tab, type) ? type : null,
    status: tab === "templates" && status && (TEMPLATE_STATUSES as readonly string[]).includes(status) ? status : null,
    service: tab === "templates" && service ? service : null,
  };
}

/** Từ > Đến → lỗi (báo dưới ô ngày, không lọc theo ngày). */
export function hubDateError(f: Pick<HubFilters, "from" | "to">): boolean {
  return !!f.from && !!f.to && f.from > f.to;
}

/** Có bộ lọc nào đang bật (kể cả chip, từ khoá). */
export function hasHubFilters(f: HubFilters): boolean {
  return !!(f.q || f.dept || f.type || f.from || f.to || f.group || f.status || f.service);
}

/**
 * Số bộ lọc đang bật trong bảng "Lọc" của điện thoại (OGS-273): Bộ phận, Loại tài liệu, khoảng ngày cập nhật (Từ / Đến tính là 1), Nhóm
 * dịch vụ, Trạng thái. Không tính từ khoá (ô tìm nằm ngoài) và chip nhóm (hàng chip nằm ngoài).
 */
export function hubSheetFilterCount(f: HubFilters): number {
  return [f.dept, f.type, f.from || f.to, f.status, f.service].filter(Boolean).length;
}

/** "Xóa lọc" trong bảng Lọc: bỏ mọi ô của bảng, giữ từ khoá và chip nhóm đang chọn. */
export const HUB_SHEET_CLEAR: Pick<HubFilters, "dept" | "type" | "from" | "to" | "status" | "service"> = {
  dept: null,
  type: null,
  from: null,
  to: null,
  status: null,
  service: null,
};

/** Market Update trên điện thoại (OGS-273): bản tin Chờ duyệt lên đầu, trong mỗi phần giữ nguyên thứ tự máy chủ trả. */
export function pendingFirst<T extends { status: string }>(rows: readonly T[]): T[] {
  return [...rows.filter((r) => r.status === "PENDING"), ...rows.filter((r) => r.status !== "PENDING")];
}

/** Đường dẫn tab + bộ lọc (bỏ tham số trống). Thứ tự tham số cố định để link gửi người khác giống nhau. */
export function hubFilterHref(tab: HubTab, f: Partial<HubFilters> = {}): string {
  const params = new URLSearchParams();
  if (tab !== "info") params.set("tab", tab);
  const order = ["q", "dept", "type", "from", "to", "group", "status", "service"] as const;
  for (const k of order) {
    const v = f[k];
    if (v) params.set(k, v);
  }
  const s = params.toString();
  return s ? `/company-hub?${s}` : "/company-hub";
}

/** Ngày "YYYY-MM-DD" theo giờ VN → mốc thời gian (00:00 +07:00). */
function vnStartOfDay(ymdValue: string): Date {
  return new Date(`${ymdValue}T00:00:00+07:00`);
}

/**
 * Điều kiện DB của bộ lọc (KHÔNG gồm quyền / mức chia sẻ / từ khoá — đã có ở hub*Where). `withGroup` = false khi đếm chip (số trên chip
 * tính trên mọi bộ lọc khác, không tính chip đang chọn). Ngày Cập nhật = ngày sửa gần nhất (updatedAt), giờ VN, tính cả 2 đầu.
 */
export function hubFilterConditions(tab: HubTab, f: HubFilters, withGroup = true): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  if (f.dept) out.push({ department: f.dept });
  if (f.type) out.push(tab === "market" ? { category: f.type } : { kind: f.type });
  if (!hubDateError(f)) {
    const range: { gte?: Date; lt?: Date } = {};
    if (f.from) range.gte = vnStartOfDay(f.from);
    if (f.to) range.lt = new Date(vnStartOfDay(f.to).getTime() + 24 * 60 * 60 * 1000);
    if (range.gte || range.lt) out.push({ updatedAt: range });
  }
  if (tab === "templates") {
    if (f.status) out.push({ status: f.status });
    if (f.service) out.push({ serviceGroup: f.service });
  }
  if (withGroup && f.group) out.push({ [hubChipField(tab)]: f.group });
  return out;
}

/** Số trên chip: "Tất cả" = tổng (cả tài liệu chưa có nhóm); mỗi nhóm của tab (nhóm 0 tài liệu vẫn có, số 0). Nhóm lạ trong DB bị bỏ. */
export interface HubGroupCounts {
  total: number;
  groups: { key: string; count: number }[];
}

export function tallyHubGroups(tab: HubTab, rows: readonly { groupKey: string | null; count: number }[]): HubGroupCounts {
  const by = new Map<string, number>();
  let total = 0;
  for (const r of rows) {
    total += r.count;
    if (r.groupKey) by.set(r.groupKey, (by.get(r.groupKey) ?? 0) + r.count);
  }
  return { total, groups: HUB_CHIP_GROUPS[tab].map((key) => ({ key, count: by.get(key) ?? 0 })) };
}

/**
 * Chip hiện trên thanh lọc (OGS-252): 3 tab đầu hiện đủ chip (chip 0 vẫn có); Market Update chỉ hiện chuyên mục đang có bản tin (số > 0)
 * và chip đang chọn. Chip "Tất cả" luôn có (không nằm trong danh sách này).
 */
export function visibleHubChips(tab: HubTab, counts: HubGroupCounts, selected: string | null): HubGroupCounts["groups"] {
  return tab === "market" ? counts.groups.filter((g) => g.count > 0 || g.key === selected) : counts.groups;
}

// ---------- Người xem ----------

export interface HubViewer extends SharingViewer {
  userId: string;
  /** companyHub.view (hoặc manage). */
  canView: boolean;
  /** companyHub.manage: thêm / sửa / duyệt. */
  canManage: boolean;
  /** companyHub.delete (OGS-252): xoá tài liệu — chỉ CEO (cũ, V6.3) và People; quyền "chỉ gán", Admin không tự có. */
  canDelete: boolean;
}

/**
 * Quyền Company Hub từ quyền RBAC. Tài khoản hệ thống (bot AI, tài khoản duyệt app — role SYSTEM) KHÔNG vào Hub dù được gán gì
 * (OGS-34 mục 8: tài khoản ngoài không có companyHub.view). Không có quyền Xem thì mọi quyền khác cũng không dùng được.
 */
export function hubViewerFromGrants(userId: string, grants: UserGrants): HubViewer {
  if (grants.isSystem) return { userId, canView: false, canManage: false, canViewCore: false, canDelete: false };
  const manage = hasPermission(grants, "companyHub.manage");
  const view = manage || hasPermission(grants, "companyHub.view");
  return {
    userId,
    canView: view,
    canManage: view && manage,
    canViewCore: view && hasPermission(grants, "companyHub.core.view"),
    canDelete: view && hasPermission(grants, "companyHub.delete"),
  };
}

// ---------- Điều kiện lọc DB (mọi chỗ trả dữ liệu đều đi qua đây) ----------

type TextSearch = { contains: string; mode: "insensitive" };
const textSearch = (q: string): TextSearch => ({ contains: q, mode: "insensitive" });

/** Bản ghi người xem được thấy (mức chia sẻ) + tìm theo tên. Người không có quyền Xem Hub → không khớp dòng nào. */
export function hubNamedWhere(viewer: HubViewer, q = "") {
  return {
    AND: [noAccessGuard(viewer), sharingLevelWhere(viewer), ...(q ? [{ name: textSearch(q) }] : [])],
  };
}

/** Như hubNamedWhere nhưng tìm theo chủ đề (Training, Market Update). */
export function hubTopicWhere(viewer: HubViewer, q = "") {
  return {
    AND: [noAccessGuard(viewer), sharingLevelWhere(viewer), ...(q ? [{ topic: textSearch(q) }] : [])],
  };
}

/** Market Update: người không quản lý chỉ thấy bản Đã duyệt. */
export function hubMarketWhere(viewer: HubViewer, q = "") {
  const base = hubTopicWhere(viewer, q);
  return viewer.canManage ? base : { AND: [...base.AND, { status: "APPROVED" }] };
}

/**
 * Điều kiện danh sách / đếm chip của 1 tab (OGS-207): LUÔN gồm điều kiện quyền + mức chia sẻ (+ Market: Chờ duyệt chỉ người quản lý)
 * + từ khoá, rồi mới tới bộ lọc. `withGroup` = false khi đếm chip.
 */
export function hubListWhere(viewer: HubViewer, tab: HubTab, f: HubFilters, withGroup = true) {
  const base = tab === "market" ? hubMarketWhere(viewer, f.q) : tab === "training" ? hubTopicWhere(viewer, f.q) : hubNamedWhere(viewer, f.q);
  return { AND: [...(base.AND as object[]), ...hubFilterConditions(tab, f, withGroup)] };
}

/** Không có quyền Xem → điều kiện không bao giờ đúng (lưới an toàn nếu ai đó quên kiểm trước). */
function noAccessGuard(viewer: HubViewer) {
  return viewer.canView ? {} : { id: { in: [] as string[] } };
}

// ---------- Link ----------
// OGS-99: nhận MỌI link http/https (Drive, Docs, Sheets, Slides, web sàn, Notion…) — bỏ luật chỉ Google / Notion.

function parseHttpUrl(url: string): URL | null {
  try {
    const u = new URL(url.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u : null;
  } catch {
    return null;
  }
}

const onDomain = (host: string, domains: readonly string[]) => domains.some((d) => host === d || host.endsWith(`.${d}`));

/** "ok" | "invalid" (không phải link http(s) — chỉ còn ở dữ liệu cũ, máy chủ không nhận nữa). Không gọi ra mạng. */
export type HubLinkCheck = "ok" | "invalid";

export function checkHubLink(url: string | null | undefined): HubLinkCheck {
  return url && parseHttpUrl(url) ? "ok" : "invalid";
}

export function isHttpUrl(url: string | null | undefined): boolean {
  return checkHubLink(url) === "ok";
}

/** Loại link → icon: Google Drive / Docs / Sheets / Slides, Notion, còn lại là web. */
export const HUB_LINK_KINDS = ["drive", "docs", "sheets", "slides", "notion", "web"] as const;
export type HubLinkKind = (typeof HUB_LINK_KINDS)[number];

export function hubLinkKind(url: string | null | undefined): HubLinkKind {
  const u = url ? parseHttpUrl(url) : null;
  if (!u) return "web";
  const host = u.hostname.toLowerCase();
  if (onDomain(host, ["notion.so", "notion.site"])) return "notion";
  if (host === "drive.google.com") return "drive";
  if (host === "sheets.google.com") return "sheets";
  if (host === "slides.google.com") return "slides";
  if (host === "docs.google.com") {
    const kind = /^\/(?:u\/\d+\/)?(document|spreadsheets|presentation)\//.exec(u.pathname)?.[1];
    if (kind === "spreadsheets") return "sheets";
    if (kind === "presentation") return "slides";
    if (kind === "document") return "docs";
    return "drive";
  }
  return "web";
}

/** Chữ hiện cho 1 link khi không có nhãn: tên miền (bỏ "www."), link hỏng thì chính chuỗi đó. */
export function hubLinkText(link: { url: string; label?: string | null }): string {
  if (link.label?.trim()) return link.label.trim();
  const u = parseHttpUrl(link.url);
  return u ? u.hostname.replace(/^www\./, "") : link.url;
}

/** Link chính = link đầu tiên (nút "Mở nguồn"; Templates: ghi lịch sử phiên bản + "Tạo bản sao"). */
export function primaryLinkUrl(links: readonly { url: string }[] | null | undefined): string | null {
  return links?.[0]?.url ?? null;
}

/** Link mở được trên giao diện: chỉ http(s) (link "javascript:"… lưu được nhưng KHÔNG thành nút mở). */
export function safeHref(url: string | null | undefined): string | null {
  if (!url) return null;
  const u = parseHttpUrl(url);
  return u ? u.toString() : null;
}

const GOOGLE_EDITOR_PATH = /^\/(?:u\/\d+\/)?(document|spreadsheets|presentation)\/d\/([A-Za-z0-9_-]{10,})(?:\/[^?#]*)?$/;

/**
 * Link "Tạo bản sao" của Google Docs / Sheets / Slides: …/d/<id>/edit… → https://docs.google.com/<loại>/d/<id>/copy.
 * Link gốc lưu trong OS KHÔNG đổi. Không nhận dạng được (Drive file, link xuất bản /d/e/…, tên miền khác) → null = chỉ "Mở xem".
 */
export function googleCopyUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const u = parseHttpUrl(url);
  if (!u || u.hostname.toLowerCase() !== "docs.google.com") return null;
  const m = GOOGLE_EDITOR_PATH.exec(u.pathname);
  if (!m || m[2] === "e") return null;
  return `https://docs.google.com/${m[1]}/d/${m[2]}/copy`;
}

// ---------- Phiên bản mẫu ----------

const normLabel = (v: string | null | undefined) => (v ?? "").trim();

/**
 * Có cần thêm dòng phiên bản không (theo LINK CHÍNH = link đầu tiên — OGS-99): mẫu không có link → không; tạo mới, hoặc link chính /
 * nhãn phiên bản đổi → có.
 */
export function shouldAddTemplateVersion(
  before: { url: string | null; versionLabel: string | null } | null,
  after: { url: string | null; versionLabel: string | null },
): boolean {
  const afterUrl = (after.url ?? "").trim();
  if (!afterUrl) return false;
  if (!before) return true;
  return (before.url ?? "").trim() !== afterUrl || normLabel(before.versionLabel) !== normLabel(after.versionLabel);
}

// ---------- Nhóm dữ liệu ----------

/** Nhóm theo khoá (giữ thứ tự `order`, bỏ nhóm rỗng). Khoá lạ → nhóm cuối `fallback`. */
export function groupByKey<T, K extends string>(rows: readonly T[], keyOf: (row: T) => string, order: readonly K[], fallback: K): { key: K; rows: T[] }[] {
  const map = new Map<K, T[]>(order.map((k) => [k, []]));
  for (const row of rows) {
    const k = keyOf(row);
    const bucket = map.get(k as K) ?? map.get(fallback)!;
    bucket.push(row);
  }
  return order.map((key) => ({ key, rows: map.get(key)! })).filter((g) => g.rows.length > 0);
}

export interface TrainingGroupRole {
  id: string;
  name: string;
  sortOrder: number;
}

export interface TrainingLike {
  id: string;
  topic: string;
  inOnboarding: boolean;
  onboardingOrder: number | null;
  roles: readonly TrainingGroupRole[];
}

/** Gói onboarding: theo thứ tự đã đặt (chưa đặt thứ tự xếp cuối), cùng thứ tự thì theo chủ đề. */
export function onboardingPack<T extends TrainingLike>(rows: readonly T[]): T[] {
  return rows
    .filter((r) => r.inOnboarding)
    .sort((a, b) => (a.onboardingOrder ?? Number.MAX_SAFE_INTEGER) - (b.onboardingOrder ?? Number.MAX_SAFE_INTEGER) || a.topic.localeCompare(b.topic, "vi"));
}

/** Nhóm theo vai trò (thứ tự vai trò hệ thống); bài không gán vai trò → nhóm "Chung" (roleId null) ở cuối. Bài nhiều vai trò hiện ở mỗi nhóm. */
export function groupTrainingByRole<T extends TrainingLike>(rows: readonly T[]): { role: TrainingGroupRole | null; rows: T[] }[] {
  const roles = new Map<string, TrainingGroupRole>();
  const byRole = new Map<string, T[]>();
  const general: T[] = [];
  for (const row of rows) {
    if (row.roles.length === 0) general.push(row);
    for (const role of row.roles) {
      roles.set(role.id, role);
      const list = byRole.get(role.id) ?? [];
      list.push(row);
      byRole.set(role.id, list);
    }
  }
  const sortTopic = (list: T[]) => list.sort((a, b) => a.topic.localeCompare(b.topic, "vi"));
  const groups: { role: TrainingGroupRole | null; rows: T[] }[] = [...roles.values()]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "vi"))
    .map((role) => ({ role, rows: sortTopic(byRole.get(role.id)!) }));
  if (general.length) groups.push({ role: null, rows: sortTopic(general) });
  return groups;
}

/** Market Update: 8 nhóm cố định, trong nhóm bản tin mới nhất lên đầu (ngày bản tin, rồi thời điểm tạo). */
export function groupMarketUpdates<T extends { category: string; issueDate: string; createdAt: string }>(rows: readonly T[]) {
  const sorted = [...rows].sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.createdAt.localeCompare(a.createdAt));
  return groupByKey(sorted, (r) => r.category, MARKET_CATEGORIES, "MICRO");
}

/**
 * Cột tuỳ chọn có ít nhất 1 dòng đang hiện có giá trị (OGS-100): cột mà mọi dòng đều trống ("—") thì ẩn. Chuỗi chỉ có khoảng trắng
 * coi là trống. Không có dòng nào → không cột nào.
 */
export function filledColumns<T, K extends keyof T>(rows: readonly T[], keys: readonly K[]): Set<K> {
  const out = new Set<K>();
  for (const key of keys) {
    if (rows.some((r) => {
      const v = r[key];
      return v !== null && v !== undefined && String(v).trim() !== "";
    })) out.add(key);
  }
  return out;
}

// ---------- Kiểm dữ liệu nhập ----------
// Câu lỗi = MÃ (khoá trong bộ dịch companyHub.errors.*) — action dịch theo ngôn ngữ người dùng.

const id = z.string().min(1).max(40);
const text = (max: number, required: string, tooLong: string) => z.string({ error: required }).trim().min(1, required).max(max, tooLong);
const optText = (max: number, tooLong: string) =>
  z
    .string()
    .trim()
    .max(max, tooLong)
    .nullish()
    .transform((v) => (v ? v : null));
const ymd = (error: string) => z.string({ error }).regex(/^\d{4}-\d{2}-\d{2}$/, error).refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), error);
const optYmd = (error: string) =>
  z
    .union([ymd(error), z.literal("")])
    .nullish()
    .transform((v) => (v ? v : null));
const sharing = z.enum(SHARING_LEVELS, { error: "sharingInvalid" }).default(DEFAULT_SHARING_LEVEL);

// ----- Nội dung + link + file (OGS-99, chung 4 tab) -----

/** Nội dung tối đa (ký tự HTML) — như mô tả phản hồi; chặn gửi thẳng chuỗi khổng lồ. */
export const HUB_CONTENT_MAX = 100_000;
export const HUB_LINKS_MAX = 20;
export const HUB_FILES_MAX = 20;
/** Giới hạn file như đính kèm task (lib/upload-guard MAX_UPLOAD_BYTES, route kiểm lại). */
export const HUB_FILE_MAX_BYTES = 25 * 1024 * 1024;
/** Đuôi file nhận — khớp ATTACHMENT_TYPES của đính kèm task (lib/upload-route); route kiểm lại. */
export const HUB_FILE_EXTENSIONS = [
  "png", "jpg", "jpeg", "gif", "webp", "avif", "heic", "heif",
  "pdf", "txt", "log", "csv", "md", "json", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp",
  "zip", "7z", "rar", "gz",
  "mp4", "mov", "webm",
] as const;

/** Lỗi chọn file phía trình duyệt (route kiểm lại): "fileTooLarge" | "fileType" | null. */
export function checkHubFile(file: { name: string; size: number }): "fileTooLarge" | "fileType" | null {
  const dot = file.name.lastIndexOf(".");
  const ext = dot > 0 ? file.name.slice(dot + 1).toLowerCase() : "";
  if (!(HUB_FILE_EXTENSIONS as readonly string[]).includes(ext)) return "fileType";
  if (file.size > HUB_FILE_MAX_BYTES) return "fileTooLarge";
  return null;
}

/** File xem được ngay trên trình duyệt (ảnh / PDF — route tải lên đã kiểm đúng định dạng); còn lại chỉ "Tải về". */
export function isHubFileViewable(mimeType: string): boolean {
  return ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "application/pdf"].includes(mimeType);
}

/** Nội dung gửi lên → giá trị lưu: trống / HTML rỗng của trình soạn thảo ("<p></p>") → null. */
export function cleanHubContent(raw: string | null | undefined): string | null {
  const text = raw?.trim() ?? "";
  if (!text) return null;
  if (isRichHtml(text) && !hasRichContent(text)) return null;
  return text;
}

const content = z
  .string()
  .max(HUB_CONTENT_MAX, "contentTooLong")
  .nullish()
  .transform((v) => cleanHubContent(v));

const linkItem = z.strictObject({
  url: z.string({ error: "linkRequired" }).trim().min(1, "linkRequired").max(1000, "linkTooLong").refine((v) => isHttpUrl(v), { message: "linkInvalid" }),
  label: optText(200, "linkLabelTooLong"),
});
const links = z.array(linkItem).max(HUB_LINKS_MAX, "tooManyLinks").default([]);
/** File đã gắn dòng này muốn GIỮ (id). File gắn trước đó mà không có trong danh sách → bị gỡ. */
const fileIds = z.array(id).max(HUB_FILES_MAX, "tooManyFiles").default([]);
/** File vừa tải lên (/api/upload-company-hub trả `key`) — chỉ người tải gắn được, máy chủ kiểm. */
const newFileKeys = z.array(z.string().min(1).max(500)).max(HUB_FILES_MAX, "tooManyFiles").default([]);
const body = { content, links, fileIds, newFileKeys };

/** Bộ phận (mặc định Tất cả bộ phận) + Nhóm (bắt buộc, chỉ nhóm của đúng tab) — OGS-207. */
const department = z.enum(HUB_DEPARTMENTS, { error: "departmentInvalid" }).default("all");
const groupOf = (tab: HubTab) => z.enum(HUB_GROUPS[tab] as unknown as [string, ...string[]], { error: "groupRequired" });
const classify = (tab: HubTab) => ({ department, groupKey: groupOf(tab) });

type BodyShape = { content: string | null; links: unknown[]; fileIds: string[]; newFileKeys: string[] };

/** Mỗi dòng cần ít nhất 1 trong 3: nội dung / link / file (OGS-99 mục 6). */
export function hasHubBody(v: BodyShape): boolean {
  return !!v.content || v.links.length > 0 || v.fileIds.length + v.newFileKeys.length > 0;
}
const bodyRefine = [(v: BodyShape) => hasHubBody(v), { message: "bodyRequired" }] as const;
const filesRefine = [(v: BodyShape) => v.fileIds.length + v.newFileKeys.length <= HUB_FILES_MAX, { message: "tooManyFiles" }] as const;

export const companyInfoInput = z
  .strictObject({
    id: id.optional(),
    kind: z.enum(INFO_KINDS, { error: "kindRequired" }),
    ...classify("info"),
    name: text(200, "nameRequired", "nameTooLong"),
    ownerId: z.string({ error: "ownerRequired" }).min(1, "ownerRequired").max(40, "ownerRequired"),
    versionLabel: optText(60, "versionTooLong"),
    sharingLevel: sharing,
    ...body,
  })
  .refine(...filesRefine)
  .refine(...bodyRefine);
export type CompanyInfoInput = z.input<typeof companyInfoInput>;

export const templateInput = z
  .strictObject({
    id: id.optional(),
    name: text(200, "nameRequired", "nameTooLong"),
    kind: z.enum(TEMPLATE_KINDS, { error: "kindRequired" }),
    ...classify("templates"),
    serviceGroup: text(100, "serviceGroupRequired", "serviceGroupTooLong"),
    ownerId: z.string({ error: "ownerRequired" }).min(1, "ownerRequired").max(40, "ownerRequired"),
    lastReviewedAt: optYmd("dateInvalid"),
    status: z.enum(TEMPLATE_STATUSES, { error: "statusInvalid" }).default("DRAFT"),
    versionLabel: optText(60, "versionTooLong"),
    sharingLevel: sharing,
    ...body,
  })
  .refine(...filesRefine)
  .refine(...bodyRefine);
export type TemplateInput = z.input<typeof templateInput>;

export const trainingInput = z
  .strictObject({
    id: id.optional(),
    topic: text(200, "topicRequired", "topicTooLong"),
    kind: z.enum(TRAINING_KINDS, { error: "kindRequired" }).default("DOC"),
    ...classify("training"),
    roleIds: z.array(id).max(50).default([]),
    inOnboarding: z.boolean().default(false),
    onboardingOrder: z.number().int("orderInvalid").min(0, "orderInvalid").max(9999, "orderInvalid").nullish().transform((v) => v ?? null),
    sharingLevel: sharing,
    ...body,
  })
  .refine(...filesRefine)
  .refine(...bodyRefine);
export type TrainingInput = z.input<typeof trainingInput>;

export const marketUpdateInput = z
  .strictObject({
    id: id.optional(),
    issueDate: ymd("issueDateRequired"),
    topic: text(200, "topicRequired", "topicTooLong"),
    category: z.enum(MARKET_CATEGORIES, { error: "categoryRequired" }),
    ...classify("market"),
    source: optText(300, "sourceTooLong"),
    effectiveDate: optYmd("dateInvalid"),
    impact: optText(5000, "textTooLong"),
    followUp: optText(5000, "textTooLong"),
    sharingLevel: sharing,
    ...body,
  })
  .refine(...filesRefine)
  .refine(...bodyRefine);
export type MarketUpdateInput = z.input<typeof marketUpdateInput>;

/** Mã lỗi đầu tiên của zod (khoá companyHub.errors.*); lỗi lạ → "invalid". */
export function firstIssueCode(error: z.ZodError): string {
  const msg = error.issues[0]?.message ?? "";
  return /^[a-zA-Z]+$/.test(msg) ? msg : "invalid";
}

/** "YYYY-MM-DD" → Date UTC 00:00 (cột @db.Date). */
export function dateOnly(ymdValue: string): Date {
  return new Date(`${ymdValue}T00:00:00Z`);
}

/** Date (cột @db.Date) → "YYYY-MM-DD". */
export function toYmd(d: Date | null | undefined): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

export type { SharingLevelCode };
