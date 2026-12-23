"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertId } from "@/lib/ids";
import { AGENT_WHERE } from "@/lib/agent/agent-where";
import { parseInput } from "@/lib/validations/goal";
import {
  agentProfileSchema,
  applyControlCommand,
  changedProfileFields,
  controlFlagsOf,
  OWNER_NOT_HUMAN_MESSAGE,
  OWNER_REMOVE_RUNNING_MESSAGE,
  ownerRemovalBlocked,
  parseCostCap,
  parseMonth,
  parsePauseReason,
  parseUsdVndRate,
  REASON_MAX,
  shouldAutoResume,
  USD_VND_RATE_KEY,
  usdToVnd,
  vnMonthOf,
  type ControlCommand,
} from "@/lib/agent/control-model";
import { autoResumeLog, monthCostUsd, readUsdVndRate } from "@/lib/agent/cost-cap";
import { dt } from "@/lib/data-hub/data-hub-i18n";
import { requireAgentControlManage, requireDataHubCeo, requireDataHubView } from "@/lib/data-hub/data-hub-access";
import { activeOwnerWhere, loadAgentCostLog } from "@/lib/data-hub/agent-control-queries";
import type { AgentCostLogView } from "@/lib/data-hub/data-hub-types";

// Data Hub → Agent Control (OGS-83 · 07.3): sửa hồ sơ vận hành, Dừng / Chạy lại, bật / tắt Chỉ đọc. Chỉ quyền datahub.agent.manage
// (CEO / Admin) — kiểm ở server, không chỉ ẩn nút; bot / MCP bị chặn hẳn (data-hub-access.ts + os-actions-model.ts). Mỗi thao tác ghi
// 1 dòng nhật ký điều khiển CÙNG giao dịch. Cờ có hiệu lực ngay ở lượt gọi API kế tiếp của bot (lib/agent/api.ts, tasks.ts, /pending).
// OGS-206: Agent owner (= picUserId) phải là người thật đang hoạt động; Chạy lại chỉ khi đã có owner; bỏ owner khi agent đang chạy → từ
// chối. Trần mỗi việc / Trần tháng (₫) + tỷ giá USD→₫: CHỈ CEO (datahub.ceo.manage). Nhật ký chi phí: người xem được Hệ thống.

const PAGE = "/data-hub";

async function loadBot(botId: unknown) {
  const id = assertId(botId, "Mã agent");
  const bot = await db.user.findFirst({ where: { AND: [{ id }, AGENT_WHERE] }, select: { id: true, name: true } });
  if (!bot) throw new ActionError("Agent không tồn tại");
  return bot;
}

export async function saveAgentProfile(botId: string, input: unknown): Promise<{ changed: boolean }> {
  const { session } = await requireAgentControlManage();
  const bot = await loadBot(botId);
  const data = parseInput(agentProfileSchema, input);
  if (data.picUserId) {
    const owner = await db.user.count({ where: { id: data.picUserId, ...activeOwnerWhere() } });
    if (!owner) throw new ActionError(OWNER_NOT_HUMAN_MESSAGE);
  }
  const changed = await db.$transaction(async (tx) => {
    // Khoá dòng hồ sơ: đọc cờ Dừng + owner cũ cùng lúc với lệnh Chạy lại của người khác.
    await tx.$queryRaw`SELECT 1 FROM "agent_control_profile" WHERE "botUserId" = ${bot.id} FOR UPDATE`;
    const before = await tx.agentControlProfile.findUnique({
      where: { botUserId: bot.id },
      select: { goal: true, scope: true, dataAllowed: true, approvalNeeded: true, picUserId: true, schedule: true, stopCondition: true, stopped: true },
    });
    if (ownerRemovalBlocked(before, data.picUserId)) throw new ActionError(OWNER_REMOVE_RUNNING_MESSAGE);
    const fields = changedProfileFields(before, data);
    if (before && fields.length === 0) return [];
    await tx.agentControlProfile.upsert({
      where: { botUserId: bot.id },
      create: { botUserId: bot.id, ...data, updatedById: session.user.id },
      update: { ...data, updatedById: session.user.id },
    });
    await tx.agentControlLog.create({
      data: {
        botUserId: bot.id,
        action: "PROFILE",
        actorId: session.user.id,
        detail: fields.length ? `Đổi: ${fields.map((f) => dt(`ag.f.${f}`)).join(", ")}` : "Tạo hồ sơ",
      },
    });
    return fields.length ? fields : ["created"];
  });
  revalidatePath(PAGE);
  return { changed: changed.length > 0 };
}

/** Dừng / Chạy lại (bắt buộc lý do) hoặc bật / tắt Chỉ đọc. Khoá dòng hồ sơ → 2 người bấm cùng lúc không ghi trùng. */
export async function controlAgent(botId: string, command: unknown): Promise<{ stopped: boolean; readOnly: boolean }> {
  const { session } = await requireAgentControlManage();
  const bot = await loadBot(botId);
  const cmd = parseCommand(command);
  const next = await db.$transaction(async (tx) => {
    await tx.agentControlProfile.upsert({
      where: { botUserId: bot.id },
      create: { botUserId: bot.id, updatedById: session.user.id },
      update: {},
    });
    const rows = await tx.$queryRaw<{ stopped: boolean; readOnly: boolean; picUserId: string | null }[]>`
      SELECT "stopped", "readOnly", "picUserId" FROM "agent_control_profile" WHERE "botUserId" = ${bot.id} FOR UPDATE`;
    // OGS-206: Chạy lại cần Agent owner là người thật đang hoạt động (owner bị khoá / thành bot sau khi chọn → coi như chưa có).
    const ownerId = rows[0]?.picUserId ?? null;
    const hasOwner = ownerId ? (await tx.user.count({ where: { id: ownerId, ...activeOwnerWhere() } })) > 0 : false;
    const result = applyControlCommand(controlFlagsOf(rows[0]), cmd, { hasOwner });
    if (!result.ok) throw new ActionError(result.error);
    const pauseReason = cmd.kind === "STOP" ? "MANUAL" : cmd.kind === "RESUME" ? null : undefined;
    await tx.agentControlProfile.update({
      where: { botUserId: bot.id },
      data: { stopped: result.next.stopped, readOnly: result.next.readOnly, updatedById: session.user.id, ...(pauseReason !== undefined && { pauseReason }) },
    });
    await tx.agentControlLog.create({
      data: { botUserId: bot.id, action: result.action, actorId: session.user.id, reason: result.reason },
    });
    return result.next;
  });
  revalidatePath(PAGE);
  return next;
}

