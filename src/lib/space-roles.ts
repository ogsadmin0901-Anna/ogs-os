import "server-only";
import type { Prisma, SpaceMemberRole } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { BUILT_IN_SPACE_ROLES, OWNER_ROLE_KEY } from "@/lib/space-permissions";
import { builtInRoleSeeds } from "@/lib/space-role-legacy";

// Vai trò của space (docs/SPACE-ROLES.md) — helper DB dùng chung cho src/actions/space-roles.ts và src/actions/spaces.ts.
// Server-only, KHÔNG "use server" (nhận id tuỳ ý, không kiểm quyền: người gọi kiểm trước).

type Client = Prisma.TransactionClient | typeof db;

export const SPACE_ROLE_SELECT = {
  id: true,
  key: true,
  name: true,
  builtIn: true,
  permissions: true,
  sortOrder: true,
} satisfies Prisma.SpaceRoleSelect;
export type SpaceRoleRow = Prisma.SpaceRoleGetPayload<{ select: typeof SPACE_ROLE_SELECT }>;

const ROLE_ORDER: Prisma.SpaceRoleOrderByWithRelationInput[] = [{ sortOrder: "asc" }, { createdAt: "asc" }];

/**
 * Bảo đảm space có đủ 4 vai trò dựng sẵn (Owner / Quản lý / Thành viên / Người xem). Idempotent: chỉ tạo vai trò còn
 * thiếu, KHÔNG đụng ma trận đã có, KHÔNG gán vai trò cho thành viên (thành viên chưa gán theo enum — xem
 * getSpaceMembership; prisma/migrate-space-roles.ts gán cho thành viên cũ). Ma trận "Thành viên" lấy phần công việc /
 * CRM từ permission scheme cũ của space (nếu có). Trả mọi vai trò của space (theo sortOrder). Space không tồn tại → [].
 * Vai trò đã có KHÔNG được bù quyền mới ở đây (vd "sales.inventory.view" — backfill 1 lần bằng
 * prisma/migrate-space-roles-inventory.ts): bù mỗi lần gọi sẽ cấp lại quyền mà Owner đã cố ý bỏ.
 */
export async function ensureSpaceRoles(spaceId: string, client: Client = db): Promise<SpaceRoleRow[]> {
  const existing = await client.spaceRole.findMany({ where: { spaceId }, select: SPACE_ROLE_SELECT, orderBy: ROLE_ORDER });
  const have = new Set(existing.map((role) => role.key));
  if (BUILT_IN_SPACE_ROLES.every((role) => have.has(role.key))) return existing;

  const space = await client.space.findUnique({
    where: { id: spaceId },
    select: { type: true, permissionSchemes: { select: { permissions: true } } },
  });
  if (!space) return [];
  const seeds = builtInRoleSeeds(
    space.type,
    space.permissionSchemes.map((scheme) => scheme.permissions),
  ).filter((seed) => !have.has(seed.key));
  await client.spaceRole.createMany({
    data: seeds.map((seed) => ({
      spaceId,
      key: seed.key,
      name: seed.name,
      builtIn: true,
      permissions: seed.permissions,
      sortOrder: seed.sortOrder,
    })),
    skipDuplicates: true,
  });
  return client.spaceRole.findMany({ where: { spaceId }, select: SPACE_ROLE_SELECT, orderBy: ROLE_ORDER });
}

/** Vai trò `key` của space (sau ensureSpaceRoles). Không có → ActionError. */
export async function requireSpaceRole(spaceId: string, key: string, client: Client = db): Promise<SpaceRoleRow> {
  const roles = await ensureSpaceRoles(spaceId, client);
  const role = roles.find((r) => r.key === key);
  if (!role) throw new ActionError("Vai trò không tồn tại trong space này");
  return role;
}

/** Enum cũ tương ứng vai trò (giữ đồng bộ: OWNER ⇔ "owner"). */
export function enumRoleFor(roleKey: string): SpaceMemberRole {
  return roleKey === OWNER_ROLE_KEY ? "OWNER" : "MEMBER";
}

/** Thành viên đang là Owner (theo vai trò; chưa gán vai trò thì theo enum). */
export function ownerMemberWhere(spaceId: string): Prisma.SpaceMemberWhereInput {
  return {
    spaceId,
    OR: [{ spaceRole: { key: OWNER_ROLE_KEY } }, { spaceRoleId: null, role: "OWNER" }],
  };
}

/** Space phải còn ít nhất 1 Owner: chặn gỡ / hạ vai trò Owner cuối cùng. `userId` chưa là Owner → bỏ qua. */
export async function assertNotLastOwner(spaceId: string, userId: string, client: Client = db): Promise<void> {
  const isOwner = await client.spaceMember.count({ where: { AND: [ownerMemberWhere(spaceId), { userId }] } });
  if (isOwner === 0) return;
  const owners = await client.spaceMember.count({ where: ownerMemberWhere(spaceId) });
  if (owners <= 1) throw new ActionError("Space phải còn ít nhất 1 Owner");
}
