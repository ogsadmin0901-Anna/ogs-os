import { config } from "dotenv";
import { createInterface } from "node:readline";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { describeDb } from "../prisma/db-guard";
import { createTeam, setTeam, setV63Role } from "../src/lib/rbac/v63-admin";
import {
  testPasswordProblem,
  V63_TEST_ACCOUNTS,
  V63_TEST_DEPARTMENT,
  V63_TEST_TEAM,
  v63TestAccountsRefusal,
} from "../src/lib/rbac/v63-test-accounts-model";

/**
 * 5 tài khoản test tách quyền V6.3 (OGS-166 AC8): v63.ceo, v63.mgr, v63.staff, v63.fin, v63.ppl (1 vai trò V6.3 mỗi tài khoản, không
 * gán vai trò cũ nào) + 1 team "Team Commercial (test V6.3)" (manager = v63.mgr, v63.mgr + v63.staff thuộc team) + dữ liệu giả: 1 phòng
 * ban giả và hồ sơ nhân viên cho 5 tài khoản. Đổi vai trò / team đi qua hàm máy chủ chung → audit_log có dòng (người làm = script).
 *
 *   OGS_TEST_ENV=1 npx tsx scripts/create-v63-test-accounts.ts
 *
 * - Mật khẩu (dùng chung cho 5 tài khoản) nhập lúc chạy, gõ 2 lần, không hiện trên màn hình, không ghi log, không nằm trong code.
 * - Từ chối khi thiếu cờ OGS_TEST_ENV=1 hoặc DB là DB production (ogs_os).
 * - Chạy lại: không tạo trùng (tìm theo tên đăng nhập / tên team / tên phòng) — đặt lại mật khẩu, vai trò, team như trên, mở khoá.
 * DB: DATABASE_URL từ môi trường / .env.local / .env — in tên DB (không kèm mật khẩu DB) trước khi ghi.
 */

config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

const refusal = v63TestAccountsRefusal(process.env);
if (refusal) {
  console.error(`❌ create-v63-test-accounts: từ chối — ${refusal}.`);
  process.exit(1);
}

/** Đọc 1 dòng không hiện ký tự (terminal); stdin không phải terminal (dẫn ống) → đọc dòng kế tiếp. */
function readSecret(prompt: string, lines: AsyncIterator<string> | null): Promise<string> {
  if (lines) return lines.next().then((r) => (r.done ? "" : r.value));
  return new Promise((resolve) => {
    process.stdout.write(prompt);
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          stdin.setRawMode(false);
          process.stdout.write("\n");
          process.exit(130);
        }
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

async function askPassword(): Promise<string> {
  const piped = !process.stdin.isTTY;
  const lines = piped ? createInterface({ input: process.stdin })[Symbol.asyncIterator]() : null;
  const password = await readSecret("Mật khẩu cho 5 tài khoản test: ", lines);
  const confirm = await readSecret("Nhập lại mật khẩu: ", lines);
  const problem = testPasswordProblem(password, confirm);
  if (problem) {
    console.error(`❌ ${problem}.`);
    process.exit(1);
  }
  return password;
}

async function main() {
  console.log(`DB: ${describeDb(process.env.DATABASE_URL)}`);
  const password = await askPassword();
  const passwordHash = await hash(password, 12);
  const db = new PrismaClient();
  try {
    // Tài khoản: tìm theo tên đăng nhập → chạy lại không trùng.
    const ids = new Map<string, string>();
    for (const account of V63_TEST_ACCOUNTS) {
      const user = await db.user.upsert({
        where: { username: account.username },
        create: { username: account.username, name: account.name, password: passwordHash, role: "DEV", jobTitle: "Tài khoản test V6.3" },
        update: { name: account.name, password: passwordHash, locked: false },
        select: { id: true, role: true },
      });
      if (user.role === "SYSTEM") throw new Error(`${account.username} đang là tài khoản hệ thống — đổi tên đăng nhập test trong script`);
      ids.set(account.username, user.id);
      await setV63Role(db, { actorId: null, userId: user.id, role: account.role });
    }

    // Team: tìm theo tên (chưa lưu trữ); manager = v63.mgr; mgr + staff thuộc team.
    const managerId = ids.get(V63_TEST_TEAM.managerUsername)!;
    const existingTeam = await db.team.findFirst({ where: { name: V63_TEST_TEAM.name, archivedAt: null }, select: { id: true, managerId: true } });
    const teamId = existingTeam?.id ?? (await createTeam(db, { actorId: null, name: V63_TEST_TEAM.name, managerId })).id;
    if (existingTeam && existingTeam.managerId !== managerId) await db.team.update({ where: { id: teamId }, data: { managerId } });
    for (const username of V63_TEST_TEAM.memberUsernames) await setTeam(db, { actorId: null, userId: ids.get(username)!, teamId });

    // Dữ liệu giả: 1 phòng ban + hồ sơ nhân viên (đã có hồ sơ gắn tài khoản → giữ nguyên).
    const department =
      (await db.hrDepartment.findFirst({ where: { name: V63_TEST_DEPARTMENT }, select: { id: true } })) ??
      (await db.hrDepartment.create({ data: { name: V63_TEST_DEPARTMENT }, select: { id: true } }));
    for (const account of V63_TEST_ACCOUNTS) {
      const userId = ids.get(account.username)!;
      const has = await db.employee.findUnique({ where: { userId }, select: { id: true } });
      if (!has) await db.employee.create({ data: { fullName: account.name, userId, departmentId: department.id, status: "ACTIVE" } });
    }

    console.log("✅ Đã tạo / cập nhật 5 tài khoản test V6.3:");
    for (const a of V63_TEST_ACCOUNTS) console.log(`   ${a.username.padEnd(10)} → vai trò ${a.role}`);
    console.log(`   Team "${V63_TEST_TEAM.name}": manager ${V63_TEST_TEAM.managerUsername}, thành viên ${V63_TEST_TEAM.memberUsernames.join(", ")}.`);
    console.log("   Muốn xem danh sách khách: thêm các tài khoản vào space Clients (CRM) ở Cài đặt space.");
  } finally {
    await db.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error("❌", err instanceof Error ? err.message : err);
  process.exit(1);
});
