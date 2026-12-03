import { config } from "dotenv";
import { PrismaClient, type Prisma, type WorkItemStatus } from "@prisma/client";
import { hash } from "bcryptjs";
import { randomBytes } from "node:crypto";
import { describeDb } from "../prisma/db-guard";
import { REVIEW_USERNAMES } from "../src/lib/review-accounts";
import { MEMBER_ROLE_KEY, OWNER_ROLE_KEY } from "../src/lib/space-permissions";
import { builtInRoleSeeds } from "../src/lib/space-role-legacy";

/**
 * Tài khoản DUYỆT APP cho Apple App Review / Google Play (src/lib/review-accounts.ts) + dữ liệu mẫu để người duyệt thấy app chạy:
 *   - "appreview" (đăng nhập app) và "appreview.team" (người cùng nhóm, để có tin nhắn / việc giao qua lại);
 *   - space "Arena Demo" (key DEMO) chỉ 2 tài khoản này là thành viên, vài công việc, 2 lịch, 1 nhóm chat RIÊNG TƯ có tin nhắn.
 * User.role = SYSTEM: không nhận vai trò hệ thống nào, kể cả khi đồng bộ phân quyền chạy lại (src/lib/rbac/sync.ts bỏ qua SYSTEM) → web
 * không mở được menu có phân quyền. KHÔNG gửi thông báo / đẩy cho ai (ghi thẳng Prisma).
 *
 *   npx tsx scripts/create-review-account.ts            # tạo (đã có thì giữ nguyên, chỉ báo lại)
 *   npx tsx scripts/create-review-account.ts --rotate   # đặt mật khẩu mới cho "appreview" (in ra 1 lần)
 *   npx tsx scripts/create-review-account.ts --reseed   # space demo bị xoá → tạo lại space + việc + lịch (giữ tài khoản, mật khẩu, chat)
 *
 * DB: DATABASE_URL từ .env.local / .env.production (như scripts/agent-token.ts) — in tên DB trước khi ghi.
 */

config({ path: ".env.local", quiet: true });
config({ path: ".env.production", quiet: true });
config({ path: ".env", quiet: true });

const [REVIEWER, TEAMMATE] = REVIEW_USERNAMES;
const SPACE = { key: "DEMO", name: "Arena Demo", description: "Dữ liệu mẫu cho Apple / Google duyệt app Ogs OS — không xoá." };
const CHANNEL_NAME = "Nhóm Arena Demo";
const VN_OFFSET_MS = 7 * 3_600_000;

const db = new PrismaClient();

type Tx = Prisma.TransactionClient;

/** Mật khẩu ngẫu nhiên dễ gõ (không ký tự dễ nhầm), có chữ hoa / thường / số. */
function newPassword(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(14);
  const body = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  return `Arena-${body.slice(0, 7)}-${body.slice(7)}`;
}

/** 0h ngày (lệch `days` so với hôm nay, giờ VN) — cột @db.Date. */
function vnDate(days: number): Date {
  const now = new Date(Date.now() + VN_OFFSET_MS);
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days));
}

/** Thời điểm `hour`:`minute` giờ VN của ngày lệch `days`. */
function vnTime(days: number, hour: number, minute = 0): Date {
  return new Date(vnDate(days).getTime() + (hour * 60 + minute) * 60_000 - VN_OFFSET_MS);
}

async function upsertUser(tx: Tx, username: string, name: string, password: string | null) {
  const existing = await tx.user.findUnique({ where: { username }, select: { id: true } });
  if (existing) {
    await tx.user.update({
      where: { id: existing.id },
      data: { role: "SYSTEM", ...(password ? { password: await hash(password, 12), locked: false } : {}) },
    });
    return { id: existing.id, created: false };
  }
  const user = await tx.user.create({
    data: { username, name, password: await hash(password ?? newPassword(), 12), role: "SYSTEM", jobTitle: "Tài khoản duyệt app" },
    select: { id: true },
  });
  return { id: user.id, created: true };
}

