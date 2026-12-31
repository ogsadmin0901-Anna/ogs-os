// Danh mục Ngành + Trạng thái hồ sơ khách (OGS-57, spec CRM 10.3) — THUẦN (server, client, test).
// Giá trị nạp sẵn (cùng danh sách với file SQL prisma/sql/2026-12-08-ogs57-crm-customer-cus.sql), ô chọn, tên view.

import { STANDARD_STATUS_COLORS } from "./status-color-model";

/** Trạng thái hồ sơ (Pipeline Stage) — thứ tự như spec mục 5. Chọn tự do, không có luật chuyển. */
export const DEFAULT_PROFILE_STATUSES = [
  "Pitching",
  "Dealing contract",
  "Sign off",
  "Active",
  "Inactive/ Closed",
  "Pending",
  "Cancel",
] as const;

/** Trạng thái mặc định khi tạo khách mới. */
export const DEFAULT_PROFILE_STATUS = "Pitching";

/** 16 ngành nạp sẵn (spec mục 6). */
export const DEFAULT_INDUSTRIES = [
  "Beauty & Personal Care",
  "Fashion",
  "Food & Beverages",
  "Home & Living",
  "Mom & Baby",
  "Health & Wellness",
  "Electronics",
  "Home Appliances",
  "Sports & Outdoor",
  "Pet Care",
  "Automotive",
  "Toys & Hobbies",
  "Books & Stationery",
  "Jewelry & Accessories",
  "Shoes & Bags",
  "Home Improvement",
] as const;

/** Nguồn lead thêm vào danh mục Nguồn lead nếu chưa có (spec 10.3). OGS-90: "Đối tác PMAX" đổi tên thành "PMAX". */
export const CRM_LEAD_SOURCES_10_3 = ["Giới thiệu", "PMAX", "Chủ động tiếp cận", "Inbound", "Khách cũ tái ký", "Khác"] as const;

/** So tên danh mục: không phân biệt hoa thường / khoảng trắng thừa. */
export const catalogKey = (name: string) => name.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Khoá dịch của 7 trạng thái hồ sơ chuẩn (OGS-113): chip trên thẻ khách, ô lọc / cột Trạng thái của trang Khách hàng hiện chữ theo
 * ngôn ngữ (messages common.profileStatusName.<khoá>). Tên space tự thêm / đã đổi → null: hiện đúng tên trong danh mục.
 */
const PROFILE_STATUS_LABEL_KEYS: ReadonlyMap<string, string> = new Map(
  (
    [
      ["Pitching", "pitching"],
      ["Dealing contract", "dealingContract"],
      ["Sign off", "signOff"],
      ["Active", "active"],
      ["Inactive/ Closed", "inactiveClosed"],
      ["Pending", "pending"],
      ["Cancel", "cancel"],
    ] as const
  ).map(([name, key]) => [catalogKey(name), key]),
);

/**
 * Màu nạp sẵn của 1 trạng thái hồ sơ chuẩn theo tên (OGS-124) — CHỈ dùng lúc tạo danh mục cho space (customer-catalogs-db.ts);
 * sau đó màu đọc từ cột color của từng dòng (đổi tên vẫn giữ màu). Tên tự thêm → null (chip hiện slate).
 */
export function defaultProfileStatusColor(name: string): string | null {
  const key = profileStatusLabelKey(name);
  return key ? STANDARD_STATUS_COLORS[key as keyof typeof STANDARD_STATUS_COLORS] ?? null : null;
}

/** Khoá dịch của 1 trạng thái hồ sơ theo tên trong danh mục ("Inactive / Closed", "inactive/closed" vẫn khớp); không phải trạng thái chuẩn → null. */
export function profileStatusLabelKey(name: string): string | null {
  return PROFILE_STATUS_LABEL_KEYS.get(catalogKey(name).replace(/\s*\/\s*/g, "/ ")) ?? null;
}

export interface CatalogRef {
  id: string;
  name: string;
  active: boolean;
}

