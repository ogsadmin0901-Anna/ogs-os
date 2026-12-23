// Luật THUẦN của ô tìm chung trên thanh trên (OGS-62): chuẩn hoá từ khoá, nhận dạng mã, xếp khớp chính xác lên đầu, thứ tự nhóm,
// đường dẫn mở bản ghi gốc. Dùng chung cho server (src/actions/global-search.ts), ô tìm (src/components/os/global-search.tsx)
// và test — không import db. Không tìm theo mã TASK / PRJ (OGS-35 sẽ thêm vào hàm tìm).

import { parseTaskCode } from "@/lib/crm/customer-work-model";

/** Gõ từ 2 ký tự mới tìm (spec mục 7 / 12 — đổi hằng số nếu PO đổi). */
export const SEARCH_MIN_CHARS = 2;
/** Mỗi nhóm hiện tối đa 5 dòng (ô tìm trên thanh trên). API /api/v1/search trả tối đa SEARCH_FETCH_LIMIT dòng. */
export const SEARCH_GROUP_LIMIT = 5;
/** Từ khoá dài hơn bị cắt (chặn truy vấn quá dài). */
export const SEARCH_QUERY_MAX = 100;
/** Số dòng lấy về mỗi nhóm trước khi xếp hạng rồi cắt còn SEARCH_GROUP_LIMIT. */
export const SEARCH_FETCH_LIMIT = 20;

export type SearchGroupKey = "customer" | "deal" | "project" | "task";

/** Thứ tự nhóm mặc định: Khách · Deal · Dự án · Task. */
export const SEARCH_GROUP_ORDER: readonly SearchGroupKey[] = ["customer", "deal", "project", "task"];

export const SEARCH_GROUP_LABEL: Record<SearchGroupKey, string> = {
  customer: "Khách",
  deal: "Deal",
  project: "Dự án",
  task: "Task",
};

export const SEARCH_EMPTY = "Không tìm thấy kết quả";
export const SEARCH_ERROR = "Không tìm được, thử lại";
export const SEARCH_PLACEHOLDER = "Tìm khách, dự án hoặc việc";

/** 1 dòng kết quả. */
export interface SearchHit {
  id: string;
  title: string;
  /** Mã hiện chính: CUS… (khách), DEAL… (deal). Dự án / task chưa có mã mới → null. */
  code: string | null;
  /** Mã cũ: khoá theo space OGS-… (task, deal) — hiện kèm nhãn "Mã cũ". Khách: luôn null (OGS-93 bỏ Mã cũ của khách). */
  oldCode: string | null;
  /** Dòng phụ: space, khách của deal, loại việc… */
  meta: string | null;
  href: string;
  /** Gõ đúng mã (CUS / KH / DEAL / OGS-…) của dòng này. */
  exact: boolean;
}

export interface SearchGroup {
  key: SearchGroupKey;
  label: string;
  /** Tổng số bản ghi khớp mà người xem có quyền xem (cùng điều kiện quyền với các dòng). */
  total: number;
  hits: SearchHit[];
}

export interface GlobalSearchResult {
  query: string;
  groups: SearchGroup[];
}

/**
 * Bỏ khoảng trắng thừa (hai đầu + giữa các chữ), gộp dấu về dạng dựng sẵn (NFC — "a" + dấu rời thành "á" để SQL bỏ dấu đúng), cắt còn
 * SEARCH_QUERY_MAX ký tự. Không phải chuỗi → "".
 */
export function normalizeSearchQuery(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.normalize("NFC").replace(/\s+/g, " ").trim().slice(0, SEARCH_QUERY_MAX).trim();
}

/**
 * Chữ để so không dấu, không phân biệt hoa thường (OGS-181): "Khách Hàng Đà Nẵng" → "khach hang da nang". Cùng ý với hàm SQL
 * public.ogs_search_norm (prisma/sql/2026-12-19-ogs181-search.sql) — dùng để xếp hạng dòng ở máy chủ.
 */
export function foldSearchText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

/**
 * Escape ký tự đại diện của LIKE (`%`, `_`) và ký tự escape (`\\`) để từ khoá được so đúng chữ (OGS-181 mục 9). Dùng với
 * `LIKE … ESCAPE '\\'`.
 */