async function createSpace(tx: Tx, reviewerId: string, teammateId: string) {
  const taken = await tx.space.findUnique({ where: { key: SPACE.key }, select: { id: true } });
  if (taken) throw new Error(`Key space "${SPACE.key}" đã có (không phải space demo) — đổi SPACE.key trong script.`);
  const space = await tx.space.create({ data: { ...SPACE, type: "SCRUM" }, select: { id: true, type: true } });
  // Như ensureSpaceRoles (src/lib/space-roles.ts — server-only, không import được từ script).
  const seeds = builtInRoleSeeds(space.type);
  await tx.spaceRole.createMany({
    data: seeds.map((seed) => ({ spaceId: space.id, key: seed.key, name: seed.name, builtIn: true, permissions: seed.permissions, sortOrder: seed.sortOrder })),
  });
  const roles = await tx.spaceRole.findMany({ where: { spaceId: space.id }, select: { id: true, key: true } });
  const roleId = (key: string) => roles.find((role) => role.key === key)?.id ?? null;
  await tx.spaceMember.createMany({
    data: [
      { spaceId: space.id, userId: teammateId, role: "OWNER", spaceRoleId: roleId(OWNER_ROLE_KEY) },
      { spaceId: space.id, userId: reviewerId, role: "MEMBER", spaceRoleId: roleId(MEMBER_ROLE_KEY) },
    ],
  });
  // Import muộn: src/lib/epic-type.ts tạo Prisma client lúc nạp file — phải sau khi dotenv đã đặt DATABASE_URL.
  const { EPIC_TYPE_DEFAULTS } = await import("../src/lib/epic-type");
  await tx.workItemType.createMany({
    data: [
      { ...EPIC_TYPE_DEFAULTS, sortOrder: 0, spaceId: space.id },
      { name: "Story", icon: "📖", color: "#22c55e", sortOrder: 1, spaceId: space.id },
      { name: "Task", icon: "☑", color: "#3b82f6", sortOrder: 2, spaceId: space.id },
      { name: "Bug", icon: "🐛", color: "#ef4444", sortOrder: 3, spaceId: space.id },
    ],
  });
  const task = await tx.workItemType.findFirstOrThrow({ where: { spaceId: space.id, name: "Task" }, select: { id: true } });
  return { spaceId: space.id, taskTypeId: task.id };
}

const ITEMS: { title: string; status: WorkItemStatus; deadline: number; description: string }[] = [
  { title: "Chuẩn bị bàn cho giải đấu cuối tuần", status: "IN_PROGRESS", deadline: 3, description: "Lau bàn, thay nỉ bàn 2 và 3, kiểm tra bi và cơ." },
  { title: "Kiểm tra đèn khu bàn số 5", status: "TODO", deadline: 5, description: "Đèn bàn 5 bị nhấp nháy, cần thay bóng." },
  { title: "Gửi lịch trực tuần tới cho nhóm", status: "TODO", deadline: 1, description: "Lịch trực ca sáng / chiều / tối." },
  { title: "Cập nhật bảng giá giờ chơi", status: "DONE", deadline: -2, description: "Đã cập nhật bảng giá mới tại quầy." },
];

