// Vị trí khách trên Sheet / panel Kanban + kiểu xem Bản đồ của trang Khách hàng (EXC-2219). THUẦN (dùng cả server,
// client, test): chữ của ô "Vị trí", lọc khách cho bản đồ theo đúng luật lọc của Kanban, màu ghim, dòng "x / y khách".
// Test: customer-map-model.test.ts.
import { formatLatLng, type LatLng } from "@/lib/crm/customer-profile";
import { matchesFilter, type KanbanCustomerInput, type KanbanFilter } from "@/lib/crm/customer-stage-model";

/** Ô Vị trí khi khách chưa có toạ độ (spec mục 7). */
export const LOCATION_EMPTY = "Chưa có";
/** Bản đồ không có ghim nào (spec mục 7, AC5). */
export const MAP_EMPTY = "Chưa có khách nào được đặt vị trí — đặt ở Sheet hoặc Kanban";
/** Ô địa chỉ trên Sheet / panel chỉ hiện ngần này ký tự (ô hẹp, rê chuột xem đủ). */
export const LOCATION_TEXT_MAX = 60;

/** Màu ghim khách trên bản đồ (arena tô theo "sản phẩm đã bán" — trường đó đã bỏ, nay 1 màu). */
export const PIN_COLOR = "#2563eb";

export interface CustomerLocationFields {
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

/** Toạ độ đang lưu của khách; thiếu 1 trong 2 số → coi như chưa có vị trí. */
export function customerPoint(c: CustomerLocationFields): LatLng | null {
  return c.latitude != null && c.longitude != null && Number.isFinite(c.latitude) && Number.isFinite(c.longitude)
    ? { lat: c.latitude, lng: c.longitude }
    : null;
}

/** Địa chỉ gọn 1 dòng: gộp khoảng trắng / xuống dòng, dài quá thì cắt và thêm "…". */
export function shortAddress(address: string | null | undefined, max = LOCATION_TEXT_MAX): string {
  const t = (address ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/**
 * Chữ của ô "Vị trí" (spec mục 7): có toạ độ → địa chỉ rút gọn, không có địa chỉ thì toạ độ; chưa có toạ độ → "" (ô hiện
 * LOCATION_EMPTY). Có địa chỉ mà chưa đặt ghim vẫn là "chưa có vị trí" — ô Vị trí nói về ghim trên bản đồ (spec G1).
 */
export function locationCellText(c: CustomerLocationFields): string {
  const p = customerPoint(c);
  if (!p) return "";
  return shortAddress(c.address) || formatLatLng(p);
}

/** Dòng đầu bản đồ: "12 / 30 khách có vị trí" (số chấm nghìn kiểu Việt). */
export function mapCountLabel(located: number, total: number): string {
  return `${located.toLocaleString("vi-VN")} / ${total.toLocaleString("vi-VN")} khách có vị trí`;
}

export type CustomerMapInput = Pick<KanbanCustomerInput, "name" | "code" | "ownerId" | "leadSourceId" | "province" | "customerGroupId"> & {
  latitude: number | null;
  longitude: number | null;
};

/**
 * Khách cho bản đồ: lọc bằng đúng luật của Kanban (sale / nguồn / tỉnh / nhóm / ô tìm — spec G3). `total` = mọi khách khớp
 * lọc (cả khách chưa có toạ độ — spec mục 9, là y), `located` = khách khớp lọc và có toạ độ (có ghim, là x).
 */
export function buildCustomerMap<T extends CustomerMapInput>(customers: readonly T[], filter: KanbanFilter): { total: number; located: T[] } {
  let total = 0;
  const located: T[] = [];
  for (const c of customers) {
    if (!matchesFilter(c, filter)) continue;
    total += 1;
    if (customerPoint(c)) located.push(c);
  }
  return { total, located };
}