export function escapeLikePattern(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Đủ dài để tìm (đã chuẩn hoá). */
export function canSearch(query: string): boolean {
  return normalizeSearchQuery(query).length >= SEARCH_MIN_CHARS;
}

/** Khoá task theo space trong từ khoá ("OGS-55", "ogs 55", "#OGS-55") → { key, number }; không phải mã → null. */
export function parseSearchTaskKey(query: string): { key: string; number: number } | null {
  return parseTaskCode(query);
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Từ khoá khớp ĐÚNG 1 trong các mã (không phân biệt hoa thường; mã task "OGS-55" khớp cả "ogs 55"). Mã rỗng bỏ qua.
 */
export function isExactCodeMatch(query: string, codes: readonly (string | null | undefined)[]): boolean {
  const q = normalizeSearchQuery(query);
  if (!q) return false;
  const key = parseSearchTaskKey(q);
  return codes.some((code) => {
    if (!code) return false;
    if (same(code.trim(), q)) return true;
    if (!key) return false;
    const other = parseSearchTaskKey(code);
    return !!other && other.key === key.key && other.number === key.number;
  });
}

/** Hạng của 1 dòng: 0 đúng mã · 1 tên trùng hẳn · 2 tên bắt đầu bằng từ khoá · 3 còn lại. */
function rankOf(hit: Pick<SearchHit, "title" | "exact">, q: string): number {
  if (hit.exact) return 0;
  const title = foldSearchText(hit.title.trim());
  if (title === q) return 1;
  if (title.startsWith(q)) return 2;
  return 3;
}

/**
 * Xếp dòng: đúng mã lên đầu, rồi tên trùng hẳn, tên bắt đầu bằng từ khoá, còn lại giữ thứ tự server trả. Bỏ dòng trùng id
 * (dòng khớp mã được nạp riêng nên có thể trùng). Cắt còn `limit` dòng.
 */
export function rankSearchHits<T extends Pick<SearchHit, "id" | "title" | "exact">>(hits: readonly T[], query: string, limit = SEARCH_GROUP_LIMIT): T[] {
  const q = foldSearchText(normalizeSearchQuery(query));
  const seen = new Set<string>();
  const unique: { hit: T; index: number }[] = [];
  hits.forEach((hit, index) => {
    if (seen.has(hit.id)) return;
    seen.add(hit.id);
    unique.push({ hit, index });
  });
  return unique
    .sort((a, b) => rankOf(a.hit, q) - rankOf(b.hit, q) || a.index - b.index)
    .slice(0, Math.max(0, limit))
    .map((x) => x.hit);
}

/**
 * Nhóm hiện ra: bỏ nhóm không có dòng nào; nhóm có dòng đúng mã đứng đầu (gõ DEAL001 thì Deal lên trên Khách), còn lại theo
 * thứ tự Khách · Deal · Dự án · Task.
 */
export function orderSearchGroups(groups: readonly SearchGroup[]): SearchGroup[] {
  const pos = (key: SearchGroupKey) => SEARCH_GROUP_ORDER.indexOf(key);
  const hasExact = (g: SearchGroup) => (g.hits.some((h) => h.exact) ? 0 : 1);
  return groups.filter((g) => g.hits.length > 0).sort((a, b) => hasExact(a) - hasExact(b) || pos(a.key) - pos(b.key));
}

/** Danh sách dòng phẳng theo thứ tự hiện (di chuyển bằng phím mũi tên). */
export function flattenSearchHits(groups: readonly SearchGroup[]): SearchHit[] {
  return groups.flatMap((g) => g.hits);
}

/** Chữ số đếm cạnh tên nhóm: "5" / "12" — tổng có quyền xem. */
export function searchGroupCountText(group: Pick<SearchGroup, "total" | "hits">): string {
  return String(Math.max(group.total, group.hits.length));
}

// ---------- Đường dẫn mở bản ghi gốc ----------

const seg = (s: string) => encodeURIComponent(s);

export function customerHref(spaceId: string, customerId: string): string {
  return `/spaces/${seg(spaceId)}/customers/${seg(customerId)}`;
}

/** Hồ sơ deal: tab Deal của hồ sơ khách mở sẵn deal (?deal=). Deal chưa gắn khách → trang việc gốc. */
export function dealHref(spaceId: string, dealId: string, customerId: string | null | undefined): string {
  if (!customerId) return workItemHref(spaceId, dealId);
  return `${customerHref(spaceId, customerId)}?tab=deals&deal=${seg(dealId)}`;
}

export function projectHref(spaceId: string, projectId: string): string {
  return `/spaces/${seg(spaceId)}/projects/${seg(projectId)}`;
}

export function workItemHref(spaceId: string, itemId: string): string {
  return `/spaces/${seg(spaceId)}/work-items/${seg(itemId)}`;
}
