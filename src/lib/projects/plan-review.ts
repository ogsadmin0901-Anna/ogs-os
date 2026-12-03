import "server-only";
import { db } from "@/lib/db";
import { currentAgentUserId } from "@/lib/agent/context";
import { canChangeProjectOwner, canChangeProjectPlanner, canReviewProjectPlan } from "./plan-review-rule";
import { isSystemAdmin, type AuthzSession } from "@/lib/authz";

// Ai bấm được Duyệt plan / Yêu cầu sửa trên trang dự án (docs/agent-pipeline/README.md — "Dự án do agent lên plan"). Dùng chung
// getProjectDetail (cờ canReview cho nút) và src/actions/project-plan.ts (kiểm lại phía server).

/**
 * Người duyệt plan: PIC dự án hoặc admin hệ thống (canReviewProjectPlan), và là người thật — không chạy trong route agent, không có
 * token agent nào (kể cả token đã thu hồi). Bot không bao giờ duyệt được, kể cả bot PIC / ADMIN.
 */
export async function isPlanReviewer(session: AuthzSession, project: { ownerId: string | null }): Promise<boolean> {
  const userId = session.user.id;
  const isBot = await isAgentCaller(session);
  return canReviewProjectPlan({ userId, isSystemAdmin: isSystemAdmin(session), isBot, ownerId: project.ownerId });
}

/** Người gọi là bot: chạy trong route agent, hoặc tài khoản có token agent (kể cả đã thu hồi). */
export async function isAgentCaller(session: AuthzSession): Promise<boolean> {
  return currentAgentUserId() !== undefined || (await db.agentToken.count({ where: { userId: session.user.id } })) > 0;
}

/** Người gọi đổi được PIC của dự án không (canChangeProjectOwner) — chặn editor tự đặt mình làm PIC rồi tự duyệt plan. */
export async function canChangeOwner(
  session: AuthzSession,
  project: { ownerId: string | null; planStatus: string | null; plannerId: string | null },
): Promise<boolean> {
  return canChangeProjectOwner({
    userId: session.user.id,
    isSystemAdmin: isSystemAdmin(session),
    isBot: await isAgentCaller(session),
    ...project,
  });
}

/** Đổi / gỡ Agent lên plan đã có (canChangeProjectPlanner). */
export async function canChangePlanner(
  session: AuthzSession,
  project: { ownerId: string | null; plannerId: string | null },
  nextPlannerId: string | null | undefined,
): Promise<boolean> {
  return canChangeProjectPlanner({
    userId: session.user.id,
    isSystemAdmin: isSystemAdmin(session),
    isBot: await isAgentCaller(session),
    ownerId: project.ownerId,
    plannerId: project.plannerId,
    nextPlannerId,
  });
}
