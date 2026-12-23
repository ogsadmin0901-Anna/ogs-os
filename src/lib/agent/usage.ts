import "server-only";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { AgentApiError } from "@/lib/agent/api";
import { parseUsageReport, UsageInputError, type UsageReport } from "@/lib/agent/usage-model";
import { enforceCostCaps } from "@/lib/agent/cost-cap";

// Mức dùng của agent (docs/superpowers/specs/2026-11-12-agent-usage-design.md): lưu lượt chạy Claude bộ chạy báo (POST /usage) + đếm
// request theo ngày (usage-counter.ts). Kiểm body (chặt): usage-model.ts. Xem: actions/agent-usage.ts.

function parseReport(body: unknown): UsageReport {
  try {
    return parseUsageReport(body);
  } catch (err) {
    if (err instanceof UsageInputError) throw new AgentApiError(400, err.message);
    throw err;
  }
}

/** POST /api/agent/v1/usage — 1 lượt chạy Claude của bot gọi (userId = bot của token). */
export async function saveUsageRun(session: AuthSession, body: unknown): Promise<{ ok: true }> {
  const { promptParts, ...report } = parseReport(body);
  // Không gửi promptParts → không đụng cột (để trống = NULL).
  await db.agentUsageRun.create({ data: { userId: session.user.id, ...report, ...(promptParts && { promptParts }) }, select: { id: true } });
  // OGS-206: so chi phí với Trần mỗi việc / Trần tháng của agent (lỗi chỉ ghi log — không làm hỏng việc lưu mức dùng).
  await enforceCostCaps(session, report.taskCode ?? null);
  return { ok: true };
}
