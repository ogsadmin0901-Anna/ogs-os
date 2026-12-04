import {
  ALL_SALES_PERMISSIONS as SALES_KEYS,
  SPACE_PERMISSION_DEFS,
  type SalesPermission,
} from "@/lib/space-permissions";

// Quyền phần Bán hàng (CRM) — dùng được cả server lẫn client (không đụng DB). Bảng quyền: docs/crm-sales/DESIGN.md.
// Từ 2026-10-22 là quyền TRONG SPACE: cấp theo vai trò của space CRM (Cài đặt space → Vai trò & phân quyền,
// src/lib/space-permissions.ts), không còn ở trang Roles toàn app. Server kiểm bằng requireSales(spaceId, quyền)
// (src/lib/sales/access.ts); client nhận `permissions` từ server (SalesContext / DTO) để ẩn hoặc khoá nút.

export type { SalesPermission } from "@/lib/space-permissions";

export const SALES_PERMISSIONS: readonly { key: SalesPermission; label: string }[] = SPACE_PERMISSION_DEFS.filter((p) =>
  p.key.startsWith("sales."),
).map((p) => ({ key: p.key as SalesPermission, label: p.label }));

export const ALL_SALES_PERMISSIONS: readonly SalesPermission[] = SALES_KEYS;

/** Nơi cấp quyền (câu báo thiếu quyền). */
export const SALES_GRANT_HINT = "nhờ Owner space cấp ở Cài đặt → Vai trò & phân quyền";

export function salesPermissionLabel(permission: SalesPermission): string {
  return SALES_PERMISSIONS.find((p) => p.key === permission)?.label ?? permission;
}

/** Câu báo thiếu quyền (server ném ActionError với câu này; trang hiện thông báo thân thiện). */
export function noSalesPermissionMessage(permission: SalesPermission): string {
  return `Bạn chưa được cấp quyền "${salesPermissionLabel(permission)}" — ${SALES_GRANT_HINT}`;
}

/** Gợi ý (tooltip) cho nút bị khoá vì thiếu quyền. */
export function needPermissionHint(permission: SalesPermission): string {
  return `Cần quyền: ${salesPermissionLabel(permission)}`;
}

export function hasSalesPermission(permissions: readonly SalesPermission[] | null | undefined, permission: SalesPermission): boolean {
  return !!permissions && permissions.includes(permission);
}
