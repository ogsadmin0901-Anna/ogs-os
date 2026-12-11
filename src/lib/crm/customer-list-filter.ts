// Tìm kiếm, bộ lọc, view sẵn của danh sách Khách hàng (OGS-57) — THUẦN (client + test). Trang nạp cả danh sách khách
// của space 1 lần (getCustomers + getCustomerListMetrics gộp theo khách); lọc / tìm chạy ở trình duyệt, không gọi lại server.

import { catalogKey } from "@/lib/crm/customer-catalog-model";

/** Trường dùng để tìm / lọc 1 khách. */
export interface FilterableCustomer {
  name: string;
  code?: string | null;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
  owner?: { id: string } | null;
  profileStatusId?: string | null;
}

const digitsOf = (s: string) => s.replace(/\D/g, "");

/**
 * Ô tìm kiếm: tên, mã KH (CUS / KH), công ty, email, SĐT — không phân biệt hoa thường (OGS-93: bỏ tìm theo Mã cũ). SĐT so cả theo chữ số
 * (gõ "0901234" ra "090 123 4567").
 */
export function matchesCustomerSearch(c: FilterableCustomer, query: string): boolean {
  const q = query.normalize("NFC").trim().toLowerCase();
  if (!q) return true;
  const hit = [c.name, c.code, c.company, c.email, c.phone].some((v) => v?.normalize("NFC").toLowerCase().includes(q));
  if (hit) return true;
  const qd = digitsOf(q);
  return qd.length >= 3 && qd.length === q.replace(/[\s.\-()+]/g, "").length && !!c.phone && digitsOf(c.phone).includes(qd);
}

// ── View sẵn (tab trên đầu danh sách) ──

export const CUSTOMER_PRESETS = [
  { value: "all", label: "Tất cả" },
  // OGS-113: tên ngắn — Đang hợp tác (trạng thái Active), Cần liên hệ lại (Pitching / Dealing contract).
  { value: "active", label: "Đang hợp tác" },
  { value: "followup", label: "Cần liên hệ lại" },
  { value: "nopic", label: "Thiếu PIC" },
] as const;
export type CustomerPreset = (typeof CUSTOMER_PRESETS)[number]["value"];

/** `?preset=` → view; lạ / thiếu → "Tất cả". */
export function parseCustomerPreset(raw: string | null | undefined): CustomerPreset {
  return CUSTOMER_PRESETS.some((p) => p.value === raw) ? (raw as CustomerPreset) : "all";
}

/** Tên trạng thái của view (so không phân biệt hoa thường / khoảng trắng — danh mục đổi tên thì view theo tên mới). */
const ACTIVE_STATUS = catalogKey("Active");
const FOLLOW_UP_STATUSES = new Set(["Pitching", "Dealing contract"].map(catalogKey));

/** Khách có thuộc view không. `statusName` = id trạng thái → tên (danh mục của space). */
export function matchesCustomerPreset(c: FilterableCustomer, preset: CustomerPreset, statusName: (id: string) => string | undefined): boolean {
  if (preset === "all") return true;
  if (preset === "nopic") return !c.owner;
  const name = c.profileStatusId ? statusName(c.profileStatusId) : undefined;
  const key = name ? catalogKey(name) : null;
  if (preset === "active") return key === ACTIVE_STATUS;
  return !!key && FOLLOW_UP_STATUSES.has(key);
}

/**
 * Id trạng thái của tab "Cần liên hệ lại" (Pitching + Dealing contract) theo danh mục của space, đúng thứ tự danh mục (OGS-133: bấm
 * tab = tick sẵn các trạng thái này ở ô Status). Space chưa có trạng thái nào khớp → [].
 */
export function followUpStatusIds(statuses: readonly { id: string; name: string }[]): string[] {
  return statuses.filter((s) => FOLLOW_UP_STATUSES.has(catalogKey(s.name))).map((s) => s.id);
}

/** View follow up xếp theo tương tác gần nhất, cũ nhất lên trước (chưa tương tác lên đầu). */
export const presetSortsByOldestTouch = (preset: CustomerPreset) => preset === "followup";

// ── Lọc Deal mở / Tương tác gần nhất ──

export type DealFilter = "" | "open" | "no_open";
export type TouchFilter = "" | "touch_7" | "touch_30" | "stale_touch";

export const DEAL_FILTER_OPTIONS: readonly { value: DealFilter; label: string }[] = [
  { value: "", label: "Tất cả" },
  { value: "open", label: "Có" },
  { value: "no_open", label: "Không" },
];

export const TOUCH_FILTER_OPTIONS: readonly { value: TouchFilter; label: string }[] = [
  { value: "", label: "Tất cả" },
  { value: "touch_7", label: "≤ 7 ngày" },
  { value: "touch_30", label: "≤ 30 ngày" },
  { value: "stale_touch", label: "> 30 ngày hoặc chưa có" },
];

/** `?f=open,touch_7` (giữ được link cũ ?f=open,stale_touch) → 2 bộ lọc. */
export function parseListFlags(f: string | null | undefined): { deal: DealFilter; touch: TouchFilter } {
  const parts = (f ?? "").split(",");
  const deal = (["open", "no_open"] as const).find((x) => parts.includes(x)) ?? "";
  const touch = (["touch_7", "touch_30", "stale_touch"] as const).find((x) => parts.includes(x)) ?? "";
  return { deal, touch };
}

export const listFlagsParam = (deal: DealFilter, touch: TouchFilter) => [deal, touch].filter(Boolean).join(",");

export function matchesDealFilter(openDeals: number, filter: DealFilter): boolean {
  if (filter === "open") return openDeals > 0;
  if (filter === "no_open") return openDeals <= 0;
  return true;
}

/** Cộng / trừ ngày trên "YYYY-MM-DD". */
function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Tương tác gần nhất (ngày VN "YYYY-MM-DD", null = chưa có) so với hôm nay: ≤ 7 ngày / ≤ 30 ngày / > 30 ngày hoặc chưa có.
 */
export function matchesTouchFilter(lastTouchYmd: string | null, today: string, filter: TouchFilter): boolean {
  if (!filter) return true;
  if (filter === "stale_touch") return !lastTouchYmd || lastTouchYmd < addDays(today, -30);
  if (!lastTouchYmd) return false;
  return lastTouchYmd >= addDays(today, filter === "touch_7" ? -7 : -30);
}

/** Ô lọc theo danh mục (Ngành / Trạng thái / Nguồn): "" = tất cả, NONE = chưa có, còn lại = id. */
export const NONE_FILTER = "__none";

export function matchesRefFilter(id: string | null | undefined, filter: string): boolean {
  if (!filter) return true;
  if (filter === NONE_FILTER) return !id;
  return id === filter;
}

/**
 * Ô lọc danh mục chọn nhiều (OGS-133): [] = tất cả; khách khớp BẤT KỲ giá trị đã chọn (OR) — NONE khớp khách chưa có.
 */
export function matchesRefFilters(id: string | null | undefined, filters: readonly string[]): boolean {
  return filters.length === 0 || filters.some((f) => matchesRefFilter(id, f));
}
