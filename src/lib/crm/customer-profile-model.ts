import { isClosedStatus } from "@/lib/work-item-status";
import { countCustomerWorkFilters, effectiveDeadline, type CustomerWorkTaskFacts } from "@/lib/crm/customer-work-model";

// Hồ sơ khách (OGS-58) — THUẦN, dùng được cả server lẫn client. Test: customer-profile-model.test.ts.
// 6 tab cố định trên URL (?tab=): Tổng quan · Thông tin & Đầu mối · Deal · Dự án & Việc · Hoạt động · Hợp đồng & Thanh toán
// (tab 6 chỉ người có quyền "customer.finance.view"). Bộ lọc nằm trên URL (dealStatus, due, section) để Quay lại / Tiến
// của trình duyệt giữ đúng tab + bộ lọc. Giá trị lạ → bỏ qua (tab lạ → Tổng quan), không báo lỗi.

export const CUSTOMER_PROFILE_TABS = [
  { key: "overview", label: "Tổng quan" },
  { key: "info", label: "Thông tin & Đầu mối" },
  { key: "deals", label: "Deal" },
  { key: "work", label: "Dự án & Việc" },
  { key: "activity", label: "Hoạt động" },
  { key: "finance", label: "Hợp đồng & Thanh toán" },
] as const;

export type CustomerProfileTab = (typeof CUSTOMER_PROFILE_TABS)[number]["key"];

/** Mục con của tab Hoạt động (?section=) — gom 4 tab cũ. */
export const ACTIVITY_SECTIONS = [
  { key: "timeline", label: "Dòng thời gian" },
  { key: "activities", label: "Hoạt động" },
  { key: "comments", label: "Bình luận" },
  { key: "history", label: "Lịch sử thay đổi" },
] as const;

export type ActivitySection = (typeof ACTIVITY_SECTIONS)[number]["key"];

/** Bộ lọc tab Deal (?dealStatus=) — theo pha deal (deal-outcome.ts). */
export type DealStatusFilter = "open" | "won" | "lost";
/**
 * Bộ lọc tab Dự án & Việc mà thẻ Tổng quan dẫn tới (?due=). Tab đọc ?due= ở trình duyệt (customerWorkFilterCodec — cả các lọc
 * khác của OGS-61: today / unassigned / done); "Đến hạn" = DUE_SOON_DAYS ngày tới, tính cả hôm nay (customer-work-model.ts).
 */
export type DueFilter = "soon" | "overdue";

export interface CustomerProfileView {
  tab: CustomerProfileTab;
  /** Chỉ có nghĩa khi tab = activity. */
  section: ActivitySection;
  dealStatus: DealStatusFilter | null;
}

type Raw = string | string[] | undefined;

const first = (raw: Raw): string | undefined => (Array.isArray(raw) ? raw[0] : raw);

const TAB_KEYS: ReadonlySet<string> = new Set(CUSTOMER_PROFILE_TABS.map((t) => t.key));
const SECTION_KEYS: ReadonlySet<string> = new Set(ACTIVITY_SECTIONS.map((s) => s.key));

/** Khoá tab cũ (trước OGS-58) → mục của tab Hoạt động. */
const LEGACY_ACTIVITY_TABS: Readonly<Record<string, ActivitySection>> = {
  timeline: "timeline",
  activities: "activities",
  comments: "comments",
  history: "history",
};

export function isCustomerProfileTab(value: unknown): value is CustomerProfileTab {
  return typeof value === "string" && TAB_KEYS.has(value);
}

export function parseDealStatus(raw: Raw): DealStatusFilter | null {
  const v = first(raw);
  return v === "open" || v === "won" || v === "lost" ? v : null;
}

/** Deal mở sẵn ở tab Deal (?deal=<id> — OGS-62: kết quả tìm deal, deal vừa tạo từ "+ Tạo nhanh"). Không phải id hợp lệ → null. */
export function parseOpenDealId(raw: Raw): string | null {
  const v = first(raw);
  return typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : null;
}

/**
 * searchParams → tab + bộ lọc. Link cũ ?tab=timeline|activities|comments|history → tab Hoạt động đúng mục; ?compose=
 * (khung soạn ở Dòng thời gian, không kèm tab) → Hoạt động / Dòng thời gian. Bộ lọc không thuộc tab đang mở bị bỏ.
 */
export function parseCustomerProfileView(sp: { tab?: Raw; section?: Raw; dealStatus?: Raw; compose?: Raw }): CustomerProfileView {
  const rawTab = first(sp.tab);
  const rawSection = first(sp.section);
  let tab: CustomerProfileTab = "overview";
  let section: ActivitySection = rawSection && SECTION_KEYS.has(rawSection) ? (rawSection as ActivitySection) : "timeline";
  if (rawTab && Object.hasOwn(LEGACY_ACTIVITY_TABS, rawTab)) {
    tab = "activity";
    section = LEGACY_ACTIVITY_TABS[rawTab];
  } else if (isCustomerProfileTab(rawTab)) {
    tab = rawTab;
  } else if (rawTab === undefined && first(sp.compose)) {
    tab = "activity";
    section = "timeline";
  }
  return {
    tab,
    section: tab === "activity" ? section : "timeline",
    dealStatus: tab === "deals" ? parseDealStatus(sp.dealStatus) : null,
  };
}

/** Đường dẫn tới 1 tab (+ bộ lọc). Tổng quan = đường dẫn gốc (không ?tab). */
export function customerProfileHref(
  base: string,
  tab: CustomerProfileTab,
  filters: { section?: ActivitySection | null; dealStatus?: DealStatusFilter | null; due?: DueFilter | null } = {},
): string {
  if (tab === "overview") return base;
  const q = new URLSearchParams({ tab });
  if (tab === "activity" && filters.section && filters.section !== "timeline") q.set("section", filters.section);
  if (tab === "deals" && filters.dealStatus) q.set("dealStatus", filters.dealStatus);
  if (tab === "work" && filters.due) q.set("due", filters.due);
  return `${base}?${q.toString()}`;
}

/** Tab người xem thấy trên thanh tab: tab 6 chỉ khi có quyền Finance. */
export function visibleCustomerProfileTabs(canViewFinance: boolean): (typeof CUSTOMER_PROFILE_TABS)[number][] {
  return CUSTOMER_PROFILE_TABS.filter((t) => t.key !== "finance" || canViewFinance);
}

// ---------- Dự án & Việc (dữ liệu OGS-61: dự án / task gắn khách qua bảng nối) ----------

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
  /** Cùng luật bộ lọc của tab Dự án & Việc (customer-work-model.ts) — thẻ bấm xuống thấy đúng số việc. */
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
