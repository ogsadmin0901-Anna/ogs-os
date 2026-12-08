import type { PrismaClient } from "@prisma/client";
import { DEFAULT_ROLE_GRANTS, PERMISSIONS, SYSTEM_ROLES } from "@/lib/rbac/catalog";
import { humanUserWhere } from "@/lib/system-users";
import { SEED_CHANNELS, SEED_INDUSTRIES, normalizeEmail, seedWorkEmail } from "@/lib/hr/hr-model";

// Nạp dữ liệu Nhân sự lần đầu (OGS-13 mục 6). Chạy lại an toàn — không tạo trùng, không xoá, không đè chỉnh sửa của HR:
//  1. Quyền hr.manage / hr.salary + vai trò "HR Admin" / "HR" / "CEO" (như seedRbac — vai trò chưa có quyền nào thì cấp quyền
//     mặc định ở DEFAULT_ROLE_GRANTS). Không gán vai trò cho ai.
//  2. Ngành hàng FMCG / Beauty / Remaining và kênh Shopee / Tiktok / FB / Website / Zalo — CHỈ khi danh mục còn trống
//     (HR xoá / đổi tên sau đó thì lần chạy sau không thêm lại).
//  3. Hồ sơ NV cho mọi User người thật đang hoạt động (bỏ bot / tài khoản hệ thống / tài khoản bị khoá) chưa có hồ sơ:
//     họ tên + email lấy từ User, trạng thái Đang làm, mã NV để trống. Email đã có hồ sơ khác (chưa gắn tài khoản) → gắn hồ sơ đó.
// Không import db / "server-only": dùng được ở prisma/seed.ts (script) lẫn server (ensureHrSeeded — src/lib/hr/access.ts).

/** Quyền + vai trò Nhân sự tự nạp: hr.manage + "HR Admin" (OGS-13), hr.salary + "HR" / "CEO" (OGS-68). */
const HR_PERMISSIONS = ["hr.manage", "hr.salary"] as const;
const HR_ROLE_KEYS = ["hr_admin", "hr", "ceo"] as const;

export interface HrSeedResult {
  industries: number;
  channels: number;
  employees: number;
  linked: number;
}

async function seedHrRbac(db: PrismaClient): Promise<void> {
  const permIds = new Map<string, string>();
  for (const key of HR_PERMISSIONS) {
    const perm = PERMISSIONS.find((p) => p.key === key)!;
    const permission = await db.permission.upsert({
      where: { key: perm.key },
      create: { key: perm.key, module: perm.module, label: perm.label },
      update: {},
    });
    permIds.set(key, permission.id);
  }
  for (const roleKey of HR_ROLE_KEYS) {
    const def = SYSTEM_ROLES.find((r) => r.key === roleKey)!;
    const role = await db.role.upsert({
      where: { key: def.key },
      create: { key: def.key, name: def.name, description: def.description, isAdmin: false, isSystem: true, sortOrder: def.sortOrder },
      update: {},
    });
    // Như seedRbac: chỉ cấp quyền mặc định khi vai trò chưa có quyền nào (không đè chỉnh sửa ở /roles). KHÔNG gán vai trò cho ai.
    // Vai trò tự tạo trùng key (isSystem = false) không phải của seed → không tự cấp (tránh tự mở quyền lương cho role sẵn có).
    if (!role.isSystem || (await db.rolePermission.count({ where: { roleId: role.id } })) > 0) continue;
    const data = (DEFAULT_ROLE_GRANTS[roleKey] ?? [])
      .map((key) => permIds.get(key))
      .filter((id): id is string => !!id)
      .map((permissionId) => ({ roleId: role.id, permissionId }));
    if (data.length) await db.rolePermission.createMany({ data, skipDuplicates: true });
  }
}

async function seedCatalog(db: PrismaClient): Promise<{ industries: number; channels: number }> {
  let industries = 0;
  let channels = 0;
  if ((await db.hrIndustry.count()) === 0) {
    const res = await db.hrIndustry.createMany({ data: SEED_INDUSTRIES.map((name, sortOrder) => ({ name, sortOrder })) });
    industries = res.count;
  }
  if ((await db.hrChannel.count()) === 0) {
    const res = await db.hrChannel.createMany({ data: SEED_CHANNELS.map((name, sortOrder) => ({ name, sortOrder })) });
    channels = res.count;
  }
  return { industries, channels };
}

async function seedEmployees(db: PrismaClient): Promise<{ employees: number; linked: number }> {
  const users = await db.user.findMany({
    where: { ...humanUserWhere(), locked: false, employee: { is: null } },
    select: { id: true, name: true, username: true, contactEmail: true },
    orderBy: { createdAt: "asc" },
  });
  if (users.length === 0) return { employees: 0, linked: 0 };
  const existing = await db.employee.findMany({ where: { workEmail: { not: null } }, select: { id: true, workEmail: true, userId: true } });
  const byEmail = new Map(existing.map((e) => [normalizeEmail(e.workEmail), e]));
  const taken = new Set<string>();
  let employees = 0;
  let linked = 0;
  for (const user of users) {
    // Hồ sơ HR đã tạo tay (chưa gắn tài khoản) có đúng email của User này → gắn vào, không tạo hồ sơ thứ 2.
    const email = [user.contactEmail, user.username].map(normalizeEmail).find((e) => e && byEmail.get(e) && !byEmail.get(e)!.userId);
    if (email) {
      const target = byEmail.get(email)!;
      const res = await db.employee.updateMany({ where: { id: target.id, userId: null }, data: { userId: user.id } });
      if (res.count) {
        target.userId = user.id;
        linked++;
        continue;
      }
    }
    const workEmail = seedWorkEmail(user, new Set([...byEmail.keys(), ...taken]));
    if (workEmail) taken.add(workEmail);
    // userId unique: 2 lượt chạy cùng lúc thì lượt sau bỏ qua (skipDuplicates), không tạo trùng.
    const res = await db.employee.createMany({
      data: [{ fullName: user.name, workEmail, userId: user.id, status: "ACTIVE" }],
      skipDuplicates: true,
    });
    employees += res.count;
  }
  return { employees, linked };
}

export async function seedHr(db: PrismaClient): Promise<HrSeedResult> {
  await seedHrRbac(db);
  const catalog = await seedCatalog(db);
  const people = await seedEmployees(db);
  return { ...catalog, ...people };
}
