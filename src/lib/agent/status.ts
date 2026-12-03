import "server-only";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { AgentApiError } from "@/lib/agent/api";
import { parseStatusReport, StatusInputError, type StatusReport } from "@/lib/agent/status-model";

// Trạng thái trực tiếp của bản chạy agent (docs/superpowers/specs/2026-11-17-agent-live-board-design.md): bộ chạy báo khi nhận việc,
// đổi bước, xong, nghỉ, chờ, lỗi + nhịp 60 giây. 1 dòng / bot + agentName (upsert), updatedAt = giờ server. Kiểm body: status-model.ts.
// Xem: actions/agent-live.ts (màn /agents/live).

function parseReport(body: unknown): StatusReport {
  try {
    return parseStatusReport(body);
  } catch (err) {
    if (err instanceof StatusInputError) throw new AgentApiError(400, err.message);
    throw err;
  }
}

/** POST /api/agent/v1/status — trạng thái hiện tại của 1 bản chạy (userId = bot của token). */
export async function saveAgentStatus(session: AuthSession, body: unknown): Promise<{ ok: true }> {
  const report = parseReport(body);
  const now = new Date();
  const { agentName, ...fields } = report;
  await db.agentStatus.upsert({
    where: { userId_agentName: { userId: session.user.id, agentName } },
    create: { userId: session.user.id, agentName, ...fields, updatedAt: now },
    update: { ...fields, updatedAt: now },
    select: { id: true },
  });
  return { ok: true };
}
