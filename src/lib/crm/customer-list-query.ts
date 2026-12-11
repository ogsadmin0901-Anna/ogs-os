// Bộ lọc danh sách Khách hàng trên URL (OGS-63 phần B + OGS-57) — THUẦN, có test (customer-list-query.test.ts). Giao diện:
// src/components/sales/customer/customer-list-table.tsx (useUrlState).
// URL: ?preset=active|followup|nopic (view sẵn — OGS-57) &f=open|no_open,touch_7|touch_30|stale_touch (Deal mở + Tương tác gần nhất)
// &sort=touch &pic=<userId,…> &src=<nguồn lead id | none,…> &st=<trạng thái hồ sơ id | none,…> &ind=<ngành id | none,…> &view=sheet.
// OGS-63 đưa PIC + Nguồn lead lên URL (trước chỉ giữ trong trang — EXC-1987 G3) để Back / copy link giữ đúng danh sách. Ô tìm kiếm
// KHÔNG lên URL (có thể chứa tên, SĐT, email — spec OGS-63 mục 6). Giá trị lạ → mặc định, không báo lỗi.
// OGS-133: PIC / Nguồn lead / Trạng thái / Ngành chọn NHIỀU giá trị (?st=id1,id2 — link cũ 1 giá trị ?st=<id> vẫn đọc được); trong 1 ô
// khách khớp bất kỳ giá trị (OR), giữa các ô khớp tất cả (AND). Tab "Cần liên hệ lại" = ô Trạng thái tick sẵn Pitching + Dealing
// contract (?preset=followup&st=…): tab chỉ sáng khi Trạng thái đúng 2 giá trị đó — xem syncFollowUpPreset.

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
  /** PIC đang chọn ([] = tất cả). */
  pic: string[];
  /** Nguồn lead (id | NONE) — [] = tất cả. */
  source: string[];
  /** Trạng thái hồ sơ (id | NONE) — [] = tất cả. */
  status: string[];
  /** Ngành (id | NONE) — [] = tất cả. */
  industry: string[];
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
  /** Id trạng thái của tab "Cần liên hệ lại" (followUpStatusIds) — link cũ ?preset=followup tự tick các trạng thái này. */
  followUpStatusIds?: readonly string[];
}

const EMPTY_IDS: ReadonlySet<string> = new Set();

const NO_IDS: readonly string[] = [];

/**
 * ?pic / ?src / ?st / ?ind "a,b,none" → các id hợp lệ (+ NONE khi `allowNone`), bỏ trùng, giữ thứ tự; giá trị lạ bị bỏ. Link cũ chỉ có 1
 * giá trị đọc như danh sách 1 phần tử.
 */
function parseRefs(raw: string, ids: ReadonlySet<string>, allowNone = true): string[] {
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const v = part.trim();
    const value = v === NONE_URL ? (allowNone ? NONE : "") : isCodeLike(v) && ids.has(v) ? v : "";
    if (value && !out.includes(value)) out.push(value);
  }
  return out;
}
const writeRefs = (values: readonly string[]) => values.map((v) => (v === NONE ? NONE_URL : v)).join(",");

/** 2 danh sách cùng tập giá trị (không kể thứ tự). */
export function sameValues(a: readonly string[], b: readonly string[]): boolean {
  const sa = new Set(a);
  const sb = new Set(b);
  return sa.size === sb.size && [...sa].every((v) => sb.has(v));
}

/**
 * Giữ tab "Cần liên hệ lại" khớp ô Trạng thái (OGS-133): tab sáng ⇔ Trạng thái đúng các trạng thái follow up. Đang ở tab mà bỏ / thêm
 * trạng thái → về "Tất cả"; ở "Tất cả" mà tự tick đúng các trạng thái đó → sáng tab (cùng danh sách, xếp tương tác cũ nhất).
 * Space không có trạng thái follow up → giữ nguyên.
 */
export function syncFollowUpPreset<Q extends Pick<CustomerListQuery, "preset" | "status">>(q: Q, followUpIds: readonly string[]): Q {
  if (followUpIds.length === 0) return q;
  const isFollowUp = sameValues(q.status, followUpIds);
  if (q.preset === "followup" && !isFollowUp) return { ...q, preset: "all" };
  if (q.preset === "all" && isFollowUp) return { ...q, preset: "followup" };
  return q;
}

