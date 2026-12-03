import "server-only";
import { db } from "@/lib/db";
import { AgentApiError } from "@/lib/agent/api";
import { AI_LABEL_PREFIX, AI_STATES, currentAiState, isAiState, parseTaskCode, type AiState } from "@/lib/agent/pipeline";
import { editableRef, readAiState, resolveTaskRef } from "@/lib/agent/task-ref";
import type { AuthzSession } from "@/lib/authz";
import { busyView, parseMergeLeaseBody, reposOutsideTask, type BusyView, type LeaseRow, type MergeLeaseInput } from "@/lib/agent/merge-queue-model";
import type { TaskRef } from "@/lib/agent/task-ref-model";

// Lượt gộp code theo repo (merge-queue-model.ts): giữ / gia hạn / trả. Ghi bằng 1 câu INSERT … ON CONFLICT … WHERE có điều kiện —
// Postgres khoá dòng, 2 bot xin cùng lúc thì đúng 1 bot được. Xin nhiều repo trong 1 transaction: được hết hoặc không được repo nào.

/** Việc đang giữ lượt gộp đã bị trả / hết hạn trong lúc xin — dừng transaction, không giữ repo nào. */
class LeaseBusy extends Error {
  constructor(readonly repo: string) {
    super(`repo ${repo} đang có việc khác gộp`);
  }
}

/** Body của route → dữ liệu đã kiểm; sai → 400. */
export function mergeLeaseInput(body: Record<string, unknown>, withTtl: boolean): MergeLeaseInput {
  try {
    return parseMergeLeaseBody(body, { withTtl });
  } catch (err) {
    throw new AgentApiError(400, err instanceof Error ? err.message : "Dữ liệu không hợp lệ");
  }
}

export type AcquireResult = { held: true; repos: string[]; expiresAt: string } | BusyView;

/** owner/repo (viết thường) các repo việc khai (work_item.repoKeys; subtask → việc cha). */
async function taskRepoSlugs(ref: TaskRef): Promise<string[]> {
  const itemId = ref.kind === "subtask" ? ref.parentId : ref.id;
  const item = await db.workItem.findUnique({ where: { id: itemId }, select: { repoKeys: true } });
  const keys = item?.repoKeys ?? [];
  // Việc không khai repo → bộ chạy gộp vào repo mặc định của nó: chỉ cho xin repo đã đăng ký (đang bật), không khoá được repo lạ.
  const where = keys.length > 0 ? { key: { in: keys } } : { active: true };
  const repos = await db.agentRepo.findMany({ where, select: { githubRepo: true } });
  return repos.map((r) => r.githubRepo.toLowerCase());
}

/**
 * Bot phải sửa được việc, việc phải đang ở bước gộp (ai:dang-gop) — lượt gộp chỉ dành cho việc đang gộp thật — và chỉ xin repo của
 * chính việc (không khoá nhầm repo khác).
 */
async function assertMergingTask(session: AuthzSession, code: string, repos: readonly string[]): Promise<void> {
  const ref = await resolveTaskRef(session, code).catch((err: unknown) => {
    // 404 của route = OS cũ chưa có hàng chờ (bộ chạy bỏ qua hàng chờ) → việc không thấy phải trả mã khác.
    if (err instanceof AgentApiError && err.status === 404) throw new AgentApiError(400, err.message);
    throw err;
  });
  await editableRef(session, ref);
  const state = await readAiState(db, ref);
  if (state !== AI_STATES.MERGING) throw new AgentApiError(409, `Việc ${code} không ở bước gộp (đang ${state ?? "chưa có"}) — chỉ việc đang gộp mới giữ lượt gộp`);
  const outside = reposOutsideTask(repos, await taskRepoSlugs(ref));
  if (outside.length > 0) throw new AgentApiError(400, `Repo không thuộc việc ${code}: ${outside.join(", ")}`);
}

/** Trạng thái AI của việc theo mã — KHÔNG kiểm quyền (chỉ để biết người giữ lượt gộp còn đang gộp không; không trả gì ra ngoài). */
async function stateOfCode(code: string): Promise<AiState | null> {
  const parsed = parseTaskCode(code);
  if (!parsed) return null;
  const item = await db.workItem.findFirst({
    where: { taskNumber: parsed.number, space: { key: parsed.key } },
    select: { labels: { where: { name: { startsWith: AI_LABEL_PREFIX } }, select: { name: true } } },
  });
  if (item) return currentAiState(item.labels.map((l) => l.name));
  const sub = await db.subtask.findFirst({ where: { taskNumber: parsed.number, workItem: { space: { key: parsed.key } } }, select: { aiState: true } });
  return sub?.aiState && isAiState(sub.aiState) ? sub.aiState : null;
}

