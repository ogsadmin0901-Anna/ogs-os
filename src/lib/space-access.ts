import "server-only";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { assertSpaceAccess, assertSpaceConfigAccess, type AccessLevel } from "@/lib/authz";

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

/**
 * Cấu hình space (settings, thành viên, field, scheme…): quản trị space ("manage" — Owner, vai trò có "Quản trị space") hoặc — OGS-238 —
 * CEO / Admin hệ thống ở MỌI space (kể cả không là thành viên; Hệ thống → Không gian). Chỉ dùng cho action cấu hình, không cho dữ liệu việc.
 */
export async function requireSpaceManager(spaceId: unknown): Promise<AuthSession> {
  return requireSpaceConfig(spaceId, "manage");
}

/** Phần cấu hình space ở mức `level` — như requireSpaceAccess nhưng CEO / Admin hệ thống qua ở mọi space (OGS-238). */
export async function requireSpaceConfig(spaceId: unknown, level: AccessLevel = "manage"): Promise<AuthSession> {
  const session = await requireAuth();
  await assertSpaceConfigAccess(session, spaceId, level);
  return session;
}
