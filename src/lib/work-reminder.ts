import "server-only";
import type { Prisma, WorkItemStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { isReviewUsername } from "@/lib/review-accounts";
import { desiredReminder, isInternalAccount, planReminderSync, type ReminderItemFacts } from "@/lib/work-reminder-model";

// Nhắc hạn trong app (OGS-66) — tạo / hủy dòng work_reminder theo trạng thái hiện tại của việc. Luật: lib/work-reminder-model.ts.
// Gọi TRONG giao dịch của lần sửa việc (updateWorkItem, updateEpic, đổi trạng thái hàng loạt, tạo việc) → đổi hạn / PIC / trạng thái
// thì nhắc cũ hủy + nhắc mới tạo cùng lúc. Gửi: lib/work-item-reminder.ts. Không gửi trùng: unique một phần work_reminder_active_uq
// (bootstrap.sql) + createMany skipDuplicates (2 lượt sửa cùng lúc không sinh 2 dòng).

type Tx = Prisma.TransactionClient;
type Client = Tx | typeof db;

/** Cột cần để quyết định nhắc của 1 việc. */
export const REMINDER_ITEM_SELECT = {
  id: true,
  status: true,
  intake: true,
  assigneeId: true,
  deadline: true,
  deadlineAt: true,
  deliveryDate: true,
  spaceId: true,
  securityLevelId: true,
  workItemType: { select: { name: true } },
} satisfies Prisma.WorkItemSelect;
export type ReminderItemRow = Prisma.WorkItemGetPayload<{ select: typeof REMINDER_ITEM_SELECT }>;

export function reminderFacts(row: ReminderItemRow): ReminderItemFacts {
  return {
    isEpic: row.workItemType?.name === EPIC_TYPE_NAME,
    status: row.status,
    inDelivery: row.intake === "ACCEPTED",
    assigneeId: row.assigneeId,
    deadline: row.deadline,
    deadlineAt: row.deadlineAt,
    deliveryDate: row.deliveryDate,
  };
}

/** `userId` nhận được nhắc của việc: tài khoản nội bộ + xem được việc (thành viên space hoặc ADMIN, và qua security level). */
export async function canReceiveReminder(client: Client, item: Pick<ReminderItemRow, "spaceId" | "securityLevelId">, userId: string): Promise<boolean> {
  const user = await client.user.findUnique({ where: { id: userId }, select: { role: true, locked: true, username: true } });
  if (!user || !isInternalAccount({ role: user.role, locked: user.locked, isReview: isReviewUsername(user.username) })) return false;
  if (user.role !== "ADMIN") {
    if (!item.spaceId) return false;
    const member = await client.spaceMember.findFirst({ where: { spaceId: item.spaceId, userId }, select: { id: true } });
    if (!member) return false;
  }
  if (item.securityLevelId) {
    const allowed = await client.securityLevelMember.findFirst({ where: { securityLevelId: item.securityLevelId, userId }, select: { id: true } });
    if (!allowed) return false;
  }
  return true;
}

/** Nhắc cần có của việc lúc `now` (null = không nhắc) — chỉ hỏi quyền người nhận khi các điều kiện khác đã đủ. */
async function desiredFor(client: Client, row: ReminderItemRow, now: Date) {
  const facts = reminderFacts(row);
  const candidate = desiredReminder(facts, true, now);
  if (!candidate) return null;
  return (await canReceiveReminder(client, row, candidate.recipientId)) ? candidate : null;
}

/** Đồng bộ nhắc hạn của 1 việc: hủy nhắc Chờ gửi lệch, tạo nhắc còn thiếu. Việc không có → bỏ qua. */
export async function syncWorkReminders(client: Client, workItemId: string, now: Date = new Date()): Promise<void> {
  const row = await client.workItem.findUnique({ where: { id: workItemId }, select: REMINDER_ITEM_SELECT });
  if (!row) return;
  const [desired, existing] = await Promise.all([
    desiredFor(client, row, now),
    client.workReminder.findMany({
      where: { workItemId, status: { in: ["PENDING", "SENT"] } },
      select: { id: true, recipientId: true, remindAt: true, status: true },
    }),
  ]);
  const plan = planReminderSync(desired, existing);
  if (plan.cancelIds.length > 0) {
    await client.workReminder.updateMany({
      where: { id: { in: plan.cancelIds }, status: "PENDING" },
      data: { status: "CANCELLED", cancelledAt: now },
    });
  }
  if (plan.create) {
    await client.workReminder.createMany({
      data: [{ workItemId, recipientId: plan.create.recipientId, remindAt: plan.create.remindAt }],
      skipDuplicates: true,
    });
  }
}

/**
 * Như syncWorkReminders cho nhiều việc (đổi trạng thái hàng loạt). Chỉ đụng việc có thể có nhắc (có hạn / mốc bàn giao + PIC, hoặc
 * đang có nhắc Chờ gửi) — danh sách dài không làm giao dịch chậm.
 */
export async function syncWorkRemindersMany(
  client: Client,
  workItemIds: readonly string[],
  opts: { allClosed?: boolean } = {},
  now: Date = new Date(),
): Promise<void> {
  const ids = [...new Set(workItemIds)];
  if (ids.length === 0) return;
  // Cả lô vừa sang Xong / Hủy → chỉ cần hủy mọi nhắc Chờ gửi (1 câu).
  if (opts.allClosed) {
    await client.workReminder.updateMany({ where: { workItemId: { in: ids }, status: "PENDING" }, data: { status: "CANCELLED", cancelledAt: now } });
    return;
  }
  const rows = await client.workItem.findMany({
    where: {
      id: { in: ids },
      OR: [
        { assigneeId: { not: null }, OR: [{ deadline: { not: null } }, { deadlineAt: { not: null } }, { deliveryDate: { not: null } }] },
        { workReminders: { some: { status: "PENDING" } } },
      ],
    },
    select: { id: true },
  });
  for (const row of rows) await syncWorkReminders(client, row.id, now);
}

/** Chạy `fn` trong giao dịch: `client` đã là giao dịch → dùng luôn; là db → mở giao dịch mới. */
export function inTransaction<T>(client: Client, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return "$transaction" in client ? client.$transaction(fn, { timeout: 30_000 }) : fn(client);
}

/** Bản sửa có đụng tới nhắc hạn (hạn, mốc bàn giao, PIC, trạng thái, loại). */
export function patchTouchesReminder(patch: Readonly<Record<string, unknown>>): boolean {
  return ["deadline", "deadlineAt", "deliveryDate", "assigneeId", "status", "typeId"].some((key) => patch[key] !== undefined);
}

/** Trạng thái đã đóng của Prisma (dùng ở truy vấn quét). */
export const CLOSED_PRISMA_STATUSES: WorkItemStatus[] = ["DONE", "CANCELLED"];
