import "server-only";
import { db } from "@/lib/db";
import { createNotification } from "@/lib/notify";
import { systemUserWhere } from "@/lib/system-users";
import { activePerson } from "@/lib/agent/step-doers";
import { AI_STATES } from "@/lib/agent/pipeline";
import { lockRef, logActivity, readAiState } from "@/lib/agent/task-ref";
import { assigneeBotOf, finishAiDone } from "@/lib/agent/tasks";
import { RELEASE_FIELD, doneAfterRelease, releasedHistoryText, type ReleaseSource } from "@/lib/agent/release-model";
import { isClosedStatus } from "@/lib/work-item-status";
import { syncFeedbackThreadForWorkItems } from "@/lib/feedback-thread";

// Phát hành 1 repo lên production (docs/superpowers/specs/2026-11-20-work-stage-release-design.md mục 4.2): ghi repo_release, đánh dấu
// mọi lần gộp repo đó có mergedAt ≤ mốc là đã phát hành, rồi việc nào đã ở ai:xong + phát hành hết → DONE + lịch sử + 1 thông báo cho người
// phụ trách. Gọi từ POST /api/ops/released (deploy-prod.sh) và nút "Đã phát hành bản này" (src/actions/release-pending.ts). Người gọi đã
// kiểm quyền + repo có thật.

export interface ReleaseRequest {
  repoKey: string;
  ref: string | null;
  /** Mốc: lần gộp có mergedAt ≤ mốc được phát hành (deploy: lúc bắt đầu build). */
  releasedAt: Date;
  source: ReleaseSource;
  /** Người bấm (tay); deploy → null. */
  createdById: string | null;
}

export interface ReleaseOutcome {
  releaseId: string;
  repo: string;
  ref: string | null;
  releasedAt: string;
  /** Số lần gộp vừa được đánh dấu phát hành. */
  merges: number;
  /** Mã việc vừa tự Done. */
  done: string[];
  /** Mã việc đã phát hành repo này nhưng còn chờ (repo khác chưa phát hành / chưa tới bước Xong). */
  waiting: string[];
}

const codeOf = (row: { taskNumber: number | null; space: { key: string } | null }): string | null =>
  row.space && row.taskNumber != null ? `${row.space.key}-${row.taskNumber}` : null;

/** Người ghi lịch sử khi deploy báo (không có người bấm): tài khoản hệ thống (admin) — tra 1 lần mỗi lần phát hành. */
async function systemActorId(): Promise<string | null> {
  const system = await db.user.findFirst({ where: systemUserWhere(), orderBy: { createdAt: "asc" }, select: { id: true } });
  return system?.id ?? null;
}

/** Không có tài khoản hệ thống → người / bot thao tác gần nhất trên việc (lịch sử bắt buộc có người ghi). */
async function lastActorOf(workItemId: string): Promise<string | null> {
  const last = await db.taskActivity.findFirst({ where: { workItemId }, orderBy: { createdAt: "desc" }, select: { userId: true } });
  return last?.userId ?? null;
}

/** Bot đã đưa việc tới ai:xong (lịch sử "aiState" → ai:xong mới nhất) — subtask của bot đó Xong theo việc; không thì bot người làm. */
async function finishingBotOf(tx: Parameters<typeof assigneeBotOf>[0], workItemId: string): Promise<string | null> {
  const row = await tx.taskActivity.findFirst({
    where: { workItemId, field: "aiState", newValue: AI_STATES.DONE },
    orderBy: { createdAt: "desc" },
    select: { user: { select: { id: true, agentTokens: { select: { id: true }, take: 1 } } } },
  });
  if (row && row.user.agentTokens.length > 0) return row.user.id;
  return assigneeBotOf(tx, workItemId);
}

type SettleResult = "done" | "waiting" | "already-done";

/**
 * 1 việc vừa có repo được phát hành: lịch sử "Đã phát hành — <repo> <ref>"; nếu đã ai:xong + mọi repo đã phát hành + chưa DONE → Done
 * (khoá dòng — gọi lặp không Done 2 lần). Việc người đã tự bấm Done từ trước → "already-done".
 */
