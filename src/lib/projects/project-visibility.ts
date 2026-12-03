// Dự án Riêng tư / Công khai + người tham gia (EXC-1788) — luật THUẦN (không db), dùng chung server + giao diện + test.
// Spec EXC-1788 mục 8: dự án Công khai = mọi thành viên space thấy; Riêng tư = người tham gia, PIC, người tạo, Agent lên plan,
// Owner / Quản lý space ("space.manage"), ADMIN hệ thống. Chỉ giấu DỰ ÁN — Epic / việc vẫn theo quyền space (G1).
// Phần cần db (đọc space quản lý được, nạp dự án): src/lib/projects/project-access.ts.

import type { Prisma } from "@prisma/client";

export const PROJECT_VISIBILITIES = ["PUBLIC", "PRIVATE"] as const;
export type ProjectVisibility = (typeof PROJECT_VISIBILITIES)[number];

/** Câu báo khi thành viên space mở dự án Riêng tư mà không có quyền xem (spec mục 7). */
export const PROJECT_PRIVATE_MESSAGE = "Dự án này là riêng tư — nhờ PIC thêm bạn vào danh sách người tham gia";

/** Tối đa người tham gia / dự án (chặn gửi danh sách quá dài). */
export const PROJECT_MEMBERS_MAX = 200;

export const toProjectVisibility = (value: unknown): ProjectVisibility => (value === "PRIVATE" ? "PRIVATE" : "PUBLIC");

/** Dữ kiện của 1 dự án để quyết định ai xem được. `memberIds` chỉ cần có người đang xét (không cần cả danh sách). */
export interface ProjectViewFacts {
  visibility: ProjectVisibility | string;
  ownerId: string | null;
  createdById: string | null;
  plannerId: string | null;
  memberIds: readonly string[];
}

/** Người xem — đã xem được space chứa dự án (người gọi kiểm trước). */
export interface ProjectViewer {
  userId: string;
  /** ADMIN hệ thống. */
  isSystemAdmin: boolean;
  /** Owner / vai trò có "Quản trị space" trong space của dự án. */
  canManageSpace: boolean;
}

/** Người này (đã xem được space) xem được dự án không. */
export function canViewProject(project: ProjectViewFacts, viewer: ProjectViewer): boolean {
  if (toProjectVisibility(project.visibility) === "PUBLIC") return true;
  if (viewer.isSystemAdmin || viewer.canManageSpace) return true;
  const me = viewer.userId;
  if (!me) return false;
  // owner 2026-11-27 (G2): PIC, người tạo, Agent lên plan luôn xem được — tránh dự án không ai quản khi người tham gia nghỉ.
  return project.ownerId === me || project.createdById === me || project.plannerId === me || project.memberIds.includes(me);
}

/**
 * Điều kiện Prisma: dự án `userId` xem được XÉT RIÊNG chế độ xem (không gồm điều kiện thành viên space — readableProjectWhere ghép
 * thêm). `managedSpaceIds` = các space người này là Owner / Quản lý. ADMIN hệ thống không gọi hàm này (xem được hết).
 */
export function projectVisibleWhere(userId: string, managedSpaceIds: readonly string[]): Prisma.SpaceProjectWhereInput {
  const or: Prisma.SpaceProjectWhereInput[] = [
    { visibility: "PUBLIC" },
    { ownerId: userId },
    { createdById: userId },
    { plannerId: userId },
    { members: { some: { userId } } },
  ];
  if (managedSpaceIds.length > 0) or.push({ spaceId: { in: [...managedSpaceIds] } });
  return { OR: or };
}

/**
 * Danh sách người tham gia sẽ lưu: người chọn + PIC + người tạo (luôn có, không gỡ được — spec mục 7), bỏ trùng / rỗng, giữ thứ tự
 * chọn. Đổi PIC: PIC mới tự được thêm; PIC cũ còn trong `picked` thì ở lại (spec mục 9).
 */
export function projectMemberIds(
  picked: readonly string[],
  ownerId: string | null | undefined,
  createdById: string | null | undefined,
): string[] {
  const out: string[] = [];
  for (const raw of [...picked, ownerId, createdById]) {
    const id = raw?.trim();
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

/** Người không gỡ được khỏi danh sách tham gia (PIC + người tạo) — giao diện khoá nút gỡ. */
export function lockedProjectMemberIds(ownerId: string | null | undefined, createdById: string | null | undefined): string[] {
  return projectMemberIds([], ownerId, createdById);
}

// ---------- Gỡ nhanh 1 người tham gia ở đầu trang dự án (EXC-1829) ----------

export const PROJECT_MEMBER_OWNER_LOCKED = "Không gỡ được PIC khỏi dự án — đổi PIC trong Sửa dự án trước";
export const PROJECT_MEMBER_CREATOR_LOCKED = "Không gỡ được người tạo dự án — người tạo luôn xem được dự án";

/**
 * Câu báo khi không được gỡ `userId` khỏi danh sách tham gia; null = gỡ được. Owner 2026-11-27 (EXC-1829 G1): PIC và người tạo khoá
 * như hộp Sửa dự án — luật xem cho họ luôn xem được, gỡ tên không có tác dụng. Quyền sửa dự án người gọi kiểm trước.
 */
export function projectMemberRemovalError(
  userId: string,
  ownerId: string | null | undefined,
  createdById: string | null | undefined,
): string | null {
  const id = userId.trim();
  if (id && id === ownerId?.trim()) return PROJECT_MEMBER_OWNER_LOCKED;
  if (id && id === createdById?.trim()) return PROJECT_MEMBER_CREATOR_LOCKED;
  return null;
}
