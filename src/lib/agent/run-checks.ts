import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { AuthzSession } from "@/lib/authz";
import { AgentApiError } from "@/lib/agent/api";
import { editableRef, lockRef, logActivity, readAiState, resolveTaskRef } from "@/lib/agent/task-ref";
import type { TaskRef } from "@/lib/agent/task-ref-model";
import {
  CHECK_FIELDS,
  NO_CHECKS,
  RUN_CHECKS_SELECT,
  activityText,
  parseBotChecksBody,
  pickRunChecks,
  planBotChecks,
  type CheckKey,
  type RunChecks,
} from "@/lib/agent/run-checks-model";

// Bỏ qua Agent UI/UX / Agent Tester từng việc — phần đọc / ghi DB (luật thuần: run-checks-model.ts). Work item và subtask cùng 4 cột.

type Tx = Prisma.TransactionClient;

/** 4 cột của việc (work_item | subtask). Không thấy dòng → như chưa chọn. */
export async function readRunChecks(tx: Tx | typeof db, ref: TaskRef): Promise<RunChecks> {
  const row =
    ref.kind === "subtask"
      ? await tx.subtask.findUnique({ where: { id: ref.id }, select: RUN_CHECKS_SELECT })
      : await tx.workItem.findUnique({ where: { id: ref.id }, select: RUN_CHECKS_SELECT });
  return row ? pickRunChecks(row) : NO_CHECKS;
}

/** Ghi 4 cột (người gọi đã kiểm quyền + khoá dòng). */
export async function writeRunChecks(tx: Tx, ref: TaskRef, next: RunChecks): Promise<void> {
  if (ref.kind === "subtask") await tx.subtask.update({ where: { id: ref.id }, data: next, select: { id: true } });
  else await tx.workItem.update({ where: { id: ref.id }, data: next, select: { id: true } });
}

/** Field lịch sử việc của từng ô (task_activity | subtask_activity) — nhãn hiện: work-item-activity.tsx. */
export const CHECK_ACTIVITY_FIELD: Record<CheckKey, string> = { uiux: CHECK_FIELDS.uiux.value, tester: CHECK_FIELDS.tester.value };

export interface BotChecksResult extends RunChecks {
  /** Ô người đã chọn trên panel — bot gửi lên nhưng không đổi. */
  ignored: CheckKey[];
}

/**
 * PUT /tasks/KEY-12/checks (bot). Cùng cách tìm việc + quyền như /state (resolveTaskRef + editableRef). Từng ô độc lập
 * (planBotChecks): ô người đã chọn → `ignored`; có ô bị từ chối (tắt ô đã bật / bật khi đã qua vòng kiểm) → 409, không ghi gì.
 * Có đổi → ghi cột + 1 dòng lịch sử mỗi ô (kèm lý do).
 */
export async function setChecksForAgent(session: AuthzSession, code: string, body: Record<string, unknown>): Promise<BotChecksResult> {
  const parsed = parseBotChecksBody(body);
  if (!parsed.ok) throw new AgentApiError(400, parsed.error);
  const found = await resolveTaskRef(session, code);
  const { spaceId } = await editableRef(session, found);
  const ref: TaskRef = { ...found, spaceId };
  const botId = session.user.id;

  return db.$transaction(async (tx) => {
    await lockRef(tx, ref);
    const [current, aiState] = await Promise.all([readRunChecks(tx, ref), readAiState(tx, ref)]);
    const plan = planBotChecks(current, parsed.value, aiState);
    if (plan.denied.length > 0) {
      throw new AgentApiError(409, plan.denied.map((d) => `${CHECK_FIELDS[d.key].label}: ${d.reason}`).join("; "));
    }
    if (plan.changes.length > 0) {
      await writeRunChecks(tx, ref, plan.next);
      for (const c of plan.changes) {
        await logActivity(tx, ref, botId, CHECK_ACTIVITY_FIELD[c.key], activityText(c.from, false), activityText(c.to, false, parsed.value.reason));
      }
    }
    return { ...plan.next, ignored: plan.ignored };
  });
}
