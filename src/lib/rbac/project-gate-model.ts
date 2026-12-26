import type { Prisma, SpaceType } from "@prisma/client";
import type { PermissionKey } from "@/lib/rbac/catalog";
import { hasPermission, type UserGrants } from "@/lib/rbac/permission-model";

// OGS-146 (PERM-05): khu "Dự án & Công việc" (mọi space loại Dự án) và Data Hub chỉ người có quyền thấy / vào. THUẦN — test ở
// project-gate-model.test.ts. Máy chủ đọc quyền 1 lần lúc xác thực (requireAuth → session.user.blockedSpaceTypes), rồi mọi hàm kiểm
// quyền space dùng chung (src/lib/authz.ts) coi space bị chặn như space mình không phải thành viên.
//  - Admin hệ thống (enum ADMIN / vai trò isAdmin) có qua bypass của hasPermission.
//  - Tài khoản hệ thống (bot AI, enum SYSTEM — UserGrants.isSystem) KHÔNG bị chặn (G4).
//  - Space Khách hàng (CRM) không bị chặn.

export const PROJECTS_VIEW_PERMISSION = "projects.view" satisfies PermissionKey;
export const DATA_HUB_VIEW_PERMISSION = "datahub.view" satisfies PermissionKey;
/** Bình luận 11/12 của Thiên An (Anna chốt): 06 Nhân sự & Phân quyền cũng chỉ người có quyền thấy; nhân viên xem hồ sơ mình ở /profile. */
export const HR_VIEW_PERMISSION = "hr.view" satisfies PermissionKey;

/**
 * Loại space thuộc khu "Dự án & Công việc": SCRUM (mục 02 gom các space này) + DISCOVERY (đã ngừng, banner cũng tính vào 02).
 * Loại khác (CRM, loại mới thêm sau) không bị chặn.
 */
export const PROJECT_AREA_SPACE_TYPES: readonly SpaceType[] = ["SCRUM", "DISCOVERY"];

/** Câu báo khi vào khu không có quyền (trang, server action). */
export const PROJECTS_DENIED = "Bạn không có quyền xem Dự án & Công việc";
export const DATA_HUB_DENIED = "Bạn không có quyền xem Data Hub";
export const HR_DENIED = "Bạn không có quyền xem Nhân sự & Phân quyền";

/** Có quyền thấy / vào khu Dự án & Công việc không (bot luôn có). */
export function canViewProjectArea(grants: UserGrants): boolean {
  return grants.isSystem || hasPermission(grants, PROJECTS_VIEW_PERMISSION);
}

/**
 * Có quyền vào khu Nhân sự & Phân quyền (danh sách nhân viên, sơ đồ tổ chức, hồ sơ người khác): "hr.view" hoặc "hr.manage" (Quản lý có
 * luôn quyền Xem); bot luôn có. Hồ sơ của chính mình (/profile, /hr/employees/<mình>) không cần quyền này.
 */
export function canViewHrArea(grants: UserGrants): boolean {
  return grants.isSystem || hasPermission(grants, HR_VIEW_PERMISSION) || hasPermission(grants, "hr.manage");
}

/** Loại space người này KHÔNG được vào ([] = không chặn gì). */
export function blockedSpaceTypesOf(grants: UserGrants): readonly SpaceType[] {
  return canViewProjectArea(grants) ? [] : PROJECT_AREA_SPACE_TYPES;
}

/** Space loại `type` bị chặn với người có danh sách `blocked`. */
export function isSpaceTypeBlocked(blocked: readonly string[] | undefined, type: string | null | undefined): boolean {
  return !!type && !!blocked?.includes(type);
}

/**
 * Điều kiện Prisma trên Space: bỏ loại bị chặn. Không chặn gì → {} (không thêm điều kiện). Gộp bằng AND, KHÔNG spread cạnh `type`
 * của người gọi (sẽ ghi đè).
 */
export function allowedSpaceTypeWhere(blocked: readonly SpaceType[] | undefined): Prisma.SpaceWhereInput {
  return blocked?.length ? { type: { notIn: [...blocked] } } : {};
}

// ---------- Thông báo (chuông) trỏ vào space bị chặn ----------

