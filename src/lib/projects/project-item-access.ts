import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { currentAgentUserId } from "@/lib/agent/context";
import { projectItemIdsIn } from "@/lib/projects/project-participation";

// Việc thuộc dự án mà người gọi là PIC / người tạo / người tham gia (owner 2026-11-27: trong dự án "full hết") → tính là "của mình" khi
// kiểm sửa / xoá việc (src/lib/work-item-access.ts workItemDeniedReason, xoá nhiều việc). Luật thuần: project-participation.ts.
// KHÔNG import @/lib/authz (authz → work-item-access → file này): chỉ db + ngữ cảnh agent.

/**
 * Người thật: không chạy trong route agent (token), tài khoản không có token agent, không phải bot role SYSTEM. Bot không được thêm
 * quyền nào qua danh sách người tham gia dự án.
 */
export async function isHumanUser(userId: string): Promise<boolean> {
  if (!userId || currentAgentUserId() !== undefined) return false;
  const count = await db.user.count({ where: { id: userId, role: { not: "SYSTEM" }, agentTokens: { none: {} } } });
  return count > 0;
}

/** Điều kiện Prisma: dự án `userId` là PIC / người tạo / người tham gia. */
export function myProjectWhere(userId: string): Prisma.SpaceProjectWhereInput {
  return { OR: [{ ownerId: userId }, { createdById: userId }, { members: { some: { userId } } }] };
}

/**
 * Id các việc trong `items` thuộc 1 dự án mà `userId` (người thật) là PIC / người tạo / người tham gia: epic gắn với dự án
 * (space_project_epic) hoặc việc con trực tiếp của epic đó. 1 truy vấn (+1 kiểm người thật khi có việc thuộc dự án). Bot → rỗng.
 */
export async function myProjectItemIds(
  userId: string,
  items: readonly { id: string; parentId: string | null | undefined }[],
): Promise<Set<string>> {
  const candidates = [...new Set(items.flatMap((i) => (i.parentId ? [i.id, i.parentId] : [i.id])))];
  if (!userId || candidates.length === 0) return new Set();
  const links = await db.spaceProjectEpic.findMany({
    where: { workItemId: { in: candidates }, project: myProjectWhere(userId) },
    select: { workItemId: true },
  });
  if (links.length === 0 || !(await isHumanUser(userId))) return new Set();
  return projectItemIdsIn(items, new Set(links.map((l) => l.workItemId)));
}
