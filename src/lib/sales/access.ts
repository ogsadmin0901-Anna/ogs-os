import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { getEffectivePermissions } from "@/lib/rbac/can";
import { getSpaceMembership, securityLevelWhere, spaceDeniedMessage, type SpacePermission } from "@/lib/permissions";
import {
  customerViewWhere,
  isCustomerReadOnly,
  isCustomerWriteKey,
  workViewWhere,
  type WorkViewScope,
} from "@/lib/tasks/work-view-model";
import { isOwnedBy } from "@/lib/space-decision";
import { OWN_PERMISSION } from "@/lib/space-permissions";
import {
  ALL_SALES_PERMISSIONS,
  noSalesPermissionMessage,
  SALES_GRANT_HINT,
  salesPermissionLabel,
  type SalesPermission,
} from "@/lib/sales/permissions";

// Quyền space CRM (khách hàng, pipeline, chiến dịch…) = THÀNH VIÊN space CRM + quyền `sales.*` trong ma trận VAI TRÒ của người đó ở space này
// (docs/SPACE-ROLES.md; Owner có mọi quyền). Global ADMIN (enum ADMIN hoặc role RBAC isAdmin — ngoại lệ giữ từ trước)
// luôn được. Khách hàng / deal theo quyền space ("customer.*" / "issue.*").
// Server action là endpoint public → MỌI action gọi requireSales(spaceId, quyền) trước khi đụng dữ liệu;
// UI dùng `permissions` (SalesContext / DTO) để ẩn nút người dùng không được bấm. Bảng quyền: docs/crm-sales/DESIGN.md.
// Quyền space KHÁC `sales.*` (vd "customer.edit", "customer.activity.delete", "issue.create") kiểm bằng `hasSpace` /
// assertSpacePermission trên cùng kết quả requireSales (không nạp lại vai trò).
// Đối tượng CÓ CHỦ (2026-10-23 — đơn hàng: người tạo / phụ trách; khách: người phụ trách): `canOwn(key, ...chủ)` — có
// quyền "của người khác" (vd "sales.orders.manage") là được, không thì cần quyền "của mình" (OWN_PERMISSION, vd
// "sales.orders.manage_own") VÀ người gọi là 1 trong các chủ.
// Lưu ý: ở đây ADMIN gồm cả role RBAC isAdmin, còn assertSpaceAccess (@/lib/authz) chỉ nhận enum ADMIN — giữ nguyên.

export type { SalesPermission } from "@/lib/sales/permissions";
export { salesPermissionLabel };

export interface SalesAccess {
  spaceId: string;
  userId: string;
  userName: string;
  /** Global ADMIN (enum ADMIN hoặc role RBAC isAdmin) — có mọi quyền. */
  isAdmin: boolean;
  /** Admin hệ thống (chỉ enum User.role ADMIN — như isSystemAdmin) — OGS-93: đổi Mã KH. */
  isSystemAdmin: boolean;
  /** Quyền sales.* hiệu lực của người dùng (ADMIN = tất cả). Truyền xuống client để ẩn / hiện nút. */
  permissions: SalesPermission[];
  can: (permission: SalesPermission) => boolean;
  /**
   * Có quyền space bất kỳ (CRM, công việc…) theo vai trò trong space này — gồm quyền ngầm. ADMIN / Owner: mọi quyền;
   * "space.view": mọi thành viên.
   */
  hasSpace: (permission: SpacePermission) => boolean;
  /**
   * Quyền `permission` trên 1 đối tượng có chủ: có `permission` ("của người khác") là được; không thì cần quyền "của
   * mình" tương ứng (OWN_PERMISSION) VÀ người gọi nằm trong `ownerIds` (người tạo / được giao / phụ trách — null bỏ qua).
   * Key không có cặp "của mình" → như hasSpace.
   */
  canOwn: (permission: SpacePermission, ...ownerIds: (string | null | undefined)[]) => boolean;
  /** OGS-174: phạm vi xem việc theo vai trò × Không gian (bảng quyền V6.3). */
  workScope: WorkViewScope;
  /** Việc người gọi thấy: Mức bảo mật + bảng quyền V6.3 — AND vào mọi truy vấn work item (Deal, việc của khách, số đếm). */
  itemWhere: Prisma.WorkItemWhereInput;
  /** Khách người gọi mở được hồ sơ (OGS-174): Manager / Staff khách team mình hoặc mình phụ trách; Finance / CEO mọi khách; People không. */
  customerWhere: Prisma.CrmCustomerWhereInput;
  /** Finance: chỉ đọc hồ sơ khách (OGS-174) — quyền customer.* sửa / xoá / tạo bị tắt trong hasSpace / canOwn. */
  customerReadOnly: boolean;
}

