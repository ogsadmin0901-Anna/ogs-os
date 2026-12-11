import type { PrismaClient } from "@prisma/client";
import { ACCOUNT_TYPE_ROLE_KEYS } from "./role-admin-model";

// Tạo role hệ thống cho mọi bước seed (seedRbac, Nhân sự, Finance, Commerce, Data Hub) — OGS-127:
//  - Tên / mô tả chỉ đặt lúc TẠO role; role đã có giữ nguyên tên / mô tả / màu Admin đã đổi ở tab Phân quyền.
//  - Role Admin đã xoá (có dòng nhật ký field = "delete") thì không tạo lại — trừ Admin + 4 role gắn loại tài khoản
//    (qa / dev / sale / operation), luôn phải có để gán theo loại tài khoản.
// Không import db / "server-only": dùng được ở script (prisma/seed.ts, bootstrap) lẫn server.

export interface SystemRoleDef {
  key: string;
  name: string;
  description: string;
  isAdmin: boolean;
  sortOrder: number;
}

/** Role tạo / tìm được (id + isSystem — role tự tạo trùng key có isSystem = false). null = Admin đã xoá, không tạo lại. */
export async function ensureSystemRole(db: Pick<PrismaClient, "role" | "roleChangeLog">, def: SystemRoleDef): Promise<{ id: string; isSystem: boolean } | null> {
  const select = { id: true, isSystem: true } as const;
  const existing = await db.role.findUnique({ where: { key: def.key }, select });
  if (existing) return existing;
  if (!ACCOUNT_TYPE_ROLE_KEYS.has(def.key)) {
    const deleted = await db.roleChangeLog.count({ where: { roleKey: def.key, field: "delete" } });
    if (deleted > 0) return null;
  }
  // upsert (update rỗng) thay vì create: 2 tiến trình seed chạy cùng lúc không lỗi trùng key.
  return db.role.upsert({
    where: { key: def.key },
    create: { key: def.key, name: def.name, description: def.description, isAdmin: def.isAdmin, isSystem: true, sortOrder: def.sortOrder },
    update: {},
    select,
  });
}
