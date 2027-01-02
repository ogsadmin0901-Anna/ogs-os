// OGS-322 — Xoá Khách hàng / Nhãn hàng: luật THUẦN (không đọc DB). Đọc DB + xoá ở client-delete-server.ts.
//  - Quyền: CHỈ CEO V6.3 — là CEO V6.3 (isSystemCeoUser: vai V6.3 = CEO, người thật, không bot / MCP; Admin không qua) VÀ có khoá client.delete
//    (quyền "chỉ gán"). Tài khoản hệ thống (bot) không bao giờ qua.
//  - Dữ liệu liên quan: đếm ở máy chủ, trong cùng transaction ngay trước khi xoá. Tổng = 0 mới xoá; khác 0 → chặn, báo số lượng từng loại
//    và gợi ý Ẩn nhãn (nhãn) / đổi trạng thái sang Ngừng (khách). Không bao giờ xoá kéo theo dữ liệu Tài chính.

/** Loại dữ liệu đếm khi xoá Nhãn — thứ tự = thứ tự hiện trong câu báo. */
export const BRAND_RELATED_KINDS = [
  "workItems",
  "projects",
  "quotes",
  "annexes",
  "budgetPlans",
  "salesTargets",
  "salesActuals",
  "brief",
  "opsToggles",
] as const;
export type BrandRelatedKind = (typeof BRAND_RELATED_KINDS)[number];

/**
 * Loại dữ liệu đếm khi xoá Khách. Đầu mối, lịch sử đổi thông tin, giá trị trường tuỳ chỉnh, Product line là một phần của hồ sơ khách → xoá
 * theo khách, không đếm.
 */
export const CUSTOMER_RELATED_KINDS = [
  "brands",
  "workItems",
  "projects",
  "contracts",
  "quotes",
  "annexes",
  "invoices",
  "expenses",
  "workingLinks",
  "salesTargets",
  "bookings",
  "commerce",
  "activities",
  "comments",
  "insights",
  "brief",
  "campaigns",
] as const;
export type CustomerRelatedKind = (typeof CUSTOMER_RELATED_KINDS)[number];

/**
 * OGS-444 — chế độ "xoá kèm" của CEO (áp cho mọi khách, chỉ CEO V6.3). Nhóm XOÁ KÈM: xoá cùng khách trong 1 transaction. Nhãn tính cả nhãn
 * đã ẩn; brief = brief khách + brief đề xuất của nhãn; nháp đề xuất = file DRAFT của Proposal Agent (theo brief nhãn).
 */
export const CEO_PURGE_KINDS = ["brands", "brief", "drafts", "changeLogs", "workingLinks", "comments", "activities"] as const;
export type CeoPurgeKind = (typeof CEO_PURGE_KINDS)[number];

/**
 * OGS-444 — nhóm CHẶN của chế độ xoá kèm: còn 1 dòng là không xoá. Spec: hợp đồng, hoá đơn, lần thu, khoản chi, báo giá, phụ lục, dự án, việc,
 * booking, đầu mối. Thêm các loại spec chưa nhắc (kế hoạch ngân sách, mục tiêu NMV, hồ sơ Commerce, insight, chiến dịch, cài đặt vận hành sàn)
 * — giữ chặn như OGS-322 (thà không xoá còn hơn xoá mất dữ liệu). "Việc" = việc gắn khách mà KHÔNG mang nhãn của khách; việc mang nhãn của
 * khách chỉ bị gỡ nhãn + gỡ khỏi khách (đếm riêng ở `unlinkedTasks`, việc vẫn giữ).
 */
export const CEO_PURGE_BLOCK_KINDS = [
  "contracts",
  "invoices",
  "payments",
  "expenses",
  "quotes",
  "annexes",
  "projects",
  "workItems",
  "bookings",
  "contacts",
  "budgetPlans",
  "salesTargets",
  "commerce",
  "insights",
  "campaigns",
  "opsToggles",
] as const;
export type CeoPurgeBlockKind = (typeof CEO_PURGE_BLOCK_KINDS)[number];

export type RelatedKind = BrandRelatedKind | CustomerRelatedKind | CeoPurgeKind | CeoPurgeBlockKind;
export type RelatedCounts<K extends string> = Record<K, number>;

