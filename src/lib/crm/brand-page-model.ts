import type { WorkViewScope } from "@/lib/tasks/work-view-model";
import { canSeeCommerceTab, isCommercialScope } from "@/lib/crm/customer-profile-model";

// Trang Nhãn hàng (W25 — OGS-216, Mockup V6.3) — THUẦN, dùng chung server / client / test (brand-page-model.test.ts).
// Đường dẫn: /spaces/<space>/customers/<khách>/brands/<nhãn>?tab=… — 9 tab đúng thứ tự. Tab chưa có nội dung hiện "Đang xây dựng".
// Quyền tab (spec mục 8) — tính ở máy chủ mỗi lượt:
//  - Brief đề xuất: CEO / Commercial Manager / Commercial Staff mở được; chỉ Finance / chỉ People thấy tab KHOÁ (tên + biểu tượng khoá).
//  - Vận hành thương mại: cùng luật tab cùng tên ở hồ sơ khách (canSeeCommerceTab — OGS-210); không đủ quyền → ẩn hẳn.
//  - Phụ lục & PRJ: ai xem được phụ lục ở Tài chính (annexCan "view" — CEO / Finance) thấy danh sách; người khác thấy tab KHOÁ.
// Mở link ?tab= sai, tab khoá hoặc tab ẩn → về Tổng quan (resolveBrandTab).

export const BRAND_TABS = ["overview", "brief", "pre-contract", "quotes", "pre-sign", "annexes", "plan-budget", "projects", "commerce"] as const;
export type BrandTab = (typeof BRAND_TABS)[number];

/** Tab dùng lại màn đã có (Báo giá — OGS-176; Phụ lục — OGS-177). 7 tab còn lại hiện "Đang xây dựng". */
export const BRAND_LIVE_TABS: readonly BrandTab[] = ["quotes", "annexes"];

export type BrandTabState = "open" | "locked";

export interface BrandTabEntry {
  key: BrandTab;
  state: BrandTabState;
}

export interface BrandViewer {
  /** Phạm vi xem OGS-174 (session.user.workScope). */
  scope: WorkViewScope | undefined;
  /** Quyền commerce.view (như /commerce). */
  commerceView: boolean;
  /** Xem được phụ lục ở Tài chính (annexCan "view"). */
  annexView: boolean;
}

export function isBrandTab(value: unknown): value is BrandTab {
  return typeof value === "string" && (BRAND_TABS as readonly string[]).includes(value);
}

/** Trạng thái 1 tab với người xem: mở / khoá / null = ẩn hẳn. */
export function brandTabState(tab: BrandTab, viewer: BrandViewer): BrandTabState | null {
  switch (tab) {
    case "brief":
      return isCommercialScope(viewer.scope) ? "open" : "locked";
    case "annexes":
      return viewer.annexView ? "open" : "locked";
    case "commerce":
      return canSeeCommerceTab(viewer.scope, viewer.commerceView) ? "open" : null;
    default:
      return "open";
  }
}

/** Tab trên thanh tab (đúng thứ tự), bỏ tab ẩn. */
export function visibleBrandTabs(viewer: BrandViewer): BrandTabEntry[] {
  const out: BrandTabEntry[] = [];
  for (const key of BRAND_TABS) {
    const state = brandTabState(key, viewer);
    if (state) out.push({ key, state });
  }
  return out;
}

/** ?tab= → tab được mở. Sai / khoá / ẩn → Tổng quan (spec mục 9). */
export function resolveBrandTab(raw: string | readonly string[] | undefined, tabs: readonly BrandTabEntry[]): BrandTab {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return tabs.some((t) => t.key === v && t.state === "open") ? (v as BrandTab) : "overview";
}

/** Đường dẫn trang Nhãn (Tổng quan = không ?tab). */
export function brandPageHref(spaceId: string, customerId: string, brandId: string, tab: BrandTab = "overview"): string {
  const base = `/spaces/${spaceId}/customers/${customerId}/brands/${brandId}`;
  return tab === "overview" ? base : `${base}?tab=${tab}`;
}