/** Link nội bộ trỏ vào 1 trong các space `spaceIds` (/spaces/<id>, /spaces/<id>/…, /spaces/<id>?…, /spaces/<id>#…). */
export function isLinkInSpaces(link: string | null | undefined, spaceIds: readonly string[]): boolean {
  if (!link) return false;
  return spaceIds.some((id) => {
    const base = `/spaces/${id}`;
    return link === base || ["/", "?", "#"].some((sep) => link.startsWith(base + sep));
  });
}

/**
 * Thông báo thuộc 1 trong các space `spaceIds`: link trỏ vào space đó, HOẶC việc mà thông báo nói tới nằm trong space đó (link màn việc
 * gọn "/my-work/<id>" của OGS-242 không chứa id space). `itemSpaceId` = space của việc (null khi thông báo không gắn việc / việc đã xoá).
 * Cùng luật với notificationOutsideSpacesWhere — dùng cho popup realtime.
 */
export function isNotificationInSpaces(
  row: { link: string | null | undefined; itemSpaceId?: string | null },
  spaceIds: readonly string[],
): boolean {
  if (spaceIds.length === 0) return false;
  return isLinkInSpaces(row.link, spaceIds) || (!!row.itemSpaceId && spaceIds.includes(row.itemSpaceId));
}

/**
 * Điều kiện Prisma trên Notification: ẩn thông báo trỏ vào space bị chặn (tiêu đề việc của space Dự án không lộ ra chuông / Việc của
 * tôi) — theo link /spaces/<id> VÀ theo space của việc gắn với thông báo (link /my-work/<id>, OGS-242). Không có space nào → {} (không
 * thêm điều kiện). Giữ thông báo không có link / không gắn việc (NOT trên cột nullable sẽ loại nhầm NULL). Cùng luật với
 * isNotificationInSpaces.
 */
export function notificationOutsideSpacesWhere(spaceIds: readonly string[]): Prisma.NotificationWhereInput {
  if (spaceIds.length === 0) return {};
  return {
    AND: [notificationLinkOutsideSpacesWhere(spaceIds), { OR: [{ workItemId: null }, { workItem: { is: { spaceId: { notIn: [...spaceIds] } } } }] }],
  };
}

/** Phần theo link của notificationOutsideSpacesWhere (chỉ cột của bảng notification). Không có space nào → {}. */
export function notificationLinkOutsideSpacesWhere(spaceIds: readonly string[]): Prisma.NotificationWhereInput {
  if (spaceIds.length === 0) return {};
  const inSpaces = spaceIds.flatMap((id): Prisma.NotificationWhereInput[] => {
    const base = `/spaces/${id}`;
    return [{ link: base }, ...["/", "?", "#"].map((sep) => ({ link: { startsWith: base + sep } }))];
  });
  return { OR: [{ link: null }, { NOT: { OR: inSpaces } }] };
}

/** Phần theo việc của notificationOutsideSpacesWhere (điều kiện trên work_item). Không có space nào → null. */
export function workItemOutsideSpacesWhere(spaceIds: readonly string[]): Prisma.WorkItemWhereInput | null {
  return spaceIds.length === 0 ? null : { spaceId: { notIn: [...spaceIds] } };
}

// ---------- Thông báo "Không có quyền" khi gõ thẳng URL (AC2) ----------

/** Khu bị chặn — tham số `denied` trên URL Trang chủ để hiện thông báo. */
export type DeniedArea = "projects" | "data-hub" | "hr";

export const DENIED_PARAM = "denied";

/** Trang chủ kèm cờ báo "Không có quyền" (homeHref = Việc của tôi, đã có sẵn query). */
export function deniedRedirectHref(homeHref: string, area: DeniedArea): string {
  return `${homeHref}${homeHref.includes("?") ? "&" : "?"}${DENIED_PARAM}=${area}`;
}

/** Đọc cờ trên URL: giá trị lạ → null (không hiện gì). */
export function parseDeniedArea(value: string | null | undefined): DeniedArea | null {
  return value === "projects" || value === "data-hub" || value === "hr" ? value : null;
}

/** URL sau khi đã hiện thông báo: bỏ tham số `denied`, giữ phần còn lại. */
export function withoutDeniedParam(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  params.delete(DENIED_PARAM);
  const rest = params.toString();
  return rest ? `${pathname}?${rest}` : pathname;
}
