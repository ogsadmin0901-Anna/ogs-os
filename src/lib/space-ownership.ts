import "server-only";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { getSpaceMembership, isSystemAdmin, type AuthzSession } from "@/lib/permissions";
import { OWNER_ROLE_KEY } from "@/lib/space-permissions";

// Owner của space theo CÙNG luật getSpaceMembership / buildSpaceMembership (src/lib/space-decision.ts): vai trò được gán
// (SpaceMember.spaceRoleId) có key "owner"; chưa gán vai trò thì theo enum SpaceMember.role === "OWNER".
// Server-only, KHÔNG "use server" (nhận userId tuỳ ý). Dùng cho cờ UI hàng loạt (vd nút "Delete space" ở sidebar);
// kiểm 1 space trong action thì dùng getSpaceMembership(...).isOwner (@/lib/authz).

/** Id các space mà userId là Owner (1 query). */
export async function listOwnedSpaceIds(userId: string): Promise<string[]> {
  if (!isId(userId)) return [];
  const rows = await db.spaceMember.findMany({
    where: { userId, OR: [{ spaceRole: { key: OWNER_ROLE_KEY } }, { spaceRoleId: null, role: "OWNER" }] },
    select: { spaceId: true },
  });
  return rows.map((row) => row.spaceId);
}

/**
 * Người gọi được XOÁ space: global ADMIN (enum) hoặc Owner của space — "space.manage" (Quản lý…) KHÔNG đủ.
 * Không kiểm space tồn tại / quyền xem: người gọi kiểm trước (assertSpaceAccess / canAccessSpace).
 */
export async function canDeleteSpace(session: AuthzSession, spaceId: string): Promise<boolean> {
  if (isSystemAdmin(session)) return true;
  return (await getSpaceMembership(spaceId, session.user.id))?.isOwner ?? false;
}