async function settleReleasedItem(workItemId: string, spaceId: string | null, req: ReleaseRequest, actorId: string): Promise<SettleResult> {
  const ref = { kind: "workItem" as const, id: workItemId, spaceId };
  return db.$transaction(async (tx) => {
    await lockRef(tx, ref);
    await logActivity(tx, ref, actorId, RELEASE_FIELD, null, releasedHistoryText([{ repoKey: req.repoKey, ref: req.ref }]));
    const [item, aiState] = await Promise.all([
      tx.workItem.findUnique({ where: { id: workItemId }, select: { status: true, merges: { select: { releasedAt: true } } } }),
      readAiState(tx, ref),
    ]);
    if (!item || isClosedStatus(item.status)) return "already-done";
    if (!doneAfterRelease({ status: item.status, aiState, merges: item.merges })) return "waiting";
    const done = await finishAiDone(tx, ref, actorId, await finishingBotOf(tx, workItemId));
    return done.status === "DONE" ? "done" : "waiting";
  });
}

/** Việc tự Done vì phát hành → 1 thông báo cho người phụ trách (người phụ trách, không thì người tạo) — người thật, không phải bot. */
async function notifyReleased(workItemId: string, code: string | null, req: ReleaseRequest): Promise<void> {
  try {
    const item = await db.workItem.findUnique({ where: { id: workItemId }, select: { title: true, taskCode: true, spaceId: true, managerId: true, reporterId: true } });
    if (!item) return;
    const userId = (await activePerson(item.managerId)) ?? (await activePerson(item.reporterId));
    if (!userId || userId === req.createdById) return;
    await createNotification({
      userId,
      type: "work_released",
      // OGS-331: tiêu đề người đọc → mã TASK (`code` khoá KEY-n chỉ để ghi log).
      title: `${item.taskCode ? `${item.taskCode} đã` : "Đã"} lên production — Done: ${item.title}`.slice(0, 255),
      message: `${releasedHistoryText([{ repoKey: req.repoKey, ref: req.ref }])}. Việc tự chuyển Done.`,
      link: item.spaceId ? `/spaces/${item.spaceId}/work-items/${workItemId}` : null,
    });
  } catch (err) {
    console.error("[release-notify]", code, err);
  }
}

/** Phát hành repo `repoKey` lúc `releasedAt` (xem đầu file). */
export async function releaseRepo(req: ReleaseRequest): Promise<ReleaseOutcome> {
  const { release, hits } = await db.$transaction(async (tx) => {
    const release = await tx.repoRelease.create({
      data: { repoKey: req.repoKey, releasedAt: req.releasedAt, ref: req.ref, source: req.source, createdById: req.createdById },
      select: { id: true },
    });
    const hits = await tx.workItemMerge.findMany({
      where: { repoKey: req.repoKey, releasedAt: null, mergedAt: { lte: req.releasedAt } },
      select: { id: true, workItemId: true },
    });
    if (hits.length > 0) await tx.workItemMerge.updateMany({ where: { id: { in: hits.map((h) => h.id) }, releasedAt: null }, data: { releasedAt: req.releasedAt } });
    return { release, hits };
  });

  const ids = [...new Set(hits.map((h) => h.workItemId))];
  const items = await db.workItem.findMany({
    where: { id: { in: ids } },
    select: { id: true, spaceId: true, taskNumber: true, space: { select: { key: true } } },
  });
  const done: string[] = [];
  const waiting: string[] = [];
  const actor = req.createdById ?? (await systemActorId());
  for (const item of items) {
    const code = codeOf(item);
    try {
      const actorId = actor ?? (await lastActorOf(item.id));
      const result: SettleResult = actorId ? await settleReleasedItem(item.id, item.spaceId, req, actorId) : "waiting";
      if (result === "done") {
        done.push(code ?? item.id);
        await notifyReleased(item.id, code, req);
        // OGS-326: việc tạo từ góp ý phát hành → Done → góp ý Đã xong, luồng trả lời + báo người gửi.
        await syncFeedbackThreadForWorkItems([item.id], actorId);
      } else if (result === "waiting") {
        waiting.push(code ?? item.id);
      }
    } catch (err) {
      // 1 việc lỗi không chặn các việc khác — lần gộp đã đánh dấu phát hành; việc tới Xong sau sẽ tự Done (settleAiDone).
      console.error("[release-settle]", code ?? item.id, err);
      waiting.push(code ?? item.id);
    }
  }
  return {
    releaseId: release.id,
    repo: req.repoKey,
    ref: req.ref,
    releasedAt: req.releasedAt.toISOString(),
    merges: hits.length,
    done,
    waiting,
  };
}

/** Repo có trong danh sách repo agent (kể cả đang tắt — repo tắt vẫn có thể còn việc chờ phát hành). */
export async function repoExists(repoKey: string): Promise<boolean> {
  return (await db.agentRepo.count({ where: { key: repoKey } })) > 0;
}
