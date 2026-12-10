// Bộ lọc danh sách Khách hàng trên URL (OGS-63 phần B + OGS-57) — THUẦN, có test (customer-list-query.test.ts). Giao diện:
// src/components/sales/customer/customer-list-table.tsx (useUrlState).
// URL: ?preset=active|followup|nopic (view sẵn — OGS-57) &f=open|no_open,touch_7|touch_30|stale_touch (Deal mở + Tương tác gần nhất)
// &sort=touch &pic=<userId> &src=<nguồn lead id | none> &st=<trạng thái hồ sơ id | none> &ind=<ngành id | none> &view=sheet.
// OGS-63 đưa PIC + Nguồn lead lên URL (trước chỉ giữ trong trang — EXC-1987 G3) để Back / copy link giữ đúng danh sách. Ô tìm kiếm
// KHÔNG lên URL (có thể chứa tên, SĐT, email — spec OGS-63 mục 6). Giá trị lạ → mặc định, không báo lỗi.

import { parseCustomerPageView, type CustomerPageView } from "@/lib/crm/customer-profile";
import {
  CUSTOMER_PRESETS,
  NONE_FILTER,
  TOUCH_FILTER_OPTIONS,
  listFlagsParam,
  parseCustomerPreset,
  parseListFlags,
  type CustomerPreset,
  type DealFilter,
  type TouchFilter,
} from "@/lib/crm/customer-list-filter";
import { firstParam, isCodeLike, type UrlCodec } from "@/lib/url-state-model";

export const CUSTOMER_SORTS = [
  { value: "new", label: "Mới tạo" },
  { value: "touch", label: "Tương tác gần nhất" },
] as const;
export type CustomerSort = (typeof CUSTOMER_SORTS)[number]["value"];

/** Không lọc (PIC / Nguồn lead / Trạng thái / Ngành). */
export const ALL = "";
/** "Chưa gán / Chưa có" trong trang; trên URL ghi "none". */
export const NONE = NONE_FILTER;
const NONE_URL = "none";

export interface CustomerListQuery {
  /** View sẵn (tab trên đầu danh sách — OGS-57). */
  preset: CustomerPreset;
  /** Deal mở: Có / Không — chỉ khi người xem thấy cột Deal mở. */
  deal: DealFilter;
  /** Tương tác gần nhất: ≤ 7 ngày / ≤ 30 ngày / > 30 ngày hoặc chưa có. */
  touch: TouchFilter;
  sort: CustomerSort;
  pic: string;
  source: string;
  /** Trạng thái hồ sơ (id | NONE). */
  status: string;
  /** Ngành (id | NONE). */
  industry: string;
  view: CustomerPageView;
}

export const CUSTOMER_LIST_KEYS = ["preset", "f", "sort", "pic", "src", "st", "ind", "view"] as const;

export const parseCustomerSort = (raw: string | null | undefined): CustomerSort => CUSTOMER_SORTS.find((s) => s.value === raw)?.value ?? "new";

export interface CustomerListCodecOptions {
  /** Người xem thấy chỉ số deal — false: bỏ lọc Deal mở. */
  showSales: boolean;
  /** Người chọn được ở ô PIC. */
  picIds: ReadonlySet<string>;
  /** Nguồn lead chọn được. */
  sourceIds: ReadonlySet<string>;
  /** Trạng thái hồ sơ chọn được (thiếu = không nhận ?st). */
  statusIds?: ReadonlySet<string>;
  /** Ngành chọn được (thiếu = không nhận ?ind). */
  industryIds?: ReadonlySet<string>;
}

const EMPTY_IDS: ReadonlySet<string> = new Set();

/** ?src / ?st / ?ind → id hợp lệ, NONE ("none") hoặc ALL. */
function parseRef(raw: string, ids: ReadonlySet<string>): string {
  if (raw === NONE_URL) return NONE;
  return isCodeLike(raw) && ids.has(raw) ? raw : ALL;
}
const writeRef = (v: string) => (v === NONE ? NONE_URL : v);

export function customerListCodec({ showSales, picIds, sourceIds, statusIds = EMPTY_IDS, industryIds = EMPTY_IDS }: CustomerListCodecOptions): UrlCodec<CustomerListQuery> {
  return {
    keys: CUSTOMER_LIST_KEYS,
    parse(params) {
      const { deal, touch } = parseListFlags(params.get("f"));
      const pic = firstParam(params, "pic");
      return {
        preset: parseCustomerPreset(firstParam(params, "preset")),
        deal: showSales ? deal : "",
        touch,
        sort: parseCustomerSort(params.get("sort")),
        pic: isCodeLike(pic) && picIds.has(pic) ? pic : ALL,
        source: parseRef(firstParam(params, "src"), sourceIds),
        status: parseRef(firstParam(params, "st"), statusIds),
        industry: parseRef(firstParam(params, "ind"), industryIds),
        view: parseCustomerPageView(firstParam(params, "view")),
      };
    },
    write(q) {
      const params = new URLSearchParams();
      if (q.preset !== "all") params.set("preset", q.preset);
      const f = listFlagsParam(q.deal, q.touch);
      if (f) params.set("f", f);
      if (q.sort !== "new") params.set("sort", q.sort);
      if (q.pic) params.set("pic", q.pic);
      if (q.source) params.set("src", writeRef(q.source));
      if (q.status) params.set("st", writeRef(q.status));
      if (q.industry) params.set("ind", writeRef(q.industry));
      if (q.view === "sheet") params.set("view", "sheet");
      return params;
    },
  };
}

/** Có ô lọc nào đang bật (không tính view sẵn — view là tab, nút "Xoá lọc" không đổi view). */
export const hasCustomerFilter = (q: Pick<CustomerListQuery, "deal" | "touch" | "pic" | "source" | "status" | "industry">): boolean =>
  !!(q.deal || q.touch || q.pic || q.source || q.status || q.industry);

/** Số ô lọc đang bật — nút "Bộ lọc (n)" trên điện thoại (OGS-113). Không tính view sẵn, sắp xếp, kiểu xem. */
export const customerFilterCount = (q: Pick<CustomerListQuery, "deal" | "touch" | "pic" | "source" | "status" | "industry">): number =>
  [q.pic, q.status, q.industry, q.source, q.deal, q.touch].filter(Boolean).length;

/** Bỏ mọi ô lọc, giữ view sẵn / sắp xếp / kiểu xem. */
export const clearCustomerFilters = (q: CustomerListQuery): CustomerListQuery => ({ ...q, deal: "", touch: "", pic: ALL, source: ALL, status: ALL, industry: ALL });

/**
 * Nhãn ngắn của danh sách đã lọc cho breadcrumb (chỉ đọc URL, không cần dữ liệu): "Active", "Có deal mở", "Đã lọc"… null = không lọc.
 */
export function customerListFilterLabel(params: URLSearchParams): string | null {
  const preset = parseCustomerPreset(firstParam(params, "preset"));
  const { deal, touch } = parseListFlags(params.get("f"));
  const labels: string[] = [];
  if (preset !== "all") labels.push(CUSTOMER_PRESETS.find((p) => p.value === preset)?.label ?? "");
  if (deal) labels.push(deal === "open" ? "Có deal mở" : "Không có deal mở");
  if (touch) labels.push(`Tương tác ${TOUCH_FILTER_OPTIONS.find((o) => o.value === touch)?.label ?? ""}`);
  const others = ["pic", "src", "st", "ind"].some((key) => isCodeLike(firstParam(params, key)));
  if (labels.length === 0) return others ? "Đã lọc" : null;
  return others ? `${labels.join(", ")} +` : labels.join(", ");
}
