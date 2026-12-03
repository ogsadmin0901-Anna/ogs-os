import { config } from "dotenv";
import { PrismaClient, type UserRole } from "@prisma/client";
import { hash } from "bcryptjs";
import { randomBytes } from "node:crypto";
import { describeDb } from "../prisma/db-guard";
import { generateAgentToken } from "../src/lib/agent/token-format";
import { AI_STATE_LIST, AI_STATE_META } from "../src/lib/agent/pipeline";

/**
 * Quản lý "bot" AI (PM-AI / DEV-AI / Agent PO…) gọi /api/agent/v1 — docs/agent-pipeline/README.md. Bot là 1 User role SYSTEM + token Bearer (chỉ lưu SHA-256).
 *   npx tsx scripts/agent-token.ts create --username pm-ai --name "PM-AI" --spaces EXEC,CRM [--role member] [--days 90] [--auto-approve] [--can-plan]
 *   npx tsx scripts/agent-token.ts rotate --username pm-ai [--days 90] [--auto-approve] [--can-plan]
 *       # token mới (giữ cờ auto-approve / can-plan của token trước), thu hồi token cũ của bot đó
 *   npx tsx scripts/agent-token.ts list
 *   npx tsx scripts/agent-token.ts revoke --prefix qmsa_AbCd                  # thu hồi theo tiền tố (xem `list`)
 *   npx tsx scripts/agent-token.ts labels --spaces EXEC,CRM                   # tạo sẵn các nhãn ai:* (có màu) trong space
 *   npx tsx scripts/agent-token.ts sql --username ai-quyen --name "AI của Quyên" --spaces EXEC [--role manager] [--days 90] [--auto-approve] [--can-plan]
 *       # KHÔNG đụng DB: in ra câu SQL tạo bot + token để TỰ CHẠY trong công cụ DB (khi không có DATABASE_URL prod trên máy),
 *       # và in token thật 1 lần. Nhãn ai:* sẽ tự được tạo lần đầu bot đổi trạng thái task.
 * --auto-approve: bot được tự chốt spec (ai:dang-phan-tich → ai:spec-san-sang) khi đã hỏi xong người đưa ra US, không cần người
 *   bình luận "DUYỆT SPEC". Không có cờ = vẫn phải có người duyệt.
 * --can-plan: bot được lên plan cho dự án nó làm PIC (Agent PO) — tạo / sửa Epic + US của dự án qua POST / PATCH /tasks mà không cần
 *   vai trò ADMIN, khi plan chưa duyệt. Không có cờ = như cũ (chỉ bot ADMIN tạo / sửa task).
 * Token thật chỉ in 1 LẦN lúc tạo — lưu vào biến môi trường QMS_AGENT_TOKEN của máy chạy AI, KHÔNG commit.
 * DB lấy từ DATABASE_URL (.env.local → .env.production → .env); script in ra DB đang dùng. Chỉ ghi bảng agent_token + 1 user bot +
 * SpaceMember của bot + nhãn ai:* — không xoá dữ liệu nghiệp vụ.
 * `create` mặc định cho bot vai trò "member" trong các space (sửa / xoá CHỈ việc của mình, bình luận được) — đủ cho AI; muốn bot
 * sửa mô tả task do người khác tạo thì đổi vai trò của bot trong QMS (Cài đặt space → Thành viên) hoặc dùng --role manager.
 */

config({ path: ".env.local", quiet: true });
config({ path: ".env.production", quiet: true });
config({ path: ".env", quiet: true });

const prisma = new PrismaClient();

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function requireArg(name: string): string {
  const v = arg(name);
  if (!v) {
    console.error(`❌ Thiếu --${name}`);
    process.exit(1);
  }
  return v;
}

function expiry(): Date | null {
  const days = arg("days");
  if (!days) return null;
  const n = Number(days);
  if (!Number.isInteger(n) || n < 1 || n > 3650) {
    console.error("❌ --days phải là số nguyên 1–3650");
    process.exit(1);
  }
  return new Date(Date.now() + n * 86_400_000);
}

async function spacesByKeys(keys: string[]) {
  const spaces = await prisma.space.findMany({ where: { key: { in: keys.map((k) => k.trim().toUpperCase()) } }, select: { id: true, key: true } });
  const missing = keys.filter((k) => !spaces.some((s) => s.key === k.trim().toUpperCase()));
  if (missing.length > 0) {
    console.error(`❌ Không có space: ${missing.join(", ")}`);
    process.exit(1);
  }
  return spaces;
}

async function ensureLabels(spaceId: string) {
  for (const state of AI_STATE_LIST) {
    await prisma.label.upsert({
      where: { spaceId_name: { spaceId, name: state } },
      create: { spaceId, name: state, color: AI_STATE_META[state].color },
      update: {},
    });
  }
}