/**
 * Việc đang giữ lượt của `repo` đã rời bước gộp (người chuyển việc / Review không trả lời rồi việc bị đưa đi) → xoá dòng đó (đúng người
 * giữ đó) để việc khác không phải đợi hết hạn. Trả true nếu đã xoá.
 */
async function dropStaleHolder(repo: string): Promise<boolean> {
  const rows = await db.$queryRaw<{ holderCode: string }[]>`SELECT "holderCode" FROM "agent_merge_lease" WHERE "repo" = ${repo}`;
  const holder = rows[0]?.holderCode;
  if (!holder || (await stateOfCode(holder)) === AI_STATES.MERGING) return false;
  const removed = await db.$executeRaw`DELETE FROM "agent_merge_lease" WHERE "repo" = ${repo} AND "holderCode" = ${holder}`;
  return removed > 0;
}

export async function acquireMergeLease(session: AuthzSession, input: MergeLeaseInput): Promise<AcquireResult> {
  await assertMergingTask(session, input.code, input.repos);
  // Việc đang giữ đã rời bước gộp → bỏ lượt của nó rồi xin lại; mỗi repo xin tối đa 1 lần bỏ (nhiều repo → nhiều người giữ cũ).
  let result = await tryAcquire(session, input);
  for (let i = 0; i < input.repos.length && !result.held && (await dropStaleHolder(result.repo)); i++) {
    result = await tryAcquire(session, input);
  }
  return result;
}

async function tryAcquire(session: AuthzSession, input: MergeLeaseInput): Promise<AcquireResult> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + input.ttlSec * 1000);
  const botId = session.user.id;
  try {
    await db.$transaction(async (tx) => {
      for (const repo of input.repos) {
        // Chưa ai giữ → giữ; chính việc này đang giữ → gia hạn (giữ nguyên lúc bắt đầu); việc khác giữ mà đã hết hạn → lấy.
        const rows = await tx.$queryRaw<{ holderCode: string }[]>`
          INSERT INTO "agent_merge_lease" ("repo", "holderCode", "holderId", "acquiredAt", "expiresAt", "updatedAt")
          VALUES (${repo}, ${input.code}, ${botId}, ${now}, ${expiresAt}, ${now})
          ON CONFLICT ("repo") DO UPDATE SET
            "holderCode" = EXCLUDED."holderCode",
            "holderId" = EXCLUDED."holderId",
            "acquiredAt" = CASE WHEN "agent_merge_lease"."holderCode" = EXCLUDED."holderCode" THEN "agent_merge_lease"."acquiredAt" ELSE EXCLUDED."acquiredAt" END,
            "expiresAt" = EXCLUDED."expiresAt",
            "updatedAt" = EXCLUDED."updatedAt"
          WHERE "agent_merge_lease"."holderCode" = EXCLUDED."holderCode" OR "agent_merge_lease"."expiresAt" <= ${now}
          RETURNING "holderCode"`;
        if (rows.length === 0) throw new LeaseBusy(repo);
      }
    });
  } catch (err) {
    if (!(err instanceof LeaseBusy)) throw err;
    return busyOf(err.repo, now);
  }
  return { held: true, repos: input.repos, expiresAt: expiresAt.toISOString() };
}

async function busyOf(repo: string, now: Date): Promise<AcquireResult> {
  const rows = await db.$queryRaw<(LeaseRow & { holderId: string })[]>`
    SELECT "repo", "holderCode", "holderId", "expiresAt" FROM "agent_merge_lease" WHERE "repo" = ${repo}`;
  const row = rows[0];
  // Người giữ vừa trả giữa 2 câu lệnh → coi như còn bận lượt này (bộ chạy thử lại sau ít phút).
  if (!row) return { held: false, repo, holder: { code: "?", name: null, expiresAt: now.toISOString(), secondsLeft: 0 } };
  const user = await db.user.findUnique({ where: { id: row.holderId }, select: { name: true } });
  return busyView(row, user?.name ?? null, now);
}

/** Trả lượt gộp — chỉ các repo CHÍNH việc này đang giữ (việc khác đang giữ thì để nguyên). */
export async function releaseMergeLease(session: AuthzSession, input: MergeLeaseInput): Promise<{ released: number }> {
  // Trả không cần việc còn ở bước gộp (vừa gộp xong / vừa trả về Dev) — nhưng bot vẫn phải sửa được việc.
  await editableRef(session, await resolveTaskRef(session, input.code));
  const released = await db.$executeRaw`
    DELETE FROM "agent_merge_lease" WHERE "holderCode" = ${input.code} AND "repo" = ANY(${input.repos})`;
  return { released };
}
