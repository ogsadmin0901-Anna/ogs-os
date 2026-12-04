// Hồ sơ khách hàng (port từ arena-qms src/lib/crm/club.ts — CHỈ phần chung, đã bỏ club / bàn / bảng điểm / sản phẩm đã bán):
// loại liên hệ (nhãn cho lịch sử thay đổi / chiến dịch), kiểu xem trang Khách hàng, tỉnh thành. OGS-16: đã bỏ tab B2B, Kanban,
// Bản đồ / vị trí (toạ độ cũ vẫn giữ trong DB). Không import server — dùng chung client / server / node:test.

export const CONTACT_TYPES = [
  { value: "CUSTOMER", label: "Khách hàng" },
  // EXC-2178: người giới thiệu khách (contact B2B, CTV). OGS-16: bỏ tab / ô sửa B2B, khách B2B cũ hiện chung danh sách.
  { value: "B2B", label: "B2B" },
] as const;
export type ContactType = (typeof CONTACT_TYPES)[number]["value"];

/**
 * Kiểu xem của trang Khách hàng: "Danh sách | Sheet" (EXC-2027). OGS-16: bỏ Kanban, Bản đồ, tab B2B; không nhớ lựa chọn cũ
 * trên trình duyệt — vào trang không có `?view=sheet` luôn mở Danh sách.
 */
export type CustomerPageView = "list" | "sheet";

export const CUSTOMER_PAGE_VIEWS: readonly { value: CustomerPageView; label: string }[] = [
  { value: "list", label: "Danh sách" },
  { value: "sheet", label: "Sheet" },
];

/** Nút kiểu xem hiện được: bỏ Sheet khi trang không có Sheet. */
export function customerPageViews(opts: { hasSheet: boolean }): { value: CustomerPageView; label: string }[] {
  return CUSTOMER_PAGE_VIEWS.filter((v) => v.value !== "sheet" || opts.hasSheet);
}

/** `?view=` → kiểu xem mở: "sheet" → Sheet; còn lại (thiếu, lạ, kanban / map của link cũ) → Danh sách. */
export function parseCustomerPageView(raw: string | null | undefined): CustomerPageView {
  return raw === "sheet" ? "sheet" : "list";
}

/** 34 tỉnh / thành Việt Nam (sau sáp nhập 07/2025) — gợi ý cho ô Tỉnh thành (vẫn gõ tự do được). */
export const VN_PROVINCES = [
  "Hà Nội", "TP. Hồ Chí Minh", "Hải Phòng", "Đà Nẵng", "Huế", "Cần Thơ",
  "An Giang", "Bắc Ninh", "Cà Mau", "Cao Bằng", "Đắk Lắk", "Điện Biên", "Đồng Nai", "Đồng Tháp", "Gia Lai", "Hà Tĩnh",
  "Hưng Yên", "Khánh Hòa", "Lai Châu", "Lâm Đồng", "Lạng Sơn", "Lào Cai", "Nghệ An", "Ninh Bình", "Phú Thọ", "Quảng Ngãi",
  "Quảng Ninh", "Quảng Trị", "Sơn La", "Tây Ninh", "Thái Nguyên", "Thanh Hóa", "Tuyên Quang", "Vĩnh Long",
] as const;

export const DEFAULT_COUNTRY = "Việt Nam";

/** "khanh hoa" / "Khánh Hoà" → "Khánh Hòa" (tên chuẩn trong VN_PROVINCES); không khớp → giữ nguyên chuỗi nhập. */
export function canonicalProvince(raw: string): string {
  const t = fold(raw.replace(/^(tỉnh|thành phố|tp\.?)\s+/i, ""));
  return VN_PROVINCES.find((p) => fold(p.replace(/^TP\.\s*/, "")) === t) ?? raw.trim();
}

const labelOf = <T extends readonly { value: string; label: string }[]>(list: T, value: string | null | undefined): string =>
  (value && list.find((x) => x.value === value)?.label) || "";

export const contactTypeLabel = (v: string | null | undefined) => labelOf(CONTACT_TYPES, v);

/** Bỏ dấu + chữ thường để tìm "ha noi" ra "Hà Nội". */
export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
}
