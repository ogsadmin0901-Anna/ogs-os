import "server-only";
import { db } from "@/lib/db";
import { ActionError, isActionError } from "@/lib/action-error";
import type { AuthSession } from "@/lib/require-auth";
import { taskCode } from "@/lib/crm/customer-work-model";
import {
  claimIdempotencyKey,
  finishTaskCore,
  isUniqueViolation,
  planTaskCore,
  writeTaskCore,
  type CreatedTask,
  type TaskCorePlan,
  type TaskCorePlanOptions,
  type TaskCoreWritten,
} from "@/lib/tasks/create-task-core";
import { TASK_AREA_MSG, isFreshIdempotency, normalizeIdempotencyKey, type WorkAreaValue, type WorkWorkspaceValue } from "@/lib/tasks/task-area-model";
import { BULK_ASSIGN_MAX, TASK_BATCH_MSG, batchAssigneeIds, batchBlockedMessage, type BatchBlocked } from "@/lib/tasks/task-batch-model";

// OGS-370 — Giao đồng loạt (Create Studio V3 · US4): 1 lần nhập → N việc cùng 1 đợt (task_batch), mỗi người nhận là PIC việc của mình.
//  - Mỗi việc đi qua ĐỦ kiểm tra của hàm tạo lõi (planTaskCore — quyền Không gian, space, người được giao, Riêng tư…). Một người không đủ
//    quyền → cả đợt dừng, không ghi gì, báo rõ người bị chặn.
//  - Ghi cả đợt trong 1 giao dịch: dòng đợt + N việc (cột batch_id) + khoá chống trùng trỏ tới đợt (idempotency_key.batch_id). Lưu lại cùng
//    khoá trong 24 giờ → trả về đúng đợt + các việc cũ, không tạo thêm.
//  - Sau giao dịch: thông báo "được giao" theo từng việc (mỗi người 1 việc → 1 thông báo); luật space "item_created" không báo lặp 1 người.
// Luật thuần: task-batch-model.ts. Server-only, KHÔNG "use server".

export interface CreatedTaskBatch {
  /** null = chọn 1 người → 1 việc thường, không có đợt. */
  batchId: string | null;
  tasks: (CreatedTask & { assigneeId: string | null })[];
  /** true = gửi lại cùng khoá chống trùng → đợt đã tạo trước đó. */
  reused: boolean;
}

/** Số việc lập kế hoạch song song (mỗi việc vài truy vấn chỉ đọc). */
const PLAN_CONCURRENCY = 5;
/** Giao dịch ghi tối đa 50 việc (mỗi việc: số TASK, nhắc hạn, mặc định loại…). */
const BATCH_TX = { timeout: 120_000, maxWait: 15_000 } as const;

/** Đợt đã tạo bằng (người, khoá) trong 24 giờ; không có → null. */
export async function findIdempotentBatch(userId: string, key: string): Promise<CreatedTaskBatch | null> {
  const row = await db.idempotencyKey.findUnique({
    where: { userId_key: { userId, key } },
    select: {
      createdAt: true,
      batch: {
        select: {
          id: true,
          items: {
            select: { id: true, taskCode: true, taskNumber: true, spaceId: true, area: true, workspace: true, assigneeId: true, space: { select: { key: true } } },
            orderBy: { taskNumber: "asc" },
          },
        },
      },
    },
  });
  if (!row?.batch || !isFreshIdempotency(row.createdAt, new Date())) return null;
  return {
    batchId: row.batch.id,
    reused: true,
    tasks: row.batch.items.map((item) => ({
      id: item.id,
      code: item.taskCode ?? taskCode(item.space?.key, item.taskNumber),
      spaceId: item.spaceId ?? "",
      area: (item.area ?? "INTERNAL") as WorkAreaValue,
      workspace: (item.workspace ?? "business") as WorkWorkspaceValue,
      assigneeId: item.assigneeId,
      reused: true,
    })),
  };
}

const isBusinessError = (err: unknown) => err instanceof ActionError || isActionError(err);

/**
 * Kế hoạch từng việc (mỗi người nhận 1 việc, PIC = người đó; có nhắc thì nhắc chính PIC). Người bị chặn gom lại → 1 câu báo.
 */
