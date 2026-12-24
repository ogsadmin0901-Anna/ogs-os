import "server-only";
import { db } from "@/lib/db";
import { canEditV63Role } from "@/lib/users/v63-role-field-model";

// OGS-219: người làm có được đổi ô Vai trò V6.3 không (Admin hoặc CEO V6.3 — OGS-226: CEO cũ không còn được nhận) — dùng ở server action đổi vai
// (src/actions/v63-access.ts) và bộ nạp màn /users, /hr/accounts (cờ hiện ô sửa / chỉ xem). Luật: v63-role-field-model.ts.

export async function isV63RoleEditor(userId: string, accountRole: string | null | undefined): Promise<boolean> {
  if (accountRole === "ADMIN") return true;
  const rows = await db.userRoleAssignment.findMany({ where: { userId }, select: { role: { select: { key: true } } } });
  return canEditV63Role({ accountRole: accountRole ?? "", roleKeys: rows.map((r) => r.role.key) });
}