async function createWorkItems(tx: Tx, spaceId: string, taskTypeId: string, reviewerId: string, teammateId: string) {
  await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`task-number:${spaceId}`}))`;
  const order = await tx.workItem.aggregate({ _max: { backlogOrder: true } });
  let backlogOrder = order._max.backlogOrder ?? 0;
  const ids: string[] = [];
  for (const [i, item] of ITEMS.entries()) {
    backlogOrder += 1;
    const row = await tx.workItem.create({
      data: {
        title: item.title,
        description: `<p>${item.description}</p>`,
        status: item.status,
        deadline: vnDate(item.deadline),
        spaceId,
        typeId: taskTypeId,
        taskNumber: i + 1,
        backlogOrder,
        reporterId: teammateId,
        assigneeId: reviewerId,
        ...(item.status === "DONE" ? { resolvedAt: new Date() } : {}),
      },
      select: { id: true },
    });
    ids.push(row.id);
  }
  return ids;
}

async function createCalendar(tx: Tx, spaceId: string, reviewerId: string, teammateId: string, firstItemId: string) {
  await tx.timeBlock.create({
    data: { userId: reviewerId, createdById: teammateId, spaceId, title: "Họp nhóm đầu tuần", startAt: vnTime(1, 9), endAt: vnTime(1, 9, 30) },
  });
  await tx.timeBlock.create({
    data: {
      userId: reviewerId,
      createdById: reviewerId,
      spaceId,
      workItemId: firstItemId,
      title: "Chuẩn bị bàn cho giải đấu cuối tuần",
      startAt: vnTime(2, 14),
      endAt: vnTime(2, 16),
    },
  });
}

async function createChat(tx: Tx, reviewerId: string, teammateId: string) {
  const channel = await tx.chatChannel.create({
    data: {
      name: CHANNEL_NAME,
      description: "Nhóm chat mẫu của Arena Demo.",
      type: "PRIVATE",
      createdById: teammateId,
      members: { createMany: { data: [{ userId: teammateId }, { userId: reviewerId, lastRead: new Date(0) }] } },
    },
    select: { id: true },
  });
  const base = Date.now() - 3 * 3_600_000;
  const messages: [string, string][] = [
    [teammateId, "Chào bạn 👋 Đây là nhóm chat mẫu của Arena Demo."],
    [teammateId, "Lịch họp đầu tuần đã có trong mục Lịch nhé."],
    [reviewerId, "Ok, mình đang chuẩn bị bàn cho giải cuối tuần."],
    [teammateId, "Cập nhật tiến độ việc đó giúp mình khi xong nha 🙏"],
  ];
  for (const [i, [authorId, content]] of messages.entries()) {
    await tx.chatMessage.create({ data: { channelId: channel.id, authorId, content, createdAt: new Date(base + i * 20 * 60_000) } });
  }
}

/** Tài khoản còn mà space demo bị xoá (kéo theo việc + lịch): tạo lại, giữ nguyên tài khoản / mật khẩu / nhóm chat. */
async function reseedSpace(): Promise<void> {
  const users = await db.user.findMany({ where: { username: { in: [REVIEWER, TEAMMATE] } }, select: { id: true, username: true } });
  const reviewer = users.find((user) => user.username === REVIEWER);
  const teammate = users.find((user) => user.username === TEAMMATE);
  if (!reviewer || !teammate) throw new Error(`Chưa có tài khoản "${REVIEWER}" / "${TEAMMATE}" — chạy script không kèm cờ để tạo.`);
  const space = await db.space.findUnique({ where: { key: SPACE.key }, select: { id: true } });
  if (space) {
    console.log(`✔ Space "${SPACE.name}" (${SPACE.key}) vẫn còn — không cần tạo lại.`);
    return;
  }
  await db.$transaction(
    async (tx) => {
      const { spaceId, taskTypeId } = await createSpace(tx, reviewer.id, teammate.id);
      const [firstItemId] = await createWorkItems(tx, spaceId, taskTypeId, reviewer.id, teammate.id);
      await createCalendar(tx, spaceId, reviewer.id, teammate.id, firstItemId);
    },
    { timeout: 60_000, maxWait: 15_000 },
  );
  console.log(`✔ Đã tạo lại space "${SPACE.name}" (${SPACE.key}) + việc + lịch mẫu.`);
}

async function main(): Promise<void> {
  const rotate = process.argv.includes("--rotate");
  console.log(`▶ ${describeDb(process.env.DATABASE_URL)}`);

  if (process.argv.includes("--reseed")) {
    await reseedSpace();
    return;
  }

  const existing = await db.user.findUnique({ where: { username: REVIEWER }, select: { id: true } });
  if (existing && !rotate) {
    console.log(`✔ Đã có tài khoản "${REVIEWER}" — giữ nguyên. Cần mật khẩu mới: chạy lại với --rotate.`);
    return;
  }

  const password = newPassword();
  await db.$transaction(
    async (tx) => {
      const reviewer = await upsertUser(tx, REVIEWER, "App Review", password);
      const teammate = await upsertUser(tx, TEAMMATE, "Arena Demo", null);
      if (!reviewer.created) return; // --rotate: chỉ đổi mật khẩu
      const { spaceId, taskTypeId } = await createSpace(tx, reviewer.id, teammate.id);
      const [firstItemId] = await createWorkItems(tx, spaceId, taskTypeId, reviewer.id, teammate.id);
      await createCalendar(tx, spaceId, reviewer.id, teammate.id, firstItemId);
      await createChat(tx, reviewer.id, teammate.id);
    },
    { timeout: 60_000, maxWait: 15_000 },
  );

  console.log(existing ? "✔ Đã đặt mật khẩu mới." : `✔ Đã tạo tài khoản + space "${SPACE.name}" (${SPACE.key}) + việc, lịch, nhóm chat mẫu.`);
  console.log(`  Username: ${REVIEWER}`);
  console.log(`  Password: ${password}`);
}

main()
  .catch((err: unknown) => {
    console.error("❌", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