/** 1 dòng "loại · số lượng" (chỉ loại có số > 0) — gửi xuống màn hình / API. */
export interface RelatedItem {
  kind: RelatedKind;
  count: number;
}

// i18n-ignore — đơn vị trong câu gốc máy chủ (API / nhật ký). Màn hình dựng câu theo ngôn ngữ từ `related` (messages clientDelete.kind).
const KIND_LABEL: Record<RelatedKind, string> = {
  brands: "nhãn",
  workItems: "việc",
  projects: "dự án",
  contracts: "hợp đồng",
  quotes: "báo giá",
  annexes: "phụ lục",
  invoices: "hoá đơn",
  expenses: "khoản chi",
  workingLinks: "working link",
  budgetPlans: "kế hoạch ngân sách",
  salesTargets: "mục tiêu NMV",
  salesActuals: "số thực tế NMV",
  brief: "brief",
  opsToggles: "cài đặt vận hành sàn",
  bookings: "booking",
  commerce: "hồ sơ vận hành / chiến dịch Ads",
  activities: "hoạt động chăm sóc",
  comments: "bình luận",
  insights: "insight",
  campaigns: "chiến dịch",
  drafts: "nháp đề xuất",
  changeLogs: "lịch sử đổi thông tin",
  payments: "lần thu",
  contacts: "đầu mối",
};

// i18n-ignore — câu gốc máy chủ; màn hình hiện qua bảng serverErrors (src/i18n/server-error-sources.ts)
export const CLIENT_DELETE_MSG = {
  denied: "Chỉ CEO V6.3 xoá được Khách hàng / Nhãn hàng",
  customerNotFound: "Không tìm thấy khách hàng",
  brandNotFound: "Không tìm thấy nhãn hàng",
  brandBlocked: "Nhãn đang có {summary} — không xoá được. Hãy Ẩn nhãn",
  customerBlocked: "Khách đang có {summary} — không xoá được. Hãy đổi trạng thái sang Ngừng",
  purgeBlocked: "Khách đang có {summary} — dữ liệu thật, không xoá kèm được. Xử lý các mục này trước",
} as const;

/** Xoá Khách / Nhãn được không: CEO V6.3 (người thật, ngoài bot / MCP) VÀ có khoá client.delete; tài khoản hệ thống không bao giờ. */
export function clientDeleteAllowed(who: { systemAccount: boolean; systemCeo: boolean; hasDeleteKey: boolean }): boolean {
  return !who.systemAccount && who.systemCeo && who.hasDeleteKey;
}

/** Các loại có số > 0, đúng thứ tự `kinds` — để hiện. Quyết định xoá hay chặn dùng relatedTotal (số hỏng → chặn). */
export function relatedItems<K extends RelatedKind>(kinds: readonly K[], counts: RelatedCounts<K>): RelatedItem[] {
  return kinds.map((kind) => ({ kind, count: Math.max(0, Math.trunc(Number(counts[kind]) || 0)) })).filter((i) => i.count > 0);
}

/**
 * Tổng dữ liệu liên quan. Thiếu 1 loại / số không đọc được → trả Infinity (chặn xoá): thà không xoá còn hơn xoá mất dữ liệu.
 */
export function relatedTotal<K extends RelatedKind>(kinds: readonly K[], counts: Partial<RelatedCounts<K>>): number {
  let total = 0;
  for (const kind of kinds) {
    const n = counts[kind];
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return Number.POSITIVE_INFINITY;
    total += n;
  }
  return total;
}

/** "3 việc, 1 dự án" — câu gốc máy chủ. */
export function relatedSummary(items: readonly RelatedItem[]): string {
  return items.map((i) => `${i.count} ${KIND_LABEL[i.kind]}`).join(", ");
}

export const brandBlockedMessage = (items: readonly RelatedItem[]) => CLIENT_DELETE_MSG.brandBlocked.replace("{summary}", relatedSummary(items));
export const customerBlockedMessage = (items: readonly RelatedItem[]) => CLIENT_DELETE_MSG.customerBlocked.replace("{summary}", relatedSummary(items));

