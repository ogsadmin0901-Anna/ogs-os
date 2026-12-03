import "server-only";
import type { Prisma } from "@prisma/client";
import { holdsForRelease, mergeRepoKeys } from "@/lib/agent/release-model";

// Lần gộp code của việc (bảng work_item_merge — docs/superpowers/specs/2026-11-20-work-stage-release-design.md mục 4.1). Gọi TRONG
// transaction đã khoá dòng việc (applyBotTransition / settleAiDone ở lib/agent/tasks.ts). Không import tasks.ts (tránh vòng import).

type Tx = Prisma.TransactionClient;

/**
 * Bộ chạy Dev gộp xong (isMergeSuccess) → 1 lần gộp / repo hiệu lực của việc (repo việc khai, đang bật — như resolveTaskRepos), chưa
 * phát hành. Gộp lại sau khi trả về Dev → mergedAt mới, releasedAt về null. Việc không khai repo → không ghi gì (Done ở ai:xong như cũ).
 * Trả số repo đã ghi.
 */
export async function recordMerges(tx: Tx, workItemId: string, at: Date = new Date()): Promise<number> {
  const item = await tx.workItem.findUnique({ where: { id: workItemId }, select: { repoKeys: true } });
  const keys = mergeRepoKeys(item?.repoKeys ?? []);
  if (keys.length === 0) return 0;
  const active = await tx.agentRepo.findMany({ where: { key: { in: keys }, active: true }, select: { key: true } });
  const activeKeys = new Set(active.map((r) => r.key));
  const repoKeys = keys.filter((k) => activeKeys.has(k));
  for (const repoKey of repoKeys) {
    await tx.workItemMerge.upsert({
      where: { workItemId_repoKey: { workItemId, repoKey } },
      create: { workItemId, repoKey, mergedAt: at },
      update: { mergedAt: at, releasedAt: null },
      select: { id: true },
    });
  }
  return repoKeys.length;
}

/** Việc còn lần gộp chưa phát hành → ở ai:xong vẫn giữ IN_PROGRESS ("Chờ phát hành"). */
export async function hasPendingRelease(tx: Tx, workItemId: string): Promise<boolean> {
  const merges = await tx.workItemMerge.findMany({ where: { workItemId, releasedAt: null }, select: { releasedAt: true }, take: 1 });
  return holdsForRelease(merges);
}
