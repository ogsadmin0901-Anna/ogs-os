import { isGoalsCeo, type GoalsViewerCandidate } from "@/lib/goal-ceo-model";

// OGS-267 bổ sung (Anna 25/12 15:39 "Ẩn luôn Products") — luật THUẦN "được dùng Products" (trang /products — Danh sách Product line,
// quyền products.view / create / edit / delete): CHỈ CEO, cách làm như Goals (goal-ceo-model.ts). Test: products-ceo-model.test.ts.
// Phần đọc DB ở products-access.ts (canUseProductsUser / requireProductsPermission) — MỌI chỗ kiểm products.* đi qua đó.
//  - Được dùng = có đúng quyền products.* cần (Admin có qua bypass) VÀ là CEO (cùng luật CEO của Goals: vai V6.3 "ceo" hoặc vai cũ "CEO";
//    bot / tài khoản hệ thống / có token agent luôn chặn).
//  - Tên Product line vẫn hiện ở chỗ khác (bug, dự án, góp ý, ô chọn sản phẩm…) — đó là dữ liệu tham chiếu, không thuộc trang Products.

export const PRODUCT_PERMISSION_KEYS = ["products.view", "products.create", "products.edit", "products.delete"] as const;
export type ProductPermissionKey = (typeof PRODUCT_PERMISSION_KEYS)[number];

export interface ProductsUserCandidate extends Omit<GoalsViewerCandidate, "hasGoalsView"> {
  /** Có quyền products.* đang cần (đã gộp role cũ + role V6.3 + quyền riêng; Admin qua bypass). */
  hasPermission: boolean;
}

/** CHỖ KIỂM CHUNG "được dùng Products": quyền products.* cần + là CEO. */
export function canUseProducts(who: ProductsUserCandidate): boolean {
  return who.hasPermission && isGoalsCeo(who);
}

/** Câu báo khi không được xem / dùng Products (action, agent). */
export const PRODUCTS_DENIED = "Chỉ CEO được xem và dùng Product line";

/** Đường dẫn chỉ người được xem Products mở được (luật chặn theo đường dẫn ở v63-nav-model.ts áp cho MỌI người). */
export const PRODUCTS_CEO_ONLY_PREFIXES = ["/products"] as const;

/** Khoá quyền của module Products (bỏ khỏi danh sách quyền gửi xuống giao diện / GET /me khi không được xem Products). */
export function isProductPermissionKey(key: string): boolean {
  return key.startsWith("products.");
}
