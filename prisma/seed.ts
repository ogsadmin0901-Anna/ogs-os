import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";
import { seedRbac } from "../src/lib/rbac/sync";
import { seedHr } from "../src/lib/hr/seed";
import { seedProcessTemplates } from "../src/lib/process-templates/seed";
import { seedFinance } from "../src/lib/finance/finance-seed";
import { seedCommerce } from "../src/lib/commerce/commerce-seed";
import { seedDataHub } from "../src/lib/data-hub/data-hub-seed";
import { seedCompanyHub } from "../src/lib/company-hub/hub-seed";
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
 * Seed tối thiểu (idempotent, KHÔNG xoá gì): đồng bộ RBAC (permission + system role) + 1 user ADMIN + dữ liệu Nhân sự.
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

  // Company Hub (OGS-34) chạy TRƯỚC seedRbac: quyền Hub lần đầu xuất hiện → cấp cho vai trò đã có (seedRbac tạo dòng quyền trước thì
  // bước này bỏ qua). + 3 bài hướng dẫn onboarding. Server cũng tự chạy 1 lần / lần khởi động.
  const hub = await seedCompanyHub(prisma);
  console.log(`✅ Company Hub: ${hub.grants} quyền cấp cho vai trò, ${hub.guides} bài hướng dẫn mới.`);

  // Sau khi có user: seedRbac backfill UserRoleAssignment theo User.role.
  const rbac = await seedRbac(prisma);
  console.log(`✅ RBAC: ${rbac.permissions} permission, ${rbac.roles} role, ${rbac.assignments} gán role.`);

  // Nhân sự (OGS-13): ngành / kênh mặc định + hồ sơ NV cho mọi User người thật. Server cũng tự chạy 1 lần / lần khởi động.
  const hr = await seedHr(prisma);
  console.log(
    `✅ Nhân sự: ${hr.industries} ngành, ${hr.channels} kênh, ${hr.departments} phòng ban, ${hr.levels} cấp bậc, ${hr.jobTitles} chức danh, ` +
      `${hr.employeeTypes} loại nhân sự, ${hr.employees} hồ sơ mới, ${hr.linked} hồ sơ gắn tài khoản.`,
  );

  // Mẫu quy trình (OGS-67): UGC Booking v1 + 3 checklist Commerce (OGS-80). Server cũng tự nạp khi mở hộp "Áp mẫu quy trình".
  const templates = await seedProcessTemplates(prisma);
  console.log(`✅ Mẫu quy trình: ${templates.templates} mẫu mới, ${templates.versions} phiên bản mới.`);

  // Finance (OGS-69): quyền + vai trò Kế toán (không gán cho ai) + 4 Cost Center. Server cũng tự chạy 1 lần / lần khởi động.
  const fin = await seedFinance(prisma);
  console.log(`✅ Finance: ${fin.costCenters} Cost Center mới.`);

  // Commerce Operations (OGS-80): quyền commerce.view / manage, cấp cho CEO / Operation lần đầu. Server cũng tự chạy 1 lần / lần khởi động.
  await seedCommerce(prisma);
  console.log("✅ Commerce: quyền commerce.view / commerce.manage.");

  // Data Hub (OGS-83): 3 quyền datahub.* + cấp cho CEO lần đầu. Server cũng tự chạy 1 lần / lần khởi động.
  await seedDataHub(prisma);
  console.log("✅ Data Hub: quyền Agent Control / Từ điển KPI / Xem công thức nội bộ.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