/** "Adiva · CUS006" (không có mã → chỉ tên) — dùng trong câu xác nhận và nhật ký. */
export function nameWithCode(name: string, code: string | null | undefined): string {
  return code ? `${name} · ${code}` : name;
}

/** Số khách tối đa của 1 lần xoá nhiều. */
export const BULK_CLIENT_DELETE_MAX = 500;

/** Danh sách id khách của lần xoá nhiều: bỏ trùng, bỏ giá trị lạ; quá trần → null (báo lỗi). */
export function bulkDeleteIds(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const ids = [...new Set(raw.filter((v): v is string => typeof v === "string" && v.length > 0 && v.length <= 40))];
  if (ids.length === 0 || ids.length > BULK_CLIENT_DELETE_MAX) return null;
  return ids;
}

// ---------- OGS-444 — CEO xoá hẳn khách kèm dữ liệu phụ ----------

/** Số đếm của chế độ xoá kèm (máy chủ đếm, trong transaction khi xoá thật). */
export interface CeoPurgeCounts {
  purge: Partial<RelatedCounts<CeoPurgeKind>>;
  block: Partial<RelatedCounts<CeoPurgeBlockKind>>;
  /** Việc mang nhãn của khách — chỉ gỡ nhãn + gỡ khỏi khách, việc vẫn giữ. */
  unlinkedTasks: number;
}

/** Kết quả xem trước / quyết định xoá kèm — gửi xuống hộp xác nhận. */
export interface CeoPurgePlan {
  /** true = không có mục chặn, số đếm đọc được đủ → cho xác nhận. */
  canDelete: boolean;
  /** Dữ liệu sẽ xoá kèm (loại có số > 0, đúng thứ tự CEO_PURGE_KINDS). */
  purge: RelatedItem[];
  /** Mục đang chặn (loại có số > 0, đúng thứ tự CEO_PURGE_BLOCK_KINDS). */
  blocked: RelatedItem[];
  unlinkedTasks: number;
  /** Câu gốc máy chủ khi bị chặn; null khi xoá được. */
  message: string | null;
}

const safeCount = (n: unknown): number => {
  const v = Number(n);
  return Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0;
};

/**
 * Quyết định xoá kèm: chặn khi còn ≥ 1 mục nhóm chặn, hoặc số đếm thiếu / hỏng ở BẤT KỲ nhóm nào (thà không xoá còn hơn xoá mù).
 */
export function ceoPurgePlan(counts: CeoPurgeCounts): CeoPurgePlan {
  const purge = relatedItems(CEO_PURGE_KINDS, counts.purge as RelatedCounts<CeoPurgeKind>);
  const blocked = relatedItems(CEO_PURGE_BLOCK_KINDS, counts.block as RelatedCounts<CeoPurgeBlockKind>);
  const unlinkedTasks = safeCount(counts.unlinkedTasks);
  const blockTotal = relatedTotal(CEO_PURGE_BLOCK_KINDS, counts.block);
  const purgeReadable = Number.isFinite(relatedTotal(CEO_PURGE_KINDS, counts.purge));
  const unlinkedReadable = typeof counts.unlinkedTasks === "number" && Number.isFinite(counts.unlinkedTasks) && counts.unlinkedTasks >= 0;
  const canDelete = blockTotal === 0 && purgeReadable && unlinkedReadable;
  return { canDelete, purge, blocked, unlinkedTasks, message: canDelete ? null : ceoPurgeBlockedMessage(blocked) };
}

/** "Khách đang có 1 hợp đồng, 2 hoá đơn — dữ liệu thật, không xoá kèm được…" (số hỏng mà không có mục nào → "dữ liệu chưa đọc được"). */
export function ceoPurgeBlockedMessage(blocked: readonly RelatedItem[]): string {
  return CLIENT_DELETE_MSG.purgeBlocked.replace("{summary}", blocked.length ? relatedSummary(blocked) : "dữ liệu chưa đọc được");
}

/** Số liệu { loại: số } gọn cho nhật ký (chỉ loại > 0). */
export function purgeCountsJson(items: readonly RelatedItem[]): Record<string, number> {
  return Object.fromEntries(items.map((i) => [i.kind, i.count]));
}
