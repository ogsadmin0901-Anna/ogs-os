import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";
import { seedRbac } from "../src/lib/rbac/sync";
import { seedCompanyHub } from "../src/lib/company-hub/hub-seed";

// Nạp env như prisma.config: .env.local → .env.production → .env (không override biến đã set).
config({ path: ".env.local" });
config({ path: ".env.production" });
config({ path: ".env" });

const prisma = new PrismaClient();

/**
 * Seed RBAC (catalog permission + 3 system role admin/qa/dev + backfill assignment từ User.role).
 * Idempotent, KHÔNG xoá gì → an toàn chạy lại. Mặc định chỉ cho phép chạy trên DB dev.
 *   DATABASE_URL='<dev>' npx tsx prisma/bootstrap-rbac.ts
 */
async function main() {
  const url = process.env.DATABASE_URL ?? "";
  if (!url.includes("ogs_os_dev") && process.env.ALLOW_RBAC_ANY_DB !== "true") {
    console.error("❌ DATABASE_URL không phải ogs_os_dev. Set ALLOW_RBAC_ANY_DB=true nếu cố ý chạy DB khác (vd prod khi go-live).");
    process.exit(1);
  }
  // Company Hub (OGS-34) trước seedRbac: quyền Hub lần đầu xuất hiện → cấp cho vai trò hệ thống đã có (hub-seed.ts).
  await seedCompanyHub(prisma);
  const res = await seedRbac(prisma);
  console.log(`✅ RBAC seeded: ${res.permissions} permissions · ${res.roles} system roles · ${res.assignments} user assignments.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
