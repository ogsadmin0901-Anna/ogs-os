/**
 * Loại space dùng được. DISCOVERY đã NGỪNG (docs/discovery-removal.md — bước 1): không tạo mới được,
 * space DISCOVERY cũ bị ẩn khỏi sidebar / danh sách space. Giá trị enum trong DB còn giữ tới bước 2.
 * Module thuần (không import db) — dùng được cả client lẫn server.
 */

export const CREATABLE_SPACE_TYPES = ["SCRUM", "CRM", "HR_FIN"] as const;

export type CreatableSpaceType = (typeof CREATABLE_SPACE_TYPES)[number];

/** Chặn tạo / đổi sang loại space đã ngừng (vd createSpace, updateSpace phía server). */
export function isCreatableSpaceType(type: unknown): type is CreatableSpaceType {
  return typeof type === "string" && (CREATABLE_SPACE_TYPES as readonly string[]).includes(type);
}

/**
 * Space loại đã ngừng (DISCOVERY) — ẩn khỏi điều hướng. Nhận `string` (không phải enum Prisma) để vẫn
 * biên dịch được khi bước 2 xoá giá trị DISCOVERY khỏi enum SpaceType.
 */
export function isRetiredSpaceType(type: string): boolean {
  return type === "DISCOVERY";
}

/** Space không hiện trong sidebar / danh sách space / chọn space của Plans: DISCOVERY đã ngừng. */
export function isHiddenSpaceType(type: string): boolean {
  return isRetiredSpaceType(type);
}

/**
 * Loại space có mục Dự án (tab Dự án, Workload, chỉ tiêu, Nhập dự án, bàn giao deal). OGS-131: thêm CRM — dự án khách + task của
 * staff nằm ở space Clients (CRM); space SCRUM (OGS AI OS) chỉ còn việc xây OS.
 */
export const PROJECT_SPACE_TYPES = ["SCRUM", "CRM"] as const;

export function hasProjectsSpaceType(type: string | null | undefined): boolean {
  return !!type && (PROJECT_SPACE_TYPES as readonly string[]).includes(type);
}

/** Trang mở khi bấm vào space: Backlog của space. */
export function spaceHomeHref(spaceId: string): string {
  return `/spaces/${spaceId}`;
}