/** Cờ quyền của token từ dòng lệnh (create / rotate / sql). */
function tokenFlags() {
  return { autoApproveSpec: process.argv.includes("--auto-approve"), canPlan: process.argv.includes("--can-plan") };
}

function printToken(username: string, token: string) {
  console.log(`\n✅ Token của bot '${username}' (chỉ hiện 1 lần — lưu ngay):\n\n   ${token}\n`);
  console.log("   Trên máy chạy AI:  export QMS_AGENT_TOKEN='<token trên>'  và  export QMS_BASE_URL='https://<địa chỉ QMS>'");
}

async function create() {
  const username = requireArg("username");
  const name = requireArg("name");
  const roleKey = arg("role") ?? "member";
  const spaces = await spacesByKeys(requireArg("spaces").split(","));
  if (await prisma.user.findUnique({ where: { username }, select: { id: true } })) {
    console.error(`❌ Đã có user '${username}'. Dùng \`rotate --username ${username}\` để cấp token mới.`);
    process.exit(1);
  }
  // Mật khẩu ngẫu nhiên không ai biết → bot chỉ vào được bằng token, không đăng nhập web được.
  const user = await prisma.user.create({
    data: { name, username, password: await hash(randomBytes(24).toString("base64url"), 12), role: "SYSTEM" satisfies UserRole },
  });
  for (const space of spaces) {
    const role = await prisma.spaceRole.findUnique({ where: { spaceId_key: { spaceId: space.id, key: roleKey } }, select: { id: true } });
    if (!role) {
      console.error(`⚠️  Space ${space.key} không có vai trò '${roleKey}' — bỏ qua space này.`);
      continue;
    }
    await prisma.spaceMember.create({ data: { spaceId: space.id, userId: user.id, role: "MEMBER", spaceRoleId: role.id } });
    await ensureLabels(space.id);
  }
  const { token, tokenHash, prefix } = generateAgentToken();
  await prisma.agentToken.create({ data: { name, tokenHash, prefix, userId: user.id, expiresAt: expiry(), ...tokenFlags() } });
  printToken(username, token);
}

async function rotate() {
  const username = requireArg("username");
  const user = await prisma.user.findUnique({ where: { username }, select: { id: true, name: true } });
  if (!user) {
    console.error(`❌ Không có user '${username}'`);
    process.exit(1);
  }
  const { token, tokenHash, prefix } = generateAgentToken();
  const previous = await prisma.agentToken.findFirst({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, select: { autoApproveSpec: true, canPlan: true } });
  const flags = tokenFlags();
  // Cờ của token trước được giữ; thêm cờ trên dòng lệnh để bật thêm. Gỡ cờ: sửa cột autoApproveSpec / canPlan của agent_token trong DB.
  const autoApproveSpec = flags.autoApproveSpec || (previous?.autoApproveSpec ?? false);
  const canPlan = flags.canPlan || (previous?.canPlan ?? false);
  await prisma.$transaction([
    prisma.agentToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
    prisma.agentToken.create({ data: { name: user.name, tokenHash, prefix, userId: user.id, expiresAt: expiry(), autoApproveSpec, canPlan } }),
  ]);
  printToken(username, token);
}

async function list() {
  const rows = await prisma.agentToken.findMany({ orderBy: { createdAt: "desc" }, select: { prefix: true, autoApproveSpec: true, canPlan: true, name: true, createdAt: true, expiresAt: true, revokedAt: true, lastUsedAt: true, user: { select: { username: true } } } });
  if (rows.length === 0) console.log("(chưa có token nào)");
  for (const r of rows) {
    const auto = (r.autoApproveSpec ? " tự-chốt-spec" : "") + (r.canPlan ? " lên-plan" : "");
    const state = r.revokedAt ? "ĐÃ THU HỒI" : r.expiresAt && r.expiresAt < new Date() ? "HẾT HẠN" : "đang dùng";
    console.log(`${r.prefix}…  ${r.user.username.padEnd(14)} ${state.padEnd(11)} tạo ${r.createdAt.toISOString().slice(0, 10)}  dùng gần nhất ${r.lastUsedAt?.toISOString().slice(0, 16) ?? "chưa"}${auto}`);
  }
}

async function revoke() {
  const prefix = requireArg("prefix");
  const res = await prisma.agentToken.updateMany({ where: { prefix, revokedAt: null }, data: { revokedAt: new Date() } });
  console.log(res.count > 0 ? `✅ Đã thu hồi ${res.count} token` : "Không có token nào khớp (hoặc đã thu hồi)");
}

async function labels() {
  const spaces = await spacesByKeys(requireArg("spaces").split(","));
  for (const space of spaces) await ensureLabels(space.id);
  console.log(`✅ Đã tạo sẵn ${AI_STATE_LIST.length} nhãn ai:* cho ${spaces.map((s) => s.key).join(", ")}`);
}

