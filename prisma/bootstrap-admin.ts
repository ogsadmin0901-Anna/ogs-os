import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";
import { ensureAdminUser } from "./admin-user";

// Nạp env như prisma.config: .env.local (dev) → .env.production (prod) → .env
config({ path: ".env.local" });
config({ path: ".env.production" });
config({ path: ".env" });

const prisma = new PrismaClient();

/**
 * Tạo/đảm bảo 1 user ADMIN — KHÔNG xoá gì (idempotent, an toàn cho prod).
 * Dùng cho DB production mới (vốn không có admin, và KHÔNG được chạy seed wipe).
 *   BOOTSTRAP_ADMIN_USERNAME=admin BOOTSTRAP_ADMIN_PASSWORD='<mạnh>' npx tsx prisma/bootstrap-admin.ts
 * Nếu user đã tồn tại: chỉ set role=ADMIN + mở khoá, GIỮ NGUYÊN mật khẩu cũ.
 */
async function main() {
  const username = process.env.BOOTSTRAP_ADMIN_USERNAME;
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!username || !password) {
    console.error("❌ Cần BOOTSTRAP_ADMIN_USERNAME và BOOTSTRAP_ADMIN_PASSWORD.");
    console.error("   Ví dụ: BOOTSTRAP_ADMIN_USERNAME=admin BOOTSTRAP_ADMIN_PASSWORD='...' npx tsx prisma/bootstrap-admin.ts");
    process.exit(1);
  }

  const admin = await ensureAdminUser(prisma, username, password);

  console.log(
    !admin.created
      ? `✅ User '${admin.username}' đã có → set role ADMIN + mở khoá (mật khẩu GIỮ NGUYÊN).`
      : `✅ Tạo admin mới '${admin.username}' (role ADMIN). Đổi mật khẩu sau khi đăng nhập.`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
