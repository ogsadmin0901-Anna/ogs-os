import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { unknownTargetIds } from "@/lib/projects/work-item-targets-model";

// Chỉ tiêu dự án gắn trên Epic / Story / Task (EXC-1791). Luật: chỉ tiêu của 1 việc phải thuộc dự án hiện tại của việc (Story / Task = dự
// án của Epic cha). Đổi dự án / đổi Epic cha → dọn chỉ tiêu của dự án cũ ở đây (một chỗ cho mọi đường ghi).

type Client = Prisma.TransactionClient | typeof db;

/** Id trong `targetIds` không phải chỉ tiêu của dự án `projectId` — dùng chung cho server action (người) và API Agent PO. */
export async function unknownProjectTargetIds(projectId: string, targetIds: readonly string[]): Promise<string[]> {
  if (targetIds.length === 0) return [];
  const rows = await db.spaceProjectTarget.findMany({ where: { projectId, id: { in: [...targetIds] } }, select: { id: true } });
  return unknownTargetIds(rows.map((r) => r.id), targetIds);
}

/** Dự án của Epic `epicId` (null = không có Epic / Epic chưa thuộc dự án) — dự án hiện tại của Story / Task con. */
export async function projectIdOfEpic(epicId: string | null): Promise<string | null> {
  if (!epicId) return null;
  return (await db.spaceProjectEpic.findUnique({ where: { workItemId: epicId }, select: { projectId: true } }))?.projectId ?? null;
}

/** Điều kiện "chỉ tiêu không thuộc dự án `keepProjectId`" (null = mọi chỉ tiêu). */
const outside = (keepProjectId: string | null): Prisma.WorkItemTargetWhereInput =>
  keepProjectId ? { target: { projectId: { not: keepProjectId } } } : {};

/** Story / Task con của Epic `epicId`: bỏ chỉ tiêu không thuộc dự án mới của Epic (Epic bỏ khỏi dự án / sang dự án khác). */
export function dropChildTargetsOutside(client: Client, epicId: string, keepProjectId: string | null) {
  return client.workItemTarget.deleteMany({ where: { AND: [{ workItem: { parentId: epicId } }, outside(keepProjectId)] } });
}

/** 1 Story / Task: bỏ chỉ tiêu không thuộc dự án mới (đổi Epic cha / bỏ Epic). */
export function dropItemTargetsOutside(client: Client, workItemId: string, keepProjectId: string | null) {
  return client.workItemTarget.deleteMany({ where: { AND: [{ workItemId }, outside(keepProjectId)] } });
}
