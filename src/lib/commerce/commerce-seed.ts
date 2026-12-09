import type { PrismaClient } from "@prisma/client";
import { DEFAULT_ROLE_GRANTS, PERMISSIONS, SYSTEM_ROLES } from "@/lib/rbac/catalog";

// Nạp quyền Commerce lần đầu (OGS-80 / OGS-81). Chạy lại an toàn, không đè chỉnh sửa ở /roles:
//  1. Upsert 2 quyền commerce.view / commerce.manage (không đè nhãn đã sửa).
//  2. Vai trò CEO / Operation (OGS-80 mục 8): thiếu thì tạo (vai trò hệ thống, như finance-seed). Cấp 2 quyền Commerce cho 2 vai trò
//     này CHỈ khi chưa vai trò nào có quyền Commerce (= chưa ai cấu hình) — sau đó admin bỏ / thêm ở /roles thì không cấp lại.
//     KHÔNG gán vai trò cho ai. Admin hệ thống có quyền qua bypass.
// Không import db / "server-only": dùng được ở script lẫn server (ensureCommerceSeeded — commerce-access.ts).

export const COMMERCE_PERMISSIONS = ["commerce.view", "commerce.manage"] as const;
const COMMERCE_ROLE_KEYS = ["ceo", "operation"] as const;

type SeedDb = Pick<PrismaClient, "permission" | "role" | "rolePermission">;

export async function seedCommerce(db: SeedDb): Promise<void> {
  const permIds = new Map<string, string>();
  for (const key of COMMERCE_PERMISSIONS) {
    const perm = PERMISSIONS.find((p) => p.key === key)!;
    const row = await db.permission.upsert({
      where: { key: perm.key },
      create: { key: perm.key, module: perm.module, label: perm.label },
      update: {},
      select: { id: true },
    });
    permIds.set(key, row.id);
  }
  const configured = await db.rolePermission.count({ where: { permissionId: { in: [...permIds.values()] } } });
  if (configured > 0) return;
  for (const roleKey of COMMERCE_ROLE_KEYS) {
    const def = SYSTEM_ROLES.find((r) => r.key === roleKey)!;
    const role = await db.role.upsert({
      where: { key: def.key },
      create: { key: def.key, name: def.name, description: def.description, isAdmin: false, isSystem: true, sortOrder: def.sortOrder },
      update: {},
      select: { id: true, isSystem: true },
    });
    // Vai trò tự tạo trùng key (isSystem = false) không phải của seed → không tự cấp quyền.
    if (!role.isSystem) continue;
    const data = (DEFAULT_ROLE_GRANTS[roleKey] ?? [])
      .filter((key): key is (typeof COMMERCE_PERMISSIONS)[number] => (COMMERCE_PERMISSIONS as readonly string[]).includes(key))
      .map((key) => ({ roleId: role.id, permissionId: permIds.get(key)! }));
    if (data.length) await db.rolePermission.createMany({ data, skipDuplicates: true });
  }
}
