import "server-only";
import type { Prisma } from "@prisma/client";
import { hash } from "bcryptjs";
import { ENUM_ROLE_TO_KEY } from "@/lib/rbac/catalog";
import { writeAuditLog } from "@/lib/audit/audit-log";
import { AUDIT_ACTIONS } from "@/lib/audit/audit-model";

// Tạo tài khoản đăng nhập cho NV ở bước 5 của form Nhân sự (OGS-13) — cùng cách createUser (src/actions/users.ts) đang làm:
// mật khẩu bcrypt 12 vòng, role mặc định DEV (người tạo user không có roles.manage cũng chỉ tạo được role này), gắn system role
// tương ứng để /roles hiện đúng. Tên đăng nhập = email công việc. Server-only.
// OGS-421: ghi nhật ký user.create (người làm, tên đăng nhập, vai) trong CÙNG transaction — không ghi mật khẩu.

export const DEFAULT_ACCOUNT_ROLE = "DEV" as const;
export const USERNAME_MAX = 50;
export const PASSWORD_MIN = 6;

export function hashAccountPassword(password: string): Promise<string> {
  return hash(password, 12);
}

export async function createLoginAccount(
  tx: Prisma.TransactionClient,
  input: { actorId: string; name: string; username: string; passwordHash: string; contactEmail: string },
): Promise<{ id: string; username: string }> {
  const user = await tx.user.create({
    data: {
      name: input.name,
      username: input.username,
      password: input.passwordHash,
      role: DEFAULT_ACCOUNT_ROLE,
      contactEmail: input.contactEmail,
    },
    select: { id: true, username: true },
  });
  const role = await tx.role.findUnique({ where: { key: ENUM_ROLE_TO_KEY[DEFAULT_ACCOUNT_ROLE] }, select: { id: true } });
  if (role) await tx.userRoleAssignment.create({ data: { userId: user.id, roleId: role.id } });
  await writeAuditLog(tx, {
    actorId: input.actorId,
    action: AUDIT_ACTIONS.userCreate,
    entityType: "user",
    entityId: user.id,
    after: { username: user.username, role: DEFAULT_ACCOUNT_ROLE },
  });
  return user;
}
