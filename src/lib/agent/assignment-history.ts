import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { AssignmentRow } from "@/lib/agent/assignment-chain";
import { isDevRole, pickAssignedBy } from "@/lib/agent/direct-work-model";
import type { TaskRef } from "@/lib/agent/task-ref-model";

// Đọc lịch sử đổi người làm của 1 việc (task_activity | subtask_activity field "assigneeId") + đánh dấu bot Dev — để "ai đã giao"
// lần theo được qua các lần bot Dev nhận thay (luật thuần: assignment-chain.ts).

type Client = Prisma.TransactionClient | typeof db;

/** Trần số dòng lịch sử đổi người làm đọc mỗi việc (đủ cho vài lần giao lại / nhận thay). */
export const ASSIGNMENT_HISTORY_LIMIT = 50;

const BOT_MARK = { select: { id: true }, take: 1 } as const;
const ROW_SELECT = {
  oldValue: true,
  newValue: true,
  userId: true,
  user: { select: { username: true, name: true, agentTokens: BOT_MARK } },
} as const;

type RawRow = { oldValue: string | null; newValue: string | null; userId: string; user: { username: string; name: string; agentTokens: unknown[] } };

/** Id các tài khoản trong `ids` là bot (có token) và hồ sơ vai mới nhất là dev. */
export async function devBotIdsAmong(client: Client, ids: Iterable<string>): Promise<Set<string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Set();
  const users = await client.user.findMany({
    where: { id: { in: unique }, agentTokens: { some: {} } },
    select: { id: true, agentRoleProfiles: { orderBy: { reportedAt: "desc" }, take: 1, select: { role: true } } },
  });
  return new Set(users.filter((u) => isDevRole(u.agentRoleProfiles[0]?.role)).map((u) => u.id));
}

/** Bot `userId` là Agent Dev (có token, hồ sơ vai mới nhất là dev). */
export async function isDevBot(client: Client, userId: string): Promise<boolean> {
  return (await devBotIdsAmong(client, [userId])).has(userId);
}

/** Lịch sử đổi người làm của việc, mới → cũ (tối đa ASSIGNMENT_HISTORY_LIMIT dòng) + tập bot Dev xuất hiện trong đó. */
export async function loadAssignmentHistory(
  client: Client,
  ref: Pick<TaskRef, "kind" | "id">,
): Promise<{ rows: AssignmentRow[]; devBotIds: Set<string> }> {
  const args = { orderBy: { createdAt: "desc" }, take: ASSIGNMENT_HISTORY_LIMIT, select: ROW_SELECT } as const;
  const raw: RawRow[] =
    ref.kind === "subtask"
      ? await client.subtaskActivity.findMany({ where: { subtaskId: ref.id, field: "assigneeId" }, ...args })
      : await client.taskActivity.findMany({ where: { workItemId: ref.id, field: "assigneeId" }, ...args });
  const rows = raw.map((r) => ({
    oldValue: r.oldValue,
    newValue: r.newValue,
    userId: r.userId,
    user: { username: r.user.username, name: r.user.name, isBot: r.user.agentTokens.length > 0 },
  }));
  // Chỉ bot mới có thể là bot Dev: người ghi là bot + người làm cũ của các dòng đó.
  const candidates = rows.filter((r) => r.user.isBot).flatMap((r) => [r.userId, ...(r.oldValue ? [r.oldValue] : [])]);
  return { rows, devBotIds: await devBotIdsAmong(client, candidates) };
}

/**
 * `assignedBy` ở GET /tasks/KEY-12: người THẬT gần nhất giao việc cho người làm hiện tại; bot Dev nhận thay → người đã giao cho bot
 * Dev trước. Không có → null (bộ chạy giao lại người tạo).
 */
export async function assignedByOfRef(
  ref: Pick<TaskRef, "kind" | "id">,
  assigneeId: string | null,
): Promise<{ username: string; name: string } | null> {
  if (!assigneeId) return null;
  const { rows, devBotIds } = await loadAssignmentHistory(db, ref);
  return pickAssignedBy(rows, assigneeId, devBotIds);
}
