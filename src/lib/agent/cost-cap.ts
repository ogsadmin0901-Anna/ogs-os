import "server-only";
import type { Prisma, PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { createNotifications, type NotificationInput } from "@/lib/notify";
import type { AuthSession } from "@/lib/require-auth";
import { AI_STATES } from "@/lib/agent/pipeline";
import { lockRef, readAiState, readAiStep, resolveTaskRef, userTaskPartsOf } from "@/lib/agent/task-ref";
import { userTaskLabel } from "@/lib/work-item-task-code";
import { applyBotTransition } from "@/lib/agent/tasks";
import { humanUserWhere } from "@/lib/system-users";
import {
  checkCostCaps,
  rateOf,
  USD_VND_RATE_KEY,
  usdToVnd,
  vnMonthOf,
  vnMonthRange,
  type CapAction,
} from "@/lib/agent/control-model";

// OGS-206 — trần chi phí agent (₫). Gọi SAU khi lưu 1 lượt chạy (POST /api/agent/v1/usage — usage.ts): đổi costUsd sang ₫ theo tỷ giá
// hiện tại (system_config "agent.cost.usdVndRate"), so 2 trần của hồ sơ agent (luật thuần: control-model.ts checkCostCaps):
//  - Tổng chi phí của agent trên việc đó ≥ Trần mỗi việc → việc sang "Cần người" (ai:can-nguoi) + bình luận lý do + báo Agent owner.
//    Việc đã ở "Cần người" (hoặc đã Xong) thì không chuyển / báo lại. /pending không giao việc "Cần người" cho bot (pending.ts).
//  - Chi phí tháng (dương lịch, giờ VN) của agent ≥ Trần tháng → bật cờ Dừng + pauseReason MONTHLY_CAP + nhật ký điều khiển + báo owner
//    và CEO (người có datahub.ceo.manage). /pending không trả việc cho bot đã dừng (route pending).
// Lượt đang chạy không bị cắt (OS không điều khiển được bộ chạy) — chặn từ lượt sau. Chưa đặt tỷ giá / trần → không kiểm. Lỗi chỉ ghi log:
// KHÔNG làm hỏng việc lưu mức dùng của bot.

type Db = PrismaClient | Prisma.TransactionClient;

export const CEO_MANAGE_PERMISSION = "datahub.ceo.manage";

/** Tỷ giá USD→₫ hiện tại; null = chưa đặt. */
export async function readUsdVndRate(client: Db = db): Promise<number | null> {
  const row = await client.systemConfig.findUnique({ where: { key: USD_VND_RATE_KEY }, select: { value: true } });
  return rateOf(row?.value);
}

const num = (v: Prisma.Decimal | number | null | undefined) => (v === null || v === undefined ? 0 : Number(v));

/** Tổng costUsd của bot trong tháng "YYYY-MM" (giờ VN). Lượt không có costUsd = 0. */
export async function monthCostUsd(botId: string, month: string, client: Db = db): Promise<number> {
  const { from, to } = vnMonthRange(month);
  const agg = await client.agentUsageRun.aggregate({ where: { userId: botId, createdAt: { gte: from, lt: to } }, _sum: { costUsd: true } });
  return num(agg._sum.costUsd);
}

/** Tổng costUsd của bot trên 1 việc (mọi lượt). */
export async function taskCostUsd(botId: string, taskCode: string, client: Db = db): Promise<number> {
  const agg = await client.agentUsageRun.aggregate({ where: { userId: botId, taskCode }, _sum: { costUsd: true } });
  return num(agg._sum.costUsd);
}

/** Người nhận thông báo "CEO": người thật đang hoạt động có quyền datahub.ceo.manage (qua vai trò hoặc quyền riêng còn hiệu lực). */
export async function ceoUserIds(client: Db = db): Promise<string[]> {
  const rows = await client.user.findMany({
    where: {
      ...humanUserWhere(),
      accountStatus: "ACTIVE",
      OR: [
        { roleAssignments: { some: { role: { rolePermissions: { some: { permission: { key: CEO_MANAGE_PERMISSION } } } } } } },
        { userPermissions: { some: { permission: CEO_MANAGE_PERMISSION, revokedAt: null } } },
      ],
    },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

const vnd = (n: number) => `${n.toLocaleString("vi-VN")} ₫`;
const agentHref = (botId: string) => `/data-hub?tab=agents&bot=${encodeURIComponent(botId)}`;

/** Kiểm trần sau 1 lượt chạy của bot `session.user.id`. Không ném lỗi. */
export async function enforceCostCaps(session: AuthSession, taskCode: string | null): Promise<CapAction[]> {
  const botId = session.user.id;
  try {
    const profile = await db.agentControlProfile.findUnique({
      where: { botUserId: botId },
      select: { costCapPerTaskVnd: true, costCapMonthlyVnd: true, stopped: true, picUserId: true, bot: { select: { name: true } } },
    });
    if (!profile || (profile.costCapPerTaskVnd === null && profile.costCapMonthlyVnd === null)) return [];
    const rate = await readUsdVndRate();
    if (rate === null) return [];
    const month = vnMonthOf(new Date());
    const [taskUsd, monthUsd] = await Promise.all([
      taskCode && profile.costCapPerTaskVnd !== null ? taskCostUsd(botId, taskCode) : Promise.resolve(null),
      profile.costCapMonthlyVnd !== null ? monthCostUsd(botId, month) : Promise.resolve(0),
    ]);
    // "Việc đã Cần người" đọc trong blockTask (có khoá dòng) — ở đây chỉ xét số.
    const actions = checkCostCaps({
      rate,
      taskCostUsd: taskUsd,
      monthCostUsd: monthUsd,
      capPerTaskVnd: profile.costCapPerTaskVnd,
      capMonthlyVnd: profile.costCapMonthlyVnd,
      taskAlreadyBlocked: false,
      agentStopped: profile.stopped,
    });
    const done: CapAction[] = [];
    const agentName = profile.bot.name;
    if (actions.includes("blockTask") && taskCode && profile.costCapPerTaskVnd !== null) {
      const costVnd = usdToVnd(taskUsd, rate) ?? 0;
      if (await blockTask(session, taskCode, { agentName, ownerId: profile.picUserId, costVnd, capVnd: profile.costCapPerTaskVnd })) done.push("blockTask");
    }
    if (actions.includes("pauseAgent") && profile.costCapMonthlyVnd !== null) {
      const costVnd = usdToVnd(monthUsd, rate) ?? 0;
      if (await pauseAgent(botId, { agentName, ownerId: profile.picUserId, costVnd, capVnd: profile.costCapMonthlyVnd, month })) done.push("pauseAgent");
    }
    return done;
  } catch (err) {
    console.error("[agent-cost-cap] kiểm trần lỗi", botId, taskCode, err);
    return [];
  }
}

/** Việc sang "Cần người" (nếu chưa) + bình luận lý do của bot + báo Agent owner. Trả true khi vừa chuyển. */
async function blockTask(
  session: AuthSession,
  code: string,
  facts: { agentName: string; ownerId: string | null; costVnd: number; capVnd: number },
): Promise<boolean> {
  let ref;
  try {
    ref = await resolveTaskRef(session, code);
  } catch {
    return false; // việc không còn / bot không xem được → bỏ qua
  }
  const botId = session.user.id;
  const text = `🤖 OS · Chi phí agent ${facts.agentName} trên việc này đã chạm Trần mỗi việc (${vnd(facts.costVnd)} / ${vnd(facts.capVnd)}) — việc chuyển "Cần người", agent không làm tiếp từ lượt sau. CEO nâng trần hoặc người phụ trách xử lý rồi bình luận "làm tiếp".`;
  const moved = await db.$transaction(async (tx) => {
    await lockRef(tx, ref);
    const current = await readAiState(tx, ref);
    if (current === AI_STATES.NEEDS_HUMAN || current === AI_STATES.DONE) return false;
    const pointer = await readAiStep(tx, ref);
    await applyBotTransition(tx, ref, botId, { from: current, to: AI_STATES.NEEDS_HUMAN, pointer, nextPointer: pointer, skipText: text });
    return true;
  });
  if (!moved) return false;
  if (facts.ownerId) {
    const workItemId = ref.kind === "subtask" ? ref.parentId : ref.id;
    // OGS-331: tiêu đề người đọc → mã TASK (việc con: TASK cha › tên), không khoá KEY-n bot gửi lên.
    const task = await userTaskPartsOf(ref);
    await notifySafe([
      {
        userId: facts.ownerId,
        type: "agent_cost_cap_task",
        title: `Chạm Trần mỗi việc: ${task ? userTaskLabel(task) : "việc"} (${facts.agentName})`.slice(0, 255),
        message: `Chi phí ${vnd(facts.costVnd)} / trần ${vnd(facts.capVnd)}. Việc đã chuyển "Cần người" — agent không làm tiếp việc này từ lượt sau.`,
        link: `/spaces/${ref.spaceId}/work-items/${workItemId}`,
      },
    ]);
  }
  return true;
}

/** Dừng agent vì chạm trần tháng (nếu đang chạy) + nhật ký + báo owner và CEO. Trả true khi vừa dừng. */
async function pauseAgent(
  botId: string,
  facts: { agentName: string; ownerId: string | null; costVnd: number; capVnd: number; month: string },
): Promise<boolean> {
  const reason = `Chạm Trần tháng ${facts.month}: chi phí ${vnd(facts.costVnd)} / trần ${vnd(facts.capVnd)}`;
  const paused = await db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ stopped: boolean; pauseReason: string | null }[]>`
      SELECT "stopped", "pauseReason" FROM "agent_control_profile" WHERE "botUserId" = ${botId} FOR UPDATE`;
    if (!rows[0] || rows[0].stopped) return false;
    await tx.agentControlProfile.update({ where: { botUserId: botId }, data: { stopped: true, pauseReason: "MONTHLY_CAP" } });
    await tx.agentControlLog.create({ data: { botUserId: botId, action: "STOP", actorId: null, reason, detail: "MONTHLY_CAP" } });
    return true;
  });
  if (!paused) return false;
  const recipients = new Set(await ceoUserIds());
  if (facts.ownerId) recipients.add(facts.ownerId);
  await notifySafe(
    [...recipients].map((userId) => ({
      userId,
      type: "agent_cost_cap_month",
      title: `Agent ${facts.agentName} tạm dừng: chạm trần tháng`.slice(0, 255),
      message: `${reason}. Agent không nhận việc mới tới khi CEO nâng Trần tháng hoặc bật lại.`,
      link: agentHref(botId),
    })),
  );
  return true;
}

async function notifySafe(inputs: NotificationInput[]): Promise<void> {
  try {
    if (inputs.length) await createNotifications(inputs);
  } catch (err) {
    console.error("[agent-cost-cap] gửi thông báo lỗi", err);
  }
}

/** Tự chạy lại agent đang dừng vì trần tháng (CEO vừa nâng trần — actions/data-hub-agents.ts gọi trong transaction đã khoá dòng). */
export async function autoResumeLog(tx: Prisma.TransactionClient, botId: string, actorId: string, capVnd: number, costVnd: number): Promise<void> {
  await tx.agentControlLog.create({
    data: { botUserId: botId, action: "RESUME", actorId, reason: `CEO nâng Trần tháng lên ${vnd(capVnd)} (chi phí tháng ${vnd(costVnd)}) — tự chạy lại`, detail: "MONTHLY_CAP" },
  });
}
