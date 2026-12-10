import { z } from "zod";
import type { UserGrants } from "@/lib/rbac/permission-model";
import { hasPermission } from "@/lib/rbac/permission-model";
import { DEFAULT_SHARING_LEVEL, SHARING_LEVELS, sharingLevelWhere, type SharingLevelCode, type SharingViewer } from "@/lib/sharing-level";

// Company Hub (OGS-34) — luật THUẦN: danh mục, người xem, điều kiện lọc DB, kiểm link, link /copy của Google, nhóm dữ liệu,
// kiểm dữ liệu nhập. Test: hub-model.test.ts. Chữ hiển thị KHÔNG nằm ở đây (mã → chữ qua bộ dịch hub-i18n.ts).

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

// ---------- Người xem ----------

export interface HubViewer extends SharingViewer {
  userId: string;
  /** companyHub.view (hoặc manage). */
  canView: boolean;
  /** companyHub.manage: thêm / sửa / xoá / duyệt. */
  canManage: boolean;
}

/**
 * Quyền Company Hub từ quyền RBAC. Tài khoản hệ thống (bot AI, tài khoản duyệt app — role SYSTEM) KHÔNG vào Hub dù được gán gì
 * (OGS-34 mục 8: tài khoản ngoài không có companyHub.view). Không có quyền Xem thì mọi quyền khác cũng không dùng được.
 */
export function hubViewerFromGrants(userId: string, grants: UserGrants): HubViewer {
  if (grants.isSystem) return { userId, canView: false, canManage: false, canViewCore: false };
  const manage = hasPermission(grants, "companyHub.manage");
  const view = manage || hasPermission(grants, "companyHub.view");
  return { userId, canView: view, canManage: view && manage, canViewCore: view && hasPermission(grants, "companyHub.core.view") };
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

/** Không có quyền Xem → điều kiện không bao giờ đúng (lưới an toàn nếu ai đó quên kiểm trước). */
function noAccessGuard(viewer: HubViewer) {
  return viewer.canView ? {} : { id: { in: [] as string[] } };
}

// ---------- Link ----------

/** Tên miền cho phép (kèm tên miền con, vd ogs.notion.site, www.notion.so). */
export const HUB_LINK_DOMAINS = ["docs.google.com", "drive.google.com", "notion.so", "notion.site"] as const;
const NOTION_DOMAINS = ["notion.so", "notion.site"] as const;

function parseHttpUrl(url: string): URL | null {
  try {
    const u = new URL(url.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u : null;
  } catch {
    return null;
  }
}

const onDomain = (host: string, domains: readonly string[]) => domains.some((d) => host === d || host.endsWith(`.${d}`));

/** "ok" | "invalid" (không phải link http(s)) | "domain" (khác tên miền cho phép). Không gọi ra mạng. */
export type HubLinkCheck = "ok" | "invalid" | "domain";

export function checkHubLink(url: string | null | undefined): HubLinkCheck {
  if (!url) return "invalid";
  const u = parseHttpUrl(url);
  if (!u) return "invalid";
  return onDomain(u.hostname.toLowerCase(), HUB_LINK_DOMAINS) ? "ok" : "domain";
}

/** Link page Notion (bắt buộc cho Market Update). */
export function isNotionUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const u = parseHttpUrl(url);
  return !!u && onDomain(u.hostname.toLowerCase(), NOTION_DOMAINS);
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

/** Có cần thêm dòng phiên bản không: tạo mới, hoặc link / nhãn phiên bản đổi. */
export function shouldAddTemplateVersion(
  before: { url: string; versionLabel: string | null } | null,
  after: { url: string; versionLabel: string | null },
): boolean {
  if (!before) return true;
  return before.url.trim() !== after.url.trim() || normLabel(before.versionLabel) !== normLabel(after.versionLabel);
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
const link = (required: string) => z.string({ error: required }).trim().min(1, required).max(1000, "linkTooLong");
const ymd = (error: string) => z.string({ error }).regex(/^\d{4}-\d{2}-\d{2}$/, error).refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), error);
const optYmd = (error: string) =>
  z
    .union([ymd(error), z.literal("")])
    .nullish()
    .transform((v) => (v ? v : null));
const sharing = z.enum(SHARING_LEVELS, { error: "sharingInvalid" }).default(DEFAULT_SHARING_LEVEL);

export const companyInfoInput = z.strictObject({
  id: id.optional(),
  kind: z.enum(INFO_KINDS, { error: "kindRequired" }),
  name: text(200, "nameRequired", "nameTooLong"),
  ownerId: z.string({ error: "ownerRequired" }).min(1, "ownerRequired").max(40, "ownerRequired"),
  url: link("linkRequired"),
  versionLabel: optText(60, "versionTooLong"),
  sharingLevel: sharing,
});
export type CompanyInfoInput = z.input<typeof companyInfoInput>;

export const templateInput = z.strictObject({
  id: id.optional(),
  name: text(200, "nameRequired", "nameTooLong"),
  kind: z.enum(TEMPLATE_KINDS, { error: "kindRequired" }),
  serviceGroup: text(100, "serviceGroupRequired", "serviceGroupTooLong"),
  ownerId: z.string({ error: "ownerRequired" }).min(1, "ownerRequired").max(40, "ownerRequired"),
  lastReviewedAt: optYmd("dateInvalid"),
  status: z.enum(TEMPLATE_STATUSES, { error: "statusInvalid" }).default("DRAFT"),
  url: link("linkRequired"),
  versionLabel: optText(60, "versionTooLong"),
  sharingLevel: sharing,
});
export type TemplateInput = z.input<typeof templateInput>;

export const trainingInput = z
  .strictObject({
    id: id.optional(),
    topic: text(200, "topicRequired", "topicTooLong"),
    kind: z.enum(TRAINING_KINDS, { error: "kindRequired" }).default("DOC"),
    roleIds: z.array(id).max(50).default([]),
    url: z
      .string()
      .trim()
      .max(1000, "linkTooLong")
      .nullish()
      .transform((v) => (v ? v : null)),
    content: optText(20000, "contentTooLong"),
    inOnboarding: z.boolean().default(false),
    onboardingOrder: z.number().int("orderInvalid").min(0, "orderInvalid").max(9999, "orderInvalid").nullish().transform((v) => v ?? null),
    sharingLevel: sharing,
  })
  .refine((v) => !!v.url || !!v.content, { message: "linkOrContentRequired" });
export type TrainingInput = z.input<typeof trainingInput>;

export const marketUpdateInput = z
  .strictObject({
    id: id.optional(),
    issueDate: ymd("issueDateRequired"),
    topic: text(200, "topicRequired", "topicTooLong"),
    category: z.enum(MARKET_CATEGORIES, { error: "categoryRequired" }),
    source: optText(300, "sourceTooLong"),
    effectiveDate: optYmd("dateInvalid"),
    impact: optText(5000, "textTooLong"),
    followUp: optText(5000, "textTooLong"),
    notionUrl: link("notionRequired"),
    sharingLevel: sharing,
  })
  .refine((v) => isNotionUrl(v.notionUrl), { message: "notionRequired" });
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