/** Chuỗi SQL an toàn: nháy đơn nhân đôi. Chỉ dùng cho giá trị đã kiểm khuôn ở trên. */
const q = (v: string) => `'${v.replace(/'/g, "''")}'`;
/** Id ngẫu nhiên 24 ký tự [a-z0-9] — cùng độ dài cuid2 (cột VarChar(30)). */
const randomId = () => "c" + [...randomBytes(23)].map((b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");

async function sql() {
  const username = requireArg("username");
  const name = requireArg("name");
  const roleKey = arg("role") ?? "member";
  const keys = requireArg("spaces").split(",").map((k) => k.trim().toUpperCase()).filter(Boolean);
  if (!/^[A-Za-z0-9._-]{1,50}$/.test(username)) throw new Error("--username chỉ gồm chữ, số, . _ - (≤ 50 ký tự)");
  if (name.length > 100) throw new Error("--name tối đa 100 ký tự");
  if (!/^[a-z0-9-]{1,50}$/.test(roleKey)) throw new Error("--role không hợp lệ (vd member, manager)");
  if (keys.length === 0 || keys.some((k) => !/^[A-Z][A-Z0-9]{0,9}$/.test(k))) throw new Error("--spaces là mã space, vd EXEC,QMSDEV");
  const exp = expiry();
  const userId = randomId();
  const passwordHash = await hash(randomBytes(24).toString("base64url"), 12);
  const { token, tokenHash, prefix } = generateAgentToken();
  const flags = tokenFlags();

  const lines = [
    `-- Tạo bot ${username} + token (sinh bởi scripts/agent-token.ts sql). Chạy MỘT LẦN trên DB đã có bảng agent_token + cột canPlan (SQL 2026-11-09a).`,
    "BEGIN;",
    "",
    `DO $$ BEGIN`,
    `  IF EXISTS (SELECT 1 FROM "user" WHERE "username" = ${q(username)}) THEN RAISE EXCEPTION 'Đã có user ${username.replace(/'/g, "''")} — dùng username khác.'; END IF;`,
    `END $$;`,
    "",
    `-- Bot = 1 user role SYSTEM, mật khẩu ngẫu nhiên không ai biết (không đăng nhập web được, chỉ dùng token).`,
    `INSERT INTO "user" ("id", "name", "username", "password", "role", "createdAt", "updatedAt")`,
    `VALUES (${q(userId)}, ${q(name)}, ${q(username)}, ${q(passwordHash)}, 'SYSTEM', now(), now());`,
    "",
    `-- Thành viên các space, vai trò '${roleKey}'.`,
    ...keys.map(
      (key) =>
        `INSERT INTO "space_member" ("id", "role", "spaceId", "userId", "spaceRoleId")
` +
        `SELECT ${q(randomId())}, 'MEMBER', s."id", ${q(userId)}, r."id" FROM "space" s JOIN "space_role" r ON r."spaceId" = s."id" AND r."key" = ${q(roleKey)} WHERE s."key" = ${q(key)};`,
    ),
    "",
    `DO $$ BEGIN`,
    `  IF (SELECT count(*) FROM "space_member" WHERE "userId" = ${q(userId)}) <> ${keys.length} THEN`,
    `    RAISE EXCEPTION 'Không thấy đủ space ${keys.join(", ")} hoặc space thiếu vai trò ${roleKey} — kiểm tra lại mã space.';`,
    `  END IF;`,
    `END $$;`,
    "",
    `INSERT INTO "agent_token" ("id", "name", "tokenHash", "prefix", "autoApproveSpec", "canPlan", "userId", "expiresAt")`,
    `VALUES (${q(randomId())}, ${q(name)}, ${q(tokenHash)}, ${q(prefix)}, ${flags.autoApproveSpec}, ${flags.canPlan}, ${q(userId)}, ${exp ? q(exp.toISOString()) : "NULL"});`,
    "",
    "COMMIT;",
  ];
  console.log("\n────────── SQL (copy vào công cụ DB) ──────────\n");
  console.log(lines.join("\n"));
  console.log("\n────────────────────────────────────────────────");
  console.log("SQL trên KHÔNG chứa token thật (chỉ SHA-256) — gửi cho người chạy DB được.");
  printToken(username, token);
  console.log("   Token chỉ dùng được SAU KHI câu SQL trên đã chạy thành công.");
}

async function main() {
  const command = process.argv[2];
  if (command !== "sql") console.log(`DB: ${describeDb(process.env.DATABASE_URL)}`);
  const run = { create, rotate, list, revoke, labels, sql }[command as "create"];
  if (!run) {
    console.error("Lệnh: create | rotate | list | revoke | labels | sql (xem đầu file scripts/agent-token.ts)");
    process.exit(1);
  }
  await run();
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