/** Id nhận từ client: chuỗi 1–40 ký tự (chặn object filter Prisma lọt vào `where`). */
export function assertSalesId(id: unknown, label = "id"): string {
  if (typeof id !== "string" || id.length === 0 || id.length > 40) throw new ActionError(`${label} không hợp lệ`);
  return id;
}

/**
 * Thành viên space CRM (hoặc global ADMIN); space phải là loại CRM. Truyền `permission` để bắt buộc có quyền đó
 * (vd "sales.view" cho trang đọc, "sales.cash.cancel" cho huỷ phiếu). Không truyền = chỉ cần là thành viên.
 */
export async function requireSales(spaceId: unknown, permission?: SalesPermission): Promise<SalesAccess> {
  const id = assertSalesId(spaceId, "spaceId");
  const session = await requireAuth();
  const [space, membership, effective] = await Promise.all([
    db.space.findUnique({ where: { id }, select: { type: true } }),
    getSpaceMembership(id, session.user.id),
    getEffectivePermissions(session.user.id),
  ]);
  if (!space) throw new ActionError("Space không tồn tại");
  if (space.type !== "CRM") throw new ActionError("Tính năng CRM chỉ có ở space CRM");
  // Chỉ dùng RBAC để nhận ra admin (isAdmin) — quyền sales.* KHÔNG còn đọc từ role toàn app.
  const isAdmin = session.user.role === "ADMIN" || effective === "ALL";
  if (!membership && !isAdmin) throw new ActionError("Bạn không phải thành viên của space này");

  const permissions = isAdmin || membership?.isOwner
    ? [...ALL_SALES_PERMISSIONS]
    : ALL_SALES_PERMISSIONS.filter((k) => membership?.permissions.has(k) ?? false);
  const granted = new Set<string>(permissions);
  const allSpace = isAdmin || (membership?.isOwner ?? false);
  // OGS-174: Finance chỉ đọc hồ sơ khách — mọi quyền sửa customer.* tắt ở đây (cả khi là Owner space), máy chủ chặn cả khi gọi thẳng.
  const workScope = session.user.workScope;
  const customerReadOnly = isCustomerReadOnly(workScope);
  const hasSpace = (p: SpacePermission) =>
    !(customerReadOnly && isCustomerWriteKey(p)) && (allSpace || p === "space.view" || (membership?.permissions.has(p) ?? false));
  const userId = session.user.id;
  const access: SalesAccess = {
    spaceId: id,
    userId,
    userName: session.user.name ?? "",
    isAdmin,
    isSystemAdmin: session.user.role === "ADMIN",
    permissions,
    can: (p) => granted.has(p),
    hasSpace,
    canOwn: (p, ...ownerIds) => {
      if (hasSpace(p)) return true;
      const own = OWN_PERMISSION[p];
      return !!own && isOwnedBy(userId, ...ownerIds) && hasSpace(own);
    },
    workScope,
    itemWhere: { AND: [securityLevelWhere(userId), workViewWhere(workScope)] },
    customerWhere: customerViewWhere(workScope),
    customerReadOnly,
  };
  if (permission) assertSalesPermission(access, permission);
  return access;
}

/** Ném lỗi dễ hiểu nếu thiếu quyền (dùng sau requireSales khi quyền phụ thuộc dữ liệu). */
export function assertSalesPermission(access: Pick<SalesAccess, "can">, permission: SalesPermission): void {
  if (!access.can(permission)) throw new ActionError(noSalesPermissionMessage(permission));
}

/** Như assertSalesPermission cho quyền space không thuộc `sales.*` (câu báo = spaceDeniedMessage). */
export function assertSpacePermission(access: Pick<SalesAccess, "hasSpace">, permission: SpacePermission): void {
  if (!access.hasSpace(permission)) throw new ActionError(spaceDeniedMessage(permission));
}

/** Cần ÍT NHẤT 1 trong các quyền. */
export function assertAnySalesPermission(access: Pick<SalesAccess, "can">, permissions: readonly SalesPermission[]): void {
  if (permissions.some((p) => access.can(p))) return;
  throw new ActionError(
    `Bạn chưa được cấp quyền ${permissions.map((p) => `"${salesPermissionLabel(p)}"`).join(" hoặc ")} — ${SALES_GRANT_HINT}`,
  );
}

/**
 * Quyền bán hàng của người dùng hiện tại trong 1 space — KHÔNG ném lỗi (thanh tab, trang khách hàng).
 * null = không phải space CRM / không phải thành viên / chưa đăng nhập.
 */
export async function getSalesPermissions(spaceId: unknown): Promise<SalesPermission[] | null> {
  try {
    return (await requireSales(spaceId)).permissions;
  } catch (err) {
    // Chỉ "không có quyền / không phải CRM" mới là null — lỗi DB / lỗi lạ vẫn ném lên.
    if (err instanceof ActionError) return null;
    throw err;
  }
}
