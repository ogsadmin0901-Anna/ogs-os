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