async function planBatch(
  session: AuthSession,
  base: Record<string, unknown>,
  assigneeIds: readonly string[],
  opts: Pick<TaskCorePlanOptions, "requireBrand" | "createdVia">,
): Promise<TaskCorePlan[]> {
  const reminding = !!base.remindAt || (!!base.remindBefore && base.remindBefore !== "none");
  const plans: TaskCorePlan[] = [];
  const failed: { id: string; reason: string }[] = [];
  // Việc đầu lập riêng: bước kiểm có thể bổ sung loại "Epic" cho space (Epic chung của dự án) — không chạy song song lần đầu.
  for (let i = 0; i < assigneeIds.length; i = i === 0 ? 1 : i + PLAN_CONCURRENCY) {
    const chunk = assigneeIds.slice(i, i === 0 ? 1 : i + PLAN_CONCURRENCY);
    const results = await Promise.allSettled(
      chunk.map((assigneeId) =>
        planTaskCore(session, { ...base, assigneeId, collaboratorIds: undefined, remindUserIds: reminding ? [assigneeId] : undefined }, opts),
      ),
    );
    results.forEach((r, j) => {
      if (r.status === "fulfilled") plans.push(r.value);
      else if (isBusinessError(r.reason)) failed.push({ id: chunk[j], reason: (r.reason as Error).message });
      else throw r.reason;
    });
  }
  if (failed.length > 0) {
    const users = await db.user.findMany({ where: { id: { in: failed.map((f) => f.id) } }, select: { id: true, name: true } });
    const nameOf = new Map(users.map((u) => [u.id, u.name ?? u.id]));
    const blocked: BatchBlocked[] = failed.map((f) => ({ name: nameOf.get(f.id) ?? f.id, reason: f.reason }));
    throw new ActionError(batchBlockedMessage(blocked, assigneeIds.length));
  }
  return plans;
}

/**
 * Tạo đợt giao đồng loạt. `base` = dữ liệu 1 việc như createTaskCore (không có assigneeId / collaboratorIds / remindUserIds); `assigneeIds`
 * = người nhận (1–50). Chọn 1 người → 1 việc thường (không tạo đợt). Có khoá chống trùng → lưu lại trả đúng đợt cũ.
 */
export async function createTaskBatchCore(
  session: AuthSession,
  base: Record<string, unknown>,
  assigneeIds: readonly string[],
  opts: { idempotencyKey?: unknown } & Pick<TaskCorePlanOptions, "requireBrand" | "createdVia"> = {},
): Promise<CreatedTaskBatch> {
  const key = normalizeIdempotencyKey(opts.idempotencyKey);
  if (key === "invalid") throw new ActionError(TASK_AREA_MSG.idempotencyInvalid);
  const ids = batchAssigneeIds(assigneeIds);
  if (ids.length === 0) throw new ActionError(TASK_BATCH_MSG.noAssignee);
  if (ids.length > BULK_ASSIGN_MAX) throw new ActionError(TASK_BATCH_MSG.tooMany);
  const userId = session.user.id;
  if (key) {
    const prior = await findIdempotentBatch(userId, key);
    if (prior) return prior;
  }
  const plans = await planBatch(session, base, ids, { requireBrand: opts.requireBrand, createdVia: opts.createdVia });
  const spaceId = plans[0].work.spaceId;
  let written: { batchId: string; items: TaskCoreWritten[] };
  try {
    written = await db.$transaction(async (tx) => {
      if (key) await claimIdempotencyKey(tx, userId, key);
      const batch = await tx.taskBatch.create({ data: { spaceId, createdById: userId, taskCount: plans.length }, select: { id: true } });
      const items: TaskCoreWritten[] = [];
      for (const plan of plans) {
        items.push(await writeTaskCore(tx, { ...plan, work: { ...plan.work, data: { ...plan.work.data, batchId: batch.id } } }));
      }
      if (key) await tx.idempotencyKey.update({ where: { userId_key: { userId, key } }, data: { batchId: batch.id } });
      return { batchId: batch.id, items };
    }, BATCH_TX);
  } catch (err) {
    if (key && isUniqueViolation(err)) {
      const prior = await findIdempotentBatch(userId, key);
      if (prior) return prior;
    }
    throw err;
  }
  // Luật space "item_created": 1 người chỉ nhận 1 lần cho cả đợt.
  const ruleNotified = new Set<string>();
  const tasks: CreatedTaskBatch["tasks"] = [];
  for (let i = 0; i < plans.length; i++) {
    const created = await finishTaskCore(plans[i], written.items[i], { ruleNotified });
    tasks.push({ ...created, assigneeId: written.items[i].assigneeId });
  }
  return { batchId: written.batchId, tasks, reused: false };
}