function parseCommand(raw: unknown): ControlCommand {
  if (typeof raw !== "object" || raw === null) throw new ActionError("Lệnh điều khiển không hợp lệ");
  const r = raw as Record<string, unknown>;
  const reason = typeof r.reason === "string" ? r.reason.slice(0, REASON_MAX * 2) : "";
  if (r.kind === "STOP" || r.kind === "RESUME") return { kind: r.kind, reason };
  if (r.kind === "READONLY" && typeof r.on === "boolean") return { kind: "READONLY", on: r.on, reason };
  throw new ActionError("Lệnh điều khiển không hợp lệ");
}

// ---------- OGS-206: trần chi phí + tỷ giá (chỉ CEO) ----------

/**
 * Lưu Trần mỗi việc + Trần tháng (₫, rỗng = chưa đặt). Agent đang tạm dừng vì trần tháng mà trần mới > chi phí tháng hiện tại → tự chạy
 * lại (cùng giao dịch, ghi nhật ký). Chỉ CEO.
 */
export async function saveAgentCostCaps(botId: string, input: unknown): Promise<{ changed: boolean; resumed: boolean }> {
  const { session } = await requireDataHubCeo();
  const bot = await loadBot(botId);
  const raw = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const perTask = parseCostCap(raw.perTask);
  const monthly = parseCostCap(raw.monthly);
  if (!perTask.ok) throw new ActionError(perTask.error);
  if (!monthly.ok) throw new ActionError(monthly.error);
  const [rate, monthUsd] = await Promise.all([readUsdVndRate(), monthCostUsd(bot.id, vnMonthOf(new Date()))]);
  const monthVnd = usdToVnd(monthUsd, rate);
  const result = await db.$transaction(async (tx) => {
    await tx.agentControlProfile.upsert({ where: { botUserId: bot.id }, create: { botUserId: bot.id, updatedById: session.user.id }, update: {} });
    const rows = await tx.$queryRaw<{ stopped: boolean; pauseReason: string | null; costCapPerTaskVnd: number | null; costCapMonthlyVnd: number | null }[]>`
      SELECT "stopped", "pauseReason", "costCapPerTaskVnd", "costCapMonthlyVnd" FROM "agent_control_profile" WHERE "botUserId" = ${bot.id} FOR UPDATE`;
    const cur = rows[0];
    const changedFields = [
      ...(cur.costCapPerTaskVnd !== perTask.value ? ["Trần mỗi việc"] : []),
      ...(cur.costCapMonthlyVnd !== monthly.value ? ["Trần tháng"] : []),
    ];
    if (changedFields.length === 0) return { changed: false, resumed: false };
    const resumed = shouldAutoResume({ stopped: cur.stopped, pauseReason: parsePauseReason(cur.pauseReason), newCapMonthlyVnd: monthly.value, monthCostVnd: monthVnd });
    await tx.agentControlProfile.update({
      where: { botUserId: bot.id },
      data: {
        costCapPerTaskVnd: perTask.value,
        costCapMonthlyVnd: monthly.value,
        updatedById: session.user.id,
        ...(resumed && { stopped: false, pauseReason: null }),
      },
    });
    await tx.agentControlLog.create({ data: { botUserId: bot.id, action: "PROFILE", actorId: session.user.id, detail: `Đổi: ${changedFields.join(", ")}` } });
    if (resumed && monthly.value !== null) await autoResumeLog(tx, bot.id, session.user.id, monthly.value, monthVnd ?? 0);
    return { changed: true, resumed };
  });
  revalidatePath(PAGE);
  return result;
}

/** Lưu tỷ giá USD→₫ (số dương). Chỉ CEO. */
export async function saveUsdVndRate(input: unknown): Promise<{ rate: string }> {
  const { session } = await requireDataHubCeo();
  const parsed = parseUsdVndRate(typeof input === "object" && input !== null ? (input as Record<string, unknown>).rate : input);
  if (!parsed.ok) throw new ActionError(parsed.error);
  await db.systemConfig.upsert({
    where: { key: USD_VND_RATE_KEY },
    create: { key: USD_VND_RATE_KEY, value: parsed.value, updatedById: session.user.id },
    update: { value: parsed.value, updatedById: session.user.id },
  });
  revalidatePath(PAGE);
  return { rate: parsed.value };
}

/** Nhật ký chi phí 1 agent: lượt chạy trong tháng "YYYY-MM" (giờ VN), mới nhất trước, 50 dòng / trang. Người xem được Hệ thống. */
export async function getAgentCostLog(botId: string, month: string, page: number): Promise<AgentCostLogView> {
  const { session } = await requireDataHubView();
  const bot = await loadBot(botId);
  const m = parseMonth(month) ?? vnMonthOf(new Date());
  const p = Number.isSafeInteger(page) && page > 0 ? page : 1;
  return loadAgentCostLog(session, bot.id, m, p);
}