/** Trạng thái hồ sơ kèm màu (OGS-124): null = chưa chọn màu → chip slate. */
export interface ProfileStatusRef extends CatalogRef {
  color: string | null;
}

/** Trùng tên trong danh mục của space; `exceptId` = mục đang sửa. */
export function isDuplicateCatalogName(name: string, items: readonly { id: string; name: string }[], exceptId?: string): boolean {
  return items.some((x) => x.id !== exceptId && catalogKey(x.name) === catalogKey(name));
}

/** Mục của danh mục theo tên (không phân biệt hoa thường) — vd tìm "Pitching" để làm mặc định. */
export function findCatalogByName<T extends { name: string }>(items: readonly T[], name: string): T | undefined {
  return items.find((x) => catalogKey(x.name) === catalogKey(name));
}

/**
 * Trạng thái mặc định của form Thêm khách / nhập file: "Pitching" đang dùng, không có → mục đang dùng đầu tiên (bỏ qua
 * "Active" — OGS-59: vào Active phải đủ pháp nhân / PIC / đầu mối, không tự gán), danh mục trống → null.
 */
export function defaultProfileStatusId(statuses: readonly CatalogRef[]): string | null {
  const active = statuses.filter((s) => s.active);
  // OGS-169: khách mới luôn ở trạng thái Đang chào dịch vụ (PITCHING) → mục dự phòng chỉ lấy mục cũng ánh xạ về PITCHING
  // (Dealing contract hoặc tên tự thêm), không lấy Sign off / Active / Pending / Inactive / Cancel.
  const mapsToPitching = (s: CatalogRef) => {
    const key = profileStatusLabelKey(s.name);
    return key === null || key === "pitching" || key === "dealingContract";
  };
  return (findCatalogByName(active, DEFAULT_PROFILE_STATUS) ?? active.find(mapsToPitching))?.id ?? null;
}

/**
 * Lựa chọn ô chọn danh mục: chỉ mục đang dùng; mục đã ẩn chỉ hiện khi khách đang giữ mục đó (để không mất giá trị).
 * `emptyLabel` = có ô "bỏ chọn" (null = không cho bỏ trống, vd Trạng thái khi tạo mới).
 */
export function catalogSelectOptions(
  items: readonly CatalogRef[],
  currentId: string | null | undefined,
  emptyLabel: string | null,
): { value: string; label: string }[] {
  return [
    ...(emptyLabel !== null ? [{ value: "", label: emptyLabel }] : []),
    ...items
      .filter((x) => x.active || x.id === currentId)
      .map((x) => ({ value: x.id, label: x.active ? x.name : `${x.name} (đã ẩn)` })),
  ];
}

/** Lịch sử đổi thông tin khách: Ngành / Trạng thái hồ sơ lưu TÊN lúc đổi (danh mục có thể đổi tên / xoá sau đó). */
export const CUSTOMER_INDUSTRY_FIELD = "industry";
export const CUSTOMER_PROFILE_STATUS_FIELD = "profileStatus";

/** Hai danh mục mới quản lý ở Cài đặt CRM (giống Nguồn lead). */
export type CustomerCatalogKind = "industry" | "profileStatus";

export const CATALOG_LABELS: Record<CustomerCatalogKind, { title: string; item: string; plural: string; placeholder: string; empty: string; intro: string }> = {
  industry: {
    title: "Ngành",
    item: "ngành",
    plural: "ngành",
    placeholder: "vd Fashion, Pet Care",
    empty: "Chưa có ngành nào",
    intro: "Ngành hàng của khách. Chọn ở form Thêm / Sửa khách và lọc ở danh sách Khách hàng.",
  },
  profileStatus: {
    title: "Trạng thái hồ sơ",
    item: "trạng thái",
    plural: "trạng thái",
    placeholder: "vd Pitching, Active",
    empty: "Chưa có trạng thái nào",
    intro:
      "Trạng thái hồ sơ khách (Pipeline Stage) — chọn tự do, không có luật chuyển. Khác Stage khách hàng. View Active và Pitching/Dealing contract ở danh sách khách tìm theo đúng tên trạng thái.",
  },
};
