import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { AgentApiError } from "@/lib/agent/api";
import {
  parseRoleProfileReport,
  roleLockError,
  ROLE_PROFILE_LIMITS,
  RoleProfileInputError,
  type RoleProfileReport,
} from "@/lib/agent/role-profile-model";

// Hồ sơ vai (tab Training → "Hồ sơ vai") — POST /api/agent/v1/me/profile. Người gọi luôn là BOT (token agent, agentRoute không nhận
// `for=`): bộ chạy arena-agent báo khung vai trò + cấu hình đang dùng lúc khởi động và mỗi ROLE_PROFILE_REPORT_HOURS giờ.
// Mỗi bản chạy (bot + AGENT_NAME) 1 dòng — báo lại thì ghi đè toàn bộ + reportedAt = lúc nhận. OS chỉ lưu để người xem;
// khung vai trò sửa trong repo arena-agent. Kiểm body (chặt, chặn token / khoá): role-profile-model.ts.

function parseReport(body: unknown): RoleProfileReport {
  try {
    return parseRoleProfileReport(body);
  } catch (err) {
    if (err instanceof RoleProfileInputError) throw new AgentApiError(400, err.message);
    throw err;
  }
}

/** Lưu (upsert theo bot + agentName) hồ sơ vai bộ chạy vừa báo. */
export async function saveRoleProfile(session: AuthSession, body: unknown): Promise<{ id: string; reportedAt: string }> {
  const report = parseReport(body);
  const { maxTurns, maxBudgetUsd, runTimeoutMin, dailyBudgetUsd } = report.limits;
  const fields = {
    role: report.role,
    promptMd: report.promptMd,
    model: report.model,
    effort: report.effort,
    tools: report.tools,
    browser: report.browser,
    limits: { maxTurns, maxBudgetUsd, runTimeoutMin, dailyBudgetUsd } satisfies Prisma.InputJsonObject,
    knowledgeSource: report.knowledgeSource,
    runnerVersion: report.runnerVersion,
    promptVersion: report.promptVersion,
    reportedAt: new Date(),
  };
  const userId = session.user.id;
  const key = { userId_agentName: { userId, agentName: report.agentName } };
  // Kiểm vai + ghi trong 1 giao dịch, khoá theo bot: 2 lần báo cùng lúc (bot mới chưa có hồ sơ) không chốt được 2 vai khác nhau.
  const row = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`agent-role-profile:${userId}`}))`;
    const existing = await tx.agentRoleProfile.findMany({ where: { userId }, select: { agentName: true, role: true } });
    const lockError = roleLockError(existing.map((p) => p.role), report.role);
    if (lockError) throw new AgentApiError(403, lockError);
    const known = existing.some((p) => p.agentName === report.agentName);
    if (!known && existing.length >= ROLE_PROFILE_LIMITS.instancesPerBot) {
      throw new AgentApiError(400, `Bot này đã có ${ROLE_PROFILE_LIMITS.instancesPerBot} bản chạy — xoá bớt hồ sơ cũ trước khi thêm AGENT_NAME mới`);
    }
    return tx.agentRoleProfile.upsert({
      where: key,
      create: { userId, agentName: report.agentName, ...fields },
      update: fields,
      select: { id: true, reportedAt: true },
    });
  });
  return { id: row.id, reportedAt: row.reportedAt.toISOString() };
}
