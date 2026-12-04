import type { SpacePermission } from "@/lib/space-permissions";
import { isOwnedBy, spaceDeniedMessage } from "@/lib/space-decision";

// Quyền trên TỪNG khách hàng (2026-10-23, owner chốt "của mình" / "của người khác") — module thuần, dùng được cả server
// (crm.ts, custom-fields.ts, import Excel, hoạt động khách) lẫn client (cờ UI của danh sách / thẻ khách). Bảng quyền:
// docs/crm-sales/DESIGN.md — Quyền.
//  - "Của mình" = khách mình PHỤ TRÁCH (CrmCustomer.ownerId). Khách chưa có người phụ trách là "của người khác".
//  - Sửa (thông tin, trường tuỳ chỉnh, ghi hoạt động / việc cần làm lên khách): "customer.edit" (của người khác), hoặc
//    "customer.edit_own" khi mình phụ trách.
//  - Xoá: "customer.delete", hoặc "customer.delete_own" khi mình phụ trách.
//  - ĐỔI NGƯỜI PHỤ TRÁCH (giao cho người khác, bỏ trống, nhận khách chưa có người phụ trách về mình): luôn cần
//    "customer.edit" — người chỉ có quyền "của mình" không tự chuyển / nhận khách (tránh "nhận" khách của người khác qua
//    import / sửa). Giữ nguyên người phụ trách hiện tại thì không tính là đổi.
//  - Tạo: "customer.create" (không đổi). Người KHÔNG có "customer.edit" tạo khách mà không chọn người phụ trách → mặc định
//    chính mình phụ trách (không thì vừa tạo xong đã không sửa được khách của mình).

/** Hỏi 1 quyền trong space của người xem (đã gồm quyền ngầm; ADMIN / Owner = mọi quyền). */
export type HasSpacePermission = (key: SpacePermission) => boolean;

/** Cờ quyền của người xem trên 1 khách — server kiểm lại, UI dùng để ẩn / khoá nút. */
export interface CustomerCan {
  /** Sửa thông tin, trường tuỳ chỉnh, ghi hoạt động / việc cần làm lên khách. */
  edit: boolean;
  delete: boolean;
  /** Đổi người phụ trách ("customer.edit"). */
  reassign: boolean;
}

export const CUSTOMER_EDIT_OTHERS_DENIED =
  "Bạn chỉ sửa được khách hàng mình phụ trách — khách của người khác cần quyền “Sửa khách hàng của người khác”";
export const CUSTOMER_DELETE_OTHERS_DENIED =
  "Bạn chỉ xoá được khách hàng mình phụ trách — khách của người khác cần quyền “Xoá khách hàng của người khác”";
export const CUSTOMER_REASSIGN_DENIED = "Đổi người phụ trách khách hàng cần quyền “Sửa khách hàng của người khác”";

export function customerCan(has: HasSpacePermission, userId: string, ownerId: string | null | undefined): CustomerCan {
  const own = isOwnedBy(userId, ownerId);
  return {
    edit: has("customer.edit") || (own && has("customer.edit_own")),
    delete: has("customer.delete") || (own && has("customer.delete_own")),
    reassign: has("customer.edit"),
  };
}

/**
 * Câu báo khi bị chặn `action` trên 1 khách: có quyền "của mình" (nên bị chặn vì khách của người khác) → câu "chỉ khách
 * mình phụ trách"; không có quyền nào → câu thiếu quyền của space (như trước 2026-10-23).
 */
export function customerDeniedMessage(has: HasSpacePermission, action: "edit" | "delete"): string {
  if (action === "edit") return has("customer.edit_own") ? CUSTOMER_EDIT_OTHERS_DENIED : spaceDeniedMessage("customer.edit");
  return has("customer.delete_own") ? CUSTOMER_DELETE_OTHERS_DENIED : spaceDeniedMessage("customer.delete");
}

/** `next` (undefined = không gửi) khác người phụ trách hiện tại → là đổi người phụ trách. "" / null = bỏ trống. */
export function isOwnerChange(current: string | null | undefined, next: string | null | undefined): boolean {
  if (next === undefined) return false;
  return (next || null) !== (current || null);
}

/**
 * Người phụ trách khi TẠO khách: chọn rồi thì giữ; không chọn mà người tạo không có "customer.edit" → chính người tạo
 * (để sửa được khách mình vừa tạo); có "customer.edit" → để trống như trước.
 */
export function defaultCustomerOwner(has: HasSpacePermission, userId: string, chosen: string | null | undefined): string | null {
  if (chosen) return chosen;
  return has("customer.edit") ? null : userId;
}
