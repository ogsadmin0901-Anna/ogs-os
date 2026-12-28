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

export type RelatedKind = BrandRelatedKind | CustomerRelatedKind;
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
};

// i18n-ignore — câu gốc máy chủ; màn hình hiện qua bảng serverErrors (src/i18n/server-error-sources.ts)
export const CLIENT_DELETE_MSG = {
  denied: "Chỉ CEO V6.3 xoá được Khách hàng / Nhãn hàng",
  customerNotFound: "Không tìm thấy khách hàng",
  brandNotFound: "Không tìm thấy nhãn hàng",
  brandBlocked: "Nhãn đang có {summary} — không xoá được. Hãy Ẩn nhãn",
  customerBlocked: "Khách đang có {summary} — không xoá được. Hãy đổi trạng thái sang Ngừng",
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
