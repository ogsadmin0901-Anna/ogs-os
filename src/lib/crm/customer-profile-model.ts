import { isClosedStatus } from "@/lib/work-item-status";
import { countCustomerWorkFilters, effectiveDeadline, type CustomerWorkTaskFacts } from "@/lib/crm/customer-work-model";
import type { WorkViewScope } from "@/lib/tasks/work-view-model";

// Hồ sơ khách (OGS-58, sắp lại theo Mockup V6.3 — OGS-210) — THUẦN, dùng được cả server lẫn client. Test: customer-profile-model.test.ts.
// Thanh tab: "Danh sách" (link về danh sách khách, giữ bộ lọc — KHÔNG phải tab) · 4 tab trên URL (?tab=): Tổng quan · Thông tin & Đầu mối
// (gồm phần Hoạt động cũ) · Danh mục việc (cây Nhãn → Dự án → Việc → Việc con) · Vận hành thương mại (chỉ CEO / Manager / Staff có
// commerce.view — canSeeCommerceTab). Link cũ ?tab= chuyển về tab mới gần nhất (LEGACY_TABS — spec OGS-210 mục 5). Giá trị lạ → Tổng quan.

export const CUSTOMER_PROFILE_TABS = [
  { key: "overview", label: "Tổng quan" },
  { key: "info", label: "Thông tin & Đầu mối" },
  { key: "catalog", label: "Danh mục việc" },
  { key: "commerce", label: "Vận hành thương mại" },
] as const;

export type CustomerProfileTab = (typeof CUSTOMER_PROFILE_TABS)[number]["key"];

/** 4 khối của phần Hoạt động (xếp dưới phần Đầu mối ở tab Thông tin & Đầu mối — OGS-210). */
export const ACTIVITY_SECTIONS = [
  { key: "timeline", label: "Dòng thời gian" },
  { key: "activities", label: "Hoạt động" },
  { key: "comments", label: "Bình luận" },
  { key: "history", label: "Lịch sử thay đổi" },
] as const;

export type ActivitySection = (typeof ACTIVITY_SECTIONS)[number]["key"];

/** id khối Hoạt động trong trang (link #… cuộn tới đúng khối). */
export const activitySectionAnchor = (section: ActivitySection) => `customer-activity-${section}`;

/**
 * Bộ lọc Hạn của tab Danh mục việc mà thẻ Tổng quan dẫn tới (?due=). Tab đọc ?due= ở trình duyệt (customerWorkFilterCodec);
 * "Đến hạn" = DUE_SOON_DAYS ngày tới, tính cả hôm nay (customer-work-model.ts).
 */
export type DueFilter = "soon" | "overdue";

/** Dòng báo khi mở link cũ: ?tab=finance → "Hợp đồng & Thanh toán đã chuyển sang trang Nhãn hàng / Dự án". */
export type CustomerProfileNotice = "financeMoved";

export interface CustomerProfileView {
  tab: CustomerProfileTab;
  notice: CustomerProfileNotice | null;
}

type Raw = string | string[] | undefined;

const first = (raw: Raw): string | undefined => (Array.isArray(raw) ? raw[0] : raw);

const TAB_KEYS: ReadonlySet<string> = new Set(CUSTOMER_PROFILE_TABS.map((t) => t.key));

/** Link cũ ?tab= → tab mới (spec OGS-210 mục 5; timeline / activities / comments / history là khoá cũ trước OGS-58). */
const LEGACY_TABS: Readonly<Record<string, { tab: CustomerProfileTab; notice?: CustomerProfileNotice }>> = {
  deals: { tab: "overview" },
  work: { tab: "catalog" },
  activity: { tab: "info" },
  timeline: { tab: "info" },
  activities: { tab: "info" },
  comments: { tab: "info" },
  history: { tab: "info" },
  finance: { tab: "overview", notice: "financeMoved" },
};

export function isCustomerProfileTab(value: unknown): value is CustomerProfileTab {
  return typeof value === "string" && TAB_KEYS.has(value);
}

/** Deal mở sẵn (?deal=<id> — OGS-62). Tab Deal đã bỏ (OGS-210) — giữ để đọc link cũ không lỗi. Không phải id hợp lệ → null. */
export function parseOpenDealId(raw: Raw): string | null {
  const v = first(raw);
  return typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : null;
}

