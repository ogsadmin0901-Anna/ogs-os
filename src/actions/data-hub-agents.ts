"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertId } from "@/lib/ids";
import { AGENT_WHERE } from "@/lib/agent/agent-where";
import { humanUserWhere } from "@/lib/system-users";
import { parseInput } from "@/lib/validations/goal";
import {
  agentProfileSchema,
  applyControlCommand,
  changedProfileFields,
  controlFlagsOf,
  REASON_MAX,
  type ControlCommand,
} from "@/lib/agent/control-model";
import { dt } from "@/lib/data-hub/data-hub-i18n";
import { requireAgentControlManage } from "@/lib/data-hub/data-hub-access";

// Data Hub → Agent Control (OGS-83 · 07.3): sửa hồ sơ vận hành, Dừng / Chạy lại, bật / tắt Chỉ đọc. Chỉ quyền datahub.agent.manage
// (CEO / Admin) — kiểm ở server, không chỉ ẩn nút; bot / MCP bị chặn hẳn (data-hub-access.ts + os-actions-model.ts). Mỗi thao tác ghi
// 1 dòng nhật ký điều khiển CÙNG giao dịch. Cờ có hiệu lực ngay ở lượt gọi API kế tiếp của bot (lib/agent/api.ts, tasks.ts, /pending).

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
    const pic = await db.user.count({ where: { id: data.picUserId, ...humanUserWhere() } });
    if (!pic) throw new ActionError("PIC phải là người dùng trong Ogs OS");
  }
  const changed = await db.$transaction(async (tx) => {
    const before = await tx.agentControlProfile.findUnique({
      where: { botUserId: bot.id },
      select: { goal: true, scope: true, dataAllowed: true, approvalNeeded: true, picUserId: true, schedule: true, stopCondition: true },
    });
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
    const rows = await tx.$queryRaw<{ stopped: boolean; readOnly: boolean }[]>`
      SELECT "stopped", "readOnly" FROM "agent_control_profile" WHERE "botUserId" = ${bot.id} FOR UPDATE`;
    const result = applyControlCommand(controlFlagsOf(rows[0]), cmd);
    if (!result.ok) throw new ActionError(result.error);
    await tx.agentControlProfile.update({
      where: { botUserId: bot.id },
      data: { stopped: result.next.stopped, readOnly: result.next.readOnly, updatedById: session.user.id },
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
