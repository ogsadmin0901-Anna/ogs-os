// Bộ lọc danh sách Khách hàng trên URL (OGS-63 phần B) — THUẦN, có test (customer-list-query.test.ts). Giao diện:
// src/components/sales/customer/customer-list-table.tsx (useUrlState).
// URL: ?f=open,stale_touch (lọc nhanh) &sort=touch &pic=<userId> &src=<nguồn lead id | none> &view=sheet. OGS-63 đưa thêm PIC + Nguồn lead
// lên URL (trước chỉ giữ trong trang — EXC-1987 G3) để Back / copy link giữ đúng danh sách. Ô tìm kiếm KHÔNG lên URL (có thể chứa tên,
// SĐT, email — spec OGS-63 mục 6). Giá trị lạ → mặc định, không báo lỗi.

import { parseCustomerPageView, type CustomerPageView } from "@/lib/crm/customer-profile";
import { firstParam, isCodeLike, type UrlCodec } from "@/lib/url-state-model";

export const CUSTOMER_FLAGS = [
  { key: "open", label: "Có deal mở" },
  { key: "stale_touch", label: "Chưa tương tác > 30 ngày" },
] as const;
export type CustomerFlag = (typeof CUSTOMER_FLAGS)[number]["key"];

export const CUSTOMER_SORTS = [
  { value: "new", label: "Mới tạo" },
  { value: "touch", label: "Tương tác gần nhất" },
] as const;
export type CustomerSort = (typeof CUSTOMER_SORTS)[number]["value"];

/** Lọc theo deal mở — chỉ khi người xem thấy cột Deal mở (khớp cột requiresSales). */
export const SALES_FLAGS: readonly string[] = ["open"];
export const SALES_SORTS: readonly string[] = [];

/** Không lọc (PIC / Nguồn lead). */
export const ALL = "";
/** Nguồn lead "Chưa gán" trong trang; trên URL ghi "none". */
export const NONE = "__none";
const NONE_URL = "none";

export interface CustomerListQuery {
  flags: CustomerFlag[];
  sort: CustomerSort;
  pic: string;
  source: string;
  view: CustomerPageView;
}

export const CUSTOMER_LIST_KEYS = ["f", "sort", "pic", "src", "view"] as const;

/** ?f=open,stale_touch&sort=touch → lọc nhanh + sắp xếp hợp lệ. */
export function parseCustomerListQuery(f: string | null | undefined, sortRaw: string | null | undefined): { flags: CustomerFlag[]; sort: CustomerSort } {
  const flags: CustomerFlag[] = [];
  for (const part of (f ?? "").split(",")) {
    const flag = CUSTOMER_FLAGS.find((x) => x.key === part.trim())?.key;
    if (flag && !flags.includes(flag)) flags.push(flag);
  }
  return { flags, sort: CUSTOMER_SORTS.find((s) => s.value === sortRaw)?.value ?? "new" };
}

export interface CustomerListCodecOptions {
  /** Người xem thấy chỉ số deal — false: bỏ lọc / sắp xếp theo deal. */
  showSales: boolean;
  /** Người chọn được ở ô PIC. */
  picIds: ReadonlySet<string>;
  /** Nguồn lead chọn được. */
  sourceIds: ReadonlySet<string>;
}

export function customerListCodec({ showSales, picIds, sourceIds }: CustomerListCodecOptions): UrlCodec<CustomerListQuery> {
  return {
    keys: CUSTOMER_LIST_KEYS,
    parse(params) {
      const parsed = parseCustomerListQuery(params.get("f"), params.get("sort"));
      const pic = firstParam(params, "pic");
      const src = firstParam(params, "src");
      return {
        flags: parsed.flags.filter((f) => showSales || !SALES_FLAGS.includes(f)),
        sort: showSales || !SALES_SORTS.includes(parsed.sort) ? parsed.sort : "new",
        pic: isCodeLike(pic) && picIds.has(pic) ? pic : ALL,
        source: src === NONE_URL ? NONE : isCodeLike(src) && sourceIds.has(src) ? src : ALL,
        view: parseCustomerPageView(firstParam(params, "view")),
      };
    },
    write(q) {
      const params = new URLSearchParams();
      if (q.flags.length) params.set("f", q.flags.join(","));
      if (q.sort !== "new") params.set("sort", q.sort);
      if (q.pic) params.set("pic", q.pic);
      if (q.source) params.set("src", q.source === NONE ? NONE_URL : q.source);
      if (q.view === "sheet") params.set("view", "sheet");
      return params;
    },
  };
}

export const hasCustomerFilter = (q: Pick<CustomerListQuery, "flags" | "pic" | "source">): boolean =>
  q.flags.length > 0 || !!q.pic || !!q.source;

/** Nhãn ngắn của danh sách đã lọc cho breadcrumb (chỉ đọc URL, không cần dữ liệu): "Có deal mở", "Đã lọc"… null = không lọc. */
export function customerListFilterLabel(params: URLSearchParams): string | null {
  const { flags } = parseCustomerListQuery(params.get("f"), params.get("sort"));
  const labels: string[] = flags.map((f) => CUSTOMER_FLAGS.find((x) => x.key === f)?.label ?? "");
  const others = ["pic", "src"].some((key) => isCodeLike(firstParam(params, key)));
  if (labels.length === 0) return others ? "Đã lọc" : null;
  return others ? `${labels.join(", ")} +` : labels.join(", ");
}