/**
 * searchParams → tab (+ dòng báo). Link cũ theo LEGACY_TABS; ?compose= (khung soạn ở Dòng thời gian, không kèm tab) → Thông tin & Đầu
 * mối (phần Hoạt động). CHƯA xét quyền — trang gọi resolveCustomerProfileView để đưa tab không được thấy về Tổng quan.
 */
export function parseCustomerProfileView(sp: { tab?: Raw; compose?: Raw }): CustomerProfileView {
  const rawTab = first(sp.tab);
  if (rawTab && Object.hasOwn(LEGACY_TABS, rawTab)) {
    const legacy = LEGACY_TABS[rawTab];
    return { tab: legacy.tab, notice: legacy.notice ?? null };
  }
  if (isCustomerProfileTab(rawTab)) return { tab: rawTab, notice: null };
  if (rawTab === undefined && first(sp.compose)) return { tab: "info", notice: null };
  return { tab: "overview", notice: null };
}

/** Tab người xem không được thấy (mở thẳng link) → Tổng quan, không trả nội dung tab (spec mục 8). */
export function resolveCustomerProfileView(view: CustomerProfileView, visible: readonly { key: CustomerProfileTab }[]): CustomerProfileView {
  return visible.some((t) => t.key === view.tab) ? view : { tab: "overview", notice: view.notice };
}

/** Đường dẫn tới 1 tab (+ bộ lọc / khối). Tổng quan = đường dẫn gốc (không ?tab). */
export function customerProfileHref(
  base: string,
  tab: CustomerProfileTab,
  filters: { due?: DueFilter | null; section?: ActivitySection | null } = {},
): string {
  const hash = tab === "info" && filters.section ? `#${activitySectionAnchor(filters.section)}` : "";
  if (tab === "overview") return base;
  const q = new URLSearchParams({ tab });
  if (tab === "catalog" && filters.due) q.set("due", filters.due);
  return `${base}?${q.toString()}${hash}`;
}

/**
 * Thấy / mở tab Vận hành thương mại (OGS-210 mục 8): có quyền commerce.view (như /commerce) VÀ có vai CEO, Manager hoặc Staff (OGS-166 /
 * nhóm vai của OGS-174). Chỉ vai Finance (hoặc chỉ People) → không thấy; vừa Finance vừa Manager / Staff → vẫn thấy. CEO / Admin = phạm
 * vi "all".
 */
export function canSeeCommerceTab(scope: WorkViewScope | undefined, hasCommerceView: boolean): boolean {
  return hasCommerceView && isCommercialScope(scope);
}

/**
 * Người xem thuộc nhóm vai CEO, Commercial Manager hoặc Commercial Staff (nhóm vai của OGS-174 — hợp quyền khi nhiều vai). Chỉ Finance /
 * chỉ People → false. CEO / Admin = phạm vi "all". Dùng chung cho tab Vận hành thương mại (OGS-210) và tab Brief đề xuất của trang Nhãn (OGS-216).
 */
export function isCommercialScope(scope: WorkViewScope | undefined): boolean {
  if (!scope) return false;
  if (scope.kind === "all") return true;
  return scope.groups.includes("ceo") || scope.groups.includes("manager") || scope.groups.includes("staff");
}

/** Tab người xem thấy trên thanh tab: Vận hành thương mại chỉ khi canSeeCommerceTab. */
export function visibleCustomerProfileTabs(canSeeCommerce: boolean): (typeof CUSTOMER_PROFILE_TABS)[number][] {
  return CUSTOMER_PROFILE_TABS.filter((t) => t.key !== "commerce" || canSeeCommerce);
}

// ---------- Tab "Danh sách": về danh sách khách, giữ bộ lọc ----------

/** Khoá sessionStorage giữ phần ?… của danh sách khách (theo space) — danh sách ghi, nút "Danh sách" ở hồ sơ đọc. */
export const customerListSearchKey = (spaceId: string) => `ogs:customer-list-search:${spaceId}`;

const LIST_SEARCH_MAX = 2000;

