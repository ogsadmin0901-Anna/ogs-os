import type { PrismaClient } from "@prisma/client";
import { PERMISSIONS, SYSTEM_ROLES, DEFAULT_ROLE_GRANTS, ENUM_ROLE_TO_KEY } from "./catalog";
import { ensureSystemRole } from "./system-role-seed";

/**
 * Đồng bộ RBAC (idempotent). Nhận `db` để dùng được cả ở seed/bootstrap (standalone)
 * lẫn server. KHÔNG xoá gì — chỉ upsert. Chạy lại nhiều lần an toàn.
 */

/** Upsert mọi permission từ catalog vào DB (theo key) + prune key không còn trong catalog. */
export async function syncPermissions(db: PrismaClient): Promise<void> {
  for (const p of PERMISSIONS) {
    await db.permission.upsert({
      where: { key: p.key },
      create: { key: p.key, module: p.module, label: p.label },
      update: { module: p.module, label: p.label },
    });
  }
  // Prune: xoá permission cũ không còn trong catalog (vd space.*/work item/CRM/Discovery khi
  // chuyển sang phân quyền theo menu). RolePermission cascade theo schema → gỡ luôn grant cũ.
  const keys = PERMISSIONS.map((p) => p.key);
  await db.permission.deleteMany({ where: { key: { notIn: keys } } });
}

/**
 * Seed system role (SYSTEM_ROLES) + grant mặc định + backfill
 * UserRoleAssignment từ User.role. Idempotent. admin = isAdmin (bypass, không cần grant).
 */
export async function seedRbac(db: PrismaClient): Promise<{ permissions: number; roles: number; assignments: number }> {
  await syncPermissions(db);
  const permByKey = new Map((await db.permission.findMany({ select: { id: true, key: true } })).map((p) => [p.key, p.id]));

  for (const r of SYSTEM_ROLES) {
    // OGS-127: tên / mô tả chỉ đặt khi TẠO role — không đè tên Admin đã đổi ở tab Phân quyền. Role Admin đã xoá (trừ 5 role gắn
    // loại tài khoản) không tạo lại.
    const found = await ensureSystemRole(db, r);
    if (!found) continue;
    const role = await db.role.update({
      where: { id: found.id },
      data: { isAdmin: r.isAdmin, isSystem: true, sortOrder: r.sortOrder },
      select: { id: true },
    });
    // Grant mặc định CHỈ khi role chưa có grant nào (không đè chỉnh sửa thủ công sau này).
    if (!r.isAdmin) {
      const has = await db.rolePermission.count({ where: { roleId: role.id } });
      if (has === 0) {
        const data = (DEFAULT_ROLE_GRANTS[r.key] ?? [])
          .map((k) => permByKey.get(k))
          .filter((id): id is string => !!id)
          .map((permissionId) => ({ roleId: role.id, permissionId }));
        if (data.length) await db.rolePermission.createMany({ data, skipDuplicates: true });
      }
    }
  }

  // Backfill: mỗi user → 1 assignment tới system role khớp enum User.role (nếu chưa có).
  const roleByKey = new Map((await db.role.findMany({ select: { id: true, key: true } })).map((r) => [r.key, r.id]));
  const users = await db.user.findMany({ select: { id: true, role: true } });
  let assignments = 0;
  for (const u of users) {
    // Tài khoản hệ thống (bot AI) không nhận system role — quyền của bot chỉ gán riêng (vd "Bot chỉ xem").
    if (u.role === "SYSTEM") continue;
    const roleId = roleByKey.get(ENUM_ROLE_TO_KEY[u.role]);
    if (!roleId) continue;
    await db.userRoleAssignment.upsert({
      where: { userId_roleId: { userId: u.id, roleId } },
      create: { userId: u.id, roleId },
      update: {},
    });
    assignments++;
  }

  return { permissions: PERMISSIONS.length, roles: SYSTEM_ROLES.length, assignments };
}
