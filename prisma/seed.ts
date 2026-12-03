import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";
import { seedRbac } from "../src/lib/rbac/sync";
import { ensureAdminUser } from "./admin-user";
import { assertDevDatabase } from "./db-guard";

// Script standalone — Prisma chỉ tự đọc .env, nên nạp .env.local (dev) trước, rồi .env.
config({ path: ".env.local" });
config({ path: ".env" });

const prisma = new PrismaClient();

/** Mật khẩu mặc định CHỈ cho DB dev (assertDevDatabase chặn mọi DB khác). Đặt SEED_ADMIN_PASSWORD để đổi. */
const DEV_ADMIN_USERNAME = "admin";
const DEV_ADMIN_PASSWORD = "admin123";

/**
 * Seed tối thiểu (idempotent, KHÔNG xoá gì): đồng bộ RBAC (permission + system role) + 1 user ADMIN.
 *   npx prisma db seed   (hoặc: npx tsx prisma/seed.ts)
 * Admin: SEED_ADMIN_USERNAME / SEED_ADMIN_PASSWORD, mặc định admin / admin123. User đã có → giữ mật khẩu cũ.
 */
async function main() {
  // Chỉ cho chạy trên DB dev (xét tên DB, không cờ vượt) — prod tạo admin bằng prisma/bootstrap-admin.ts.
  assertDevDatabase("seed");

  const admin = await ensureAdminUser(
    prisma,
    process.env.SEED_ADMIN_USERNAME || DEV_ADMIN_USERNAME,
    process.env.SEED_ADMIN_PASSWORD || DEV_ADMIN_PASSWORD,
  );
  console.log(admin.created ? `✅ Tạo admin '${admin.username}'.` : `✅ Admin '${admin.username}' đã có (mật khẩu giữ nguyên).`);

  // Sau khi có user: seedRbac backfill UserRoleAssignment theo User.role.
  const rbac = await seedRbac(prisma);
  console.log(`✅ RBAC: ${rbac.permissions} permission, ${rbac.roles} role, ${rbac.assignments} gán role.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
