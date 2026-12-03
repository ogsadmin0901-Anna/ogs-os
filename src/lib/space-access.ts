import "server-only";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { assertSpaceAccess, type AccessLevel } from "@/lib/authz";

// Lối tắt requireAuth() + assertSpaceAccess() cho server action thuộc 1 space. Server-only, KHÔNG "use server".
// Server action là endpoint POST public: action nào đụng dữ liệu của 1 space phải tự kiểm tra ở đây hoặc qua
// @/lib/authz, KHÔNG dựa vào guard ở page / layout. spaceId được assertId trước khi vào Prisma.
// Chính sách: docs/AUTHZ.md.

/** Người gọi có quyền `level` trong space (mặc định read). Trả session. Lỗi như assertSpaceAccess. */
export async function requireSpaceAccess(spaceId: unknown, level: AccessLevel = "read"): Promise<AuthSession> {
  const session = await requireAuth();
  await assertSpaceAccess(session, spaceId, level);
  return session;
}

/** Đọc dữ liệu space: thành viên (mọi vai trò) hoặc global ADMIN. = requireSpaceAccess(spaceId, "read"). */
export async function requireSpaceMember(spaceId: unknown): Promise<AuthSession> {
  return requireSpaceAccess(spaceId, "read");
}

/** Cấu hình space (settings, thành viên, field, scheme…): OWNER hoặc global ADMIN. = requireSpaceAccess(spaceId, "manage"). */
export async function requireSpaceManager(spaceId: unknown): Promise<AuthSession> {
  return requireSpaceAccess(spaceId, "manage");
}
