import type { PrismaClient } from "@prisma/client";
import { DEFAULT_ROLE_GRANTS, PERMISSIONS, SYSTEM_ROLES } from "@/lib/rbac/catalog";
import { COST_CENTERS } from "@/lib/finance/finance-catalog";

// Nạp dữ liệu Finance lần đầu (OGS-69). Chạy lại an toàn — không xoá, không đè chỉnh sửa ở /roles:
//  1. Quyền finance.view / finance.manage + vai trò "Kế toán" (accountant). Vai trò chưa có quyền nào → cấp quyền mặc định
//     (DEFAULT_ROLE_GRANTS). KHÔNG gán vai trò cho ai.
//  2. 4 Cost Center CC01–CC04 (thiếu dòng nào thì thêm dòng đó; không sửa tên dòng đã có).
// Không import db / "server-only": dùng được ở script lẫn server (ensureFinanceSeeded — finance-access.ts).

const FINANCE_PERMISSIONS = ["finance.view", "finance.manage"] as const;
const FINANCE_ROLE_KEYS = ["accountant"] as const;

async function seedFinanceRbac(db: PrismaClient): Promise<void> {
  const permIds = new Map<string, string>();
  for (const key of FINANCE_PERMISSIONS) {
    const perm = PERMISSIONS.find((p) => p.key === key)!;
    const permission = await db.permission.upsert({
      where: { key: perm.key },
      create: { key: perm.key, module: perm.module, label: perm.label },
      update: {},
    });
    permIds.set(key, permission.id);
  }
  for (const roleKey of FINANCE_ROLE_KEYS) {
    const def = SYSTEM_ROLES.find((r) => r.key === roleKey)!;
    const role = await db.role.upsert({
      where: { key: def.key },
      create: { key: def.key, name: def.name, description: def.description, isAdmin: false, isSystem: true, sortOrder: def.sortOrder },
      update: {},
    });
    // Vai trò tự tạo trùng key (isSystem = false) không phải của seed → không tự cấp quyền.
    if (!role.isSystem || (await db.rolePermission.count({ where: { roleId: role.id } })) > 0) continue;
    const data = (DEFAULT_ROLE_GRANTS[roleKey] ?? [])
      .map((key) => permIds.get(key))
      .filter((id): id is string => !!id)
      .map((permissionId) => ({ roleId: role.id, permissionId }));
    if (data.length) await db.rolePermission.createMany({ data, skipDuplicates: true });
  }
}

/** 4 Cost Center hệ thống — code unique nên chạy song song cũng không trùng. Trả số dòng mới thêm. */
export async function seedCostCenters(db: Pick<PrismaClient, "finCostCenter">): Promise<number> {
  const res = await db.finCostCenter.createMany({
    data: COST_CENTERS.map((c) => ({ code: c.code, name: c.name })),
    skipDuplicates: true,
  });
  return res.count;
}

export async function seedFinance(db: PrismaClient): Promise<{ costCenters: number }> {
  await seedFinanceRbac(db);
  return { costCenters: await seedCostCenters(db) };
}
