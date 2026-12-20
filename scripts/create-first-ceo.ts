import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { describeDb } from "../prisma/db-guard";
import { askPasswordTwice, createLineReader } from "./read-secret";
import { setV63Role } from "../src/lib/rbac/v63-admin";
import { testPasswordProblem } from "../src/lib/rbac/v63-test-accounts-model";
import { CEO_ROLE_KEYS } from "../src/lib/rbac/role-admin-model";
import {
  FIRST_CEO_NAME_ENV,
  FIRST_CEO_USERNAME_ENV,
  firstCeoDbRefusal,
  firstCeoEnvRefusal,
  normalizeCeoName,
  normalizeCeoUsername,
} from "../src/lib/rbac/first-ceo-model";

/**
 * Tạo tài khoản CEO đầu tiên cho database mới (OGS-168 v2, Anna 19/12) — CEO là người duy nhất cấp quyền xem lương, gán vai trò CEO,
 * bật / tắt ô xem lương trên bảng phân quyền; Admin không tự làm được nên DB mới cần 1 CEO để bắt đầu.
 *
 *   OGS_BOOTSTRAP_CEO=1 npx tsx scripts/create-first-ceo.ts
 *   (tuỳ chọn: FIRST_CEO_USERNAME=anna FIRST_CEO_NAME="Anna" — không có thì script hỏi)
 *
 * - Từ chối (thoát mã 1, không ghi gì) khi: thiếu cờ OGS_BOOTSTRAP_CEO=1; DB là production (ogs_os); DB đã có CEO đang hoạt động;
 *   tên đăng nhập đã có người dùng (chạy lại không tạo trùng, không đổi tài khoản có sẵn thành CEO).
 * - Mật khẩu nhập lúc chạy (2 lần, không hiện, không ghi log).
 * - Tài khoản Đang hoạt động, vai trò V6.3 = CEO (gán qua setV63Role → audit_log, người làm = script).
 * Chạy sau phát hành (db push + prisma/sql) hoặc seed RBAC: cần có role v63_ceo. DB: DATABASE_URL từ môi trường / .env.local / .env.
 */

config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

const envRefusal = firstCeoEnvRefusal(process.env);
if (envRefusal) {
  console.error(`❌ create-first-ceo: từ chối — ${envRefusal}.`);
  process.exit(1);
}

async function main() {
  console.log(`DB: ${describeDb(process.env.DATABASE_URL)}`);
  const reader = createLineReader();
  // Tên sai → ném lỗi trước khi mở DB; finally vẫn đóng reader (không treo tiến trình).
  let username: string | null;
  let name: string | null;
  try {
    username = normalizeCeoUsername(process.env[FIRST_CEO_USERNAME_ENV] ?? (await reader.ask("Tên đăng nhập CEO: ")));
    if (!username) throw new Error("tên đăng nhập không hợp lệ (3–50 ký tự: chữ thường không dấu, số, dấu . _ -)");
    name = normalizeCeoName(process.env[FIRST_CEO_NAME_ENV] ?? (await reader.ask("Tên hiển thị CEO: ")));
    if (!name) throw new Error("tên hiển thị không hợp lệ (1–100 ký tự)");
  } catch (err) {
    reader.close();
    throw err;
  }

  const db = new PrismaClient();
  try {
    const [activeCeoCount, taken, v63CeoRole] = await Promise.all([
      db.user.count({
        where: { accountStatus: "ACTIVE", roleAssignments: { some: { role: { key: { in: [...CEO_ROLE_KEYS] } } } } },
      }),
      db.user.findUnique({ where: { username }, select: { id: true } }),
      db.role.findUnique({ where: { key: "v63_ceo" }, select: { id: true } }),
    ]);
    const dbRefusal = firstCeoDbRefusal({ activeCeoCount, usernameTaken: !!taken, hasV63CeoRole: !!v63CeoRole });
    if (dbRefusal) throw new Error(dbRefusal);

    const password = await askPasswordTwice("Mật khẩu CEO: ", testPasswordProblem, reader);
    reader.close();
    const user = await db.user.create({
      data: { username, name, password: await hash(password, 12), role: "OPERATION", accountStatus: "ACTIVE", jobTitle: "CEO" },
      select: { id: true },
    });
    try {
      await setV63Role(db, { actorId: null, userId: user.id, role: "ceo" });
    } catch (err) {
      // Không để lại tài khoản nửa vời (có mà không phải CEO) — chạy lại được.
      await db.user.delete({ where: { id: user.id } });
      throw err;
    }
    console.log(`✅ Đã tạo CEO đầu tiên "${username}" (${name}) — vai trò V6.3 CEO, trạng thái Đang hoạt động.`);
    console.log("   Đăng nhập rồi thêm tài khoản, gán vai trò, cấp quyền xem lương ở trang Users.");
  } finally {
    reader.close();
    await db.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error("❌ create-first-ceo:", err instanceof Error ? err.message : err);
  process.exit(1);
});