/**
 * Bấm 1 tab view sẵn: "Cần liên hệ lại" → tick sẵn các trạng thái follow up ở ô Trạng thái; rời tab này → bỏ các trạng thái đó (để
 * tab mới không bị lọc chồng). Tab khác giữ nguyên ô lọc.
 */
export function selectCustomerPreset(q: CustomerListQuery, next: CustomerPreset, followUpIds: readonly string[]): CustomerListQuery {
  if (next === "followup") return { ...q, preset: next, status: followUpIds.length ? [...followUpIds] : q.status };
  if (q.preset === "followup") return { ...q, preset: next, status: [] };
  return { ...q, preset: next };
}

export function customerListCodec({
  showSales,
  picIds,
  sourceIds,
  statusIds = EMPTY_IDS,
  industryIds = EMPTY_IDS,
  followUpStatusIds = NO_IDS,
}: CustomerListCodecOptions): UrlCodec<CustomerListQuery> {
  return {
    keys: CUSTOMER_LIST_KEYS,
    parse(params) {
      const { deal, touch } = parseListFlags(params.get("f"));
      const preset = parseCustomerPreset(firstParam(params, "preset"));
      let status = parseRefs(firstParam(params, "st"), statusIds);
      // Link cũ ?preset=followup (chưa có ?st) → tick sẵn các trạng thái follow up như khi bấm tab.
      if (preset === "followup" && status.length === 0) status = [...followUpStatusIds];
      return syncFollowUpPreset(
        {
          preset,
          deal: showSales ? deal : "",
          touch,
          sort: parseCustomerSort(params.get("sort")),
          pic: parseRefs(firstParam(params, "pic"), picIds, false),
          source: parseRefs(firstParam(params, "src"), sourceIds),
          status,
          industry: parseRefs(firstParam(params, "ind"), industryIds),
          view: parseCustomerPageView(firstParam(params, "view")),
        },
        followUpStatusIds,
      );
    },
    write(q) {
      const params = new URLSearchParams();
      if (q.preset !== "all") params.set("preset", q.preset);
      const f = listFlagsParam(q.deal, q.touch);
      if (f) params.set("f", f);
      if (q.sort !== "new") params.set("sort", q.sort);
      if (q.pic.length) params.set("pic", writeRefs(q.pic));
      if (q.source.length) params.set("src", writeRefs(q.source));
      if (q.status.length) params.set("st", writeRefs(q.status));
      if (q.industry.length) params.set("ind", writeRefs(q.industry));
      if (q.view === "sheet") params.set("view", "sheet");
      return params;
    },
  };
}

type FilterFields = Pick<CustomerListQuery, "deal" | "touch" | "pic" | "source" | "status" | "industry">;

/**
 * Số ô lọc đang bật — nút "Bộ lọc (n)" trên điện thoại (OGS-113). Mỗi ô tính 1 dù chọn bao nhiêu giá trị (OGS-133). Không tính view
 * sẵn, sắp xếp, kiểu xem.
 */
export const customerFilterCount = (q: FilterFields): number =>
  [q.pic.length, q.status.length, q.industry.length, q.source.length, q.deal, q.touch].filter(Boolean).length;

/** Có ô lọc nào đang bật (không tính view sẵn — view là tab). Ô chọn nhiều bật khi có ít nhất 1 giá trị (OGS-133). */
export const hasCustomerFilter = (q: FilterFields): boolean => customerFilterCount(q) > 0;

/**
 * Bỏ mọi ô lọc, giữ sắp xếp / kiểu xem và view sẵn — trừ tab "Cần liên hệ lại": tab này chính là ô Trạng thái (OGS-133) nên về "Tất cả".
 */
export const clearCustomerFilters = (q: CustomerListQuery): CustomerListQuery => ({
  ...q,
  preset: q.preset === "followup" ? "all" : q.preset,
  deal: "",
  touch: "",
  pic: [],
  source: [],
  status: [],
  industry: [],
});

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
  // ?st của tab "Cần liên hệ lại" là chính tab (OGS-133) — không tính là lọc thêm.
  const otherKeys = preset === "followup" ? ["pic", "src", "ind"] : ["pic", "src", "st", "ind"];
  const others = otherKeys.some((key) => firstParam(params, key).split(",").some((v) => isCodeLike(v.trim())));
  if (labels.length === 0) return others ? "Đã lọc" : null;
  return others ? `${labels.join(", ")} +` : labels.join(", ");
}