/** Link về danh sách khách: kèm bộ lọc đã lưu nếu hợp lệ ("?…", không quá dài, không chứa # / xuống dòng); không thì trang gốc. */
export function customerListHref(spaceId: string, storedSearch: string | null | undefined): string {
  const base = `/spaces/${spaceId}/customers`;
  if (typeof storedSearch !== "string" || storedSearch.length < 2 || storedSearch.length > LIST_SEARCH_MAX) return base;
  if (!storedSearch.startsWith("?") || /[#\s]/.test(storedSearch)) return base;
  return `${base}${storedSearch}`;
}

// ---------- Danh mục việc / Tổng quan (dữ liệu OGS-61: dự án / task gắn khách qua bảng nối) ----------

/** Dự án "đang chạy" = chưa Hoàn thành, không Tạm dừng, không Đã huỷ. */
const STOPPED_PROJECT: ReadonlySet<string> = new Set(["DONE", "PAUSED", "CANCELLED"]);

/** Dự án đang chạy của khách (khối "Dự án" ở Tổng quan — OGS-142), giữ thứ tự đầu vào (mới gắn trước). */
export function runningCustomerProjects<T extends { status: string }>(projects: readonly T[]): T[] {
  return projects.filter((p) => !STOPPED_PROJECT.has(p.status));
}

/** Tên trạng thái hồ sơ "đang phục vụ" khách (danh mục chuẩn 10.3 — "Active", VI hiện "Đang hợp tác"). */
export const SERVING_PROFILE_STATUS = "Active";

/**
 * Trạng thái hồ sơ để gợi ý khi deal Thắng (OGS-142 — "Chuyển khách sang trạng thái đang phục vụ?"): mục "Active" trong danh mục của
 * space (so tên không phân biệt hoa thường / khoảng trắng). Không có → null (không hỏi).
 */
export function servingProfileStatus<T extends { name: string }>(statuses: readonly T[]): T | null {
  const key = SERVING_PROFILE_STATUS.toLowerCase();
  return statuses.find((s) => s.name.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase() === key) ?? null;
}

export interface WorkSummaryTask extends CustomerWorkTaskFacts {
  id: string;
}

export interface CustomerWorkSummary<T extends WorkSummaryTask> {
  runningProjects: number;
  /** Cùng luật bộ lọc Hạn của tab Danh mục việc (customer-work-model.ts) — thẻ bấm xuống thấy đúng số việc. */
  soon: number;
  overdue: number;
  /** Việc chưa xong có hạn gần nhất (việc quá hạn lâu nhất đứng đầu). null = không có. */
  next: T | null;
}

export function summarizeCustomerWork<T extends WorkSummaryTask>(
  work: { projects: readonly { status: string }[]; tasks: readonly T[] },
  now: Date,
): CustomerWorkSummary<T> {
  const counts = countCustomerWorkFilters(work.tasks, now);
  let next: T | null = null;
  let nextDue = Infinity;
  for (const t of work.tasks) {
    if (isClosedStatus(t.status)) continue;
    const due = effectiveDeadline(t)?.getTime();
    if (due !== undefined && due < nextDue) {
      next = t;
      nextDue = due;
    }
  }
  return {
    runningProjects: runningCustomerProjects(work.projects).length,
    soon: counts.soon,
    overdue: counts.overdue,
    next,
  };
}

/** Số trên thẻ Tổng quan: 0 / không có dữ liệu → null (thẻ hiện "Chưa có", không hiện số 0). */
export function countOrNone(n: number | null | undefined): number | null {
  return typeof n === "number" && n > 0 ? n : null;
}

/**
 * Dạng khách đủ để đọc Trạng thái hồ sơ (Pipeline Stage — danh mục 10.3). Trường `profileStatus` do OGS-57 thêm vào
 * `Customer360.customer` (getCustomer360 chọn `profileStatus: { select: { id, name } }` — xem nhánh ai/OGS-57). Khai báo
 * tuỳ chọn để nhánh này chạy được khi OGS-57 chưa gộp; gộp xong thì TypeScript kiểm kiểu `{ name: string } | null`
 * (OGS-57 đổi kiểu trường → tsc báo lỗi ở trang hồ sơ). Gộp OGS-58 SAU OGS-57.
 */
export interface CustomerWithProfileStatus {
  id: string;
  profileStatus?: { name: string } | null;
}

/** Tên Trạng thái hồ sơ; chưa chọn / chưa có trường → null (hiện "Chưa có"). */
export function pickProfileStatus(customer: CustomerWithProfileStatus): string | null {
  const name = customer.profileStatus?.name?.trim();
  return name ? name : null;
}
