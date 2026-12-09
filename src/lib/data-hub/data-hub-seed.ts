import type { PrismaClient } from "@prisma/client";
import { DEFAULT_ROLE_GRANTS, PERMISSIONS, SYSTEM_ROLES } from "@/lib/rbac/catalog";

// Nạp quyền Data Hub lần đầu (OGS-83). Chạy lại an toàn, không đè chỉnh sửa ở /roles:
//  1. Upsert 3 quyền datahub.agent.manage / datahub.kpi.manage / datahub.formula.view (không đè nhãn đã sửa).
//  2. Vai trò CEO: thiếu thì tạo (vai trò hệ thống, như finance-seed). Cấp 3 quyền cho CEO CHỈ khi chưa vai trò nào có quyền Data Hub
//     (= chưa ai cấu hình) — sau đó admin bỏ / thêm ở /roles thì không cấp lại. KHÔNG gán vai trò cho ai. Admin có qua bypass.
//     Kế toán KHÔNG có quyền xem công thức (spec OGS-83 mục 8).
// Không import db / "server-only": dùng được ở script lẫn server (ensureDataHubSeeded — data-hub-access.ts).

export const DATA_HUB_PERMISSIONS = ["datahub.agent.manage", "datahub.kpi.manage", "datahub.formula.view"] as const;
const DATA_HUB_ROLE_KEYS = ["ceo"] as const;

type SeedDb = Pick<PrismaClient, "permission" | "role" | "rolePermission">;

export async function seedDataHub(db: SeedDb): Promise<void> {
  const permIds = new Map<string, string>();
  for (const key of DATA_HUB_PERMISSIONS) {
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
  for (const roleKey of DATA_HUB_ROLE_KEYS) {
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
      .filter((key): key is (typeof DATA_HUB_PERMISSIONS)[number] => (DATA_HUB_PERMISSIONS as readonly string[]).includes(key))
      .map((key) => ({ roleId: role.id, permissionId: permIds.get(key)! }));
    if (data.length) await db.rolePermission.createMany({ data, skipDuplicates: true });
  }
}
