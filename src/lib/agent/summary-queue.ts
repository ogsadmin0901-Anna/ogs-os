import "server-only";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { db } from "@/lib/db";
import { readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { AgentApiError } from "@/lib/agent/api";
import { canPlanBotsBySpace } from "@/lib/agent/discovery-facts";
import { htmlToText } from "@/lib/agent/markdown";
import { AI_STATES } from "@/lib/agent/pipeline";
import { taskCode } from "@/lib/agent/tasks";
import { chainLinks, ITEM_CHAIN_SELECT } from "@/lib/corp-memory/import";
import { noteSectionDates } from "@/lib/corp-memory/notes";
import {
  approversFrom,
  finishedAtOf,
  parseSummaryLimit,
  parseSummaryScope,
  prLinksIn,
  SUMMARY_CANDIDATE_MAX,
  SUMMARY_FRESH_DAYS,
  summaryOwnerBot,
  summaryQueues,
  type SummaryCandidate,
  type SummaryScope,
} from "@/lib/agent/summary-queue-model";

// Hàng "Tổng kết việc" của Agent PO (luật thuần: summary-queue-model.ts). /pending?summary=1 → `summary` (Xong ≤ 14 ngày) +
// `summaryBackfill` (Xong lâu hơn — dữ liệu cũ); GET /memory/summaries?scope=fresh|backfill → việc cần viết + dữ kiện (PR, người duyệt,
// ngày phát hành…). Bot ghi bằng POST /memory/notes { kind: "summary" } (lib/corp-memory/agent.ts → forgetSummarizedCodes).
// /pending long-poll hỏi lại mỗi ~2 s → giữ kết quả ngắn hạn trong tiến trình (pm2 fork/1), ghi tổng kết xong thì xoá ngay.

const CACHE_MS = 20_000;
const COMMENTS_FOR_LINKS = 200;

let summaryDatesCache: { at: number; value: Map<string, string | null> } | null = null;
const queueCache = new Map<string, { at: number; value: { fresh: SummaryCandidate[]; backfill: SummaryCandidate[] } }>();

/** Vừa ghi 1 tổng kết → tính lại hàng ở lần hỏi sau (không báo lại việc vừa viết). */
export function forgetSummarizedCodes(): void {
  summaryDatesCache = null;
  queueCache.clear();
}

/** Mã việc → ngày mục "Tổng kết" (mọi file "Tổng kết việc.md" agent ghi, kể cả Lưu trữ). */
async function summaryDates(now: number): Promise<Map<string, string | null>> {
  if (summaryDatesCache && now - summaryDatesCache.at < CACHE_MS) return summaryDatesCache.value;
  const files = await db.memoryFile.findMany({ where: { source: "agent", sourceRef: { endsWith: ":summary" } }, select: { contentMd: true } });
  const out = new Map<string, string | null>();
  for (const f of files) {
    for (const [code, date] of noteSectionDates(f.contentMd, "summary")) {
      const prev = out.get(code);
      if (prev === undefined || (date !== null && (prev === null || date > prev))) out.set(code, date);
    }
  }
  summaryDatesCache = { at: now, value: out };
  return out;
}

/** Việc dây chuyền đã Xong thật (ai:xong + DONE) bot xem được, kèm lúc Xong + bot PO viết tổng kết. */
async function candidates(session: AuthzSession): Promise<SummaryCandidate[]> {
  const rows = await db.workItem.findMany({
    where: { AND: [readableWorkItemWhere(session), { status: "DONE" }, { labels: { some: { name: AI_STATES.DONE } } }] },
    orderBy: { updatedAt: "desc" },
    take: SUMMARY_CANDIDATE_MAX,
    select: { id: true, taskNumber: true, spaceId: true, updatedAt: true, space: { select: { key: true } }, ...ITEM_CHAIN_SELECT },
  });
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const projectIds = [...new Set(rows.map((r) => chainLinks(r).projectId).filter((id): id is string => !!id))];
  const [activities, projects, bots] = await Promise.all([
    db.taskActivity.findMany({
      where: { workItemId: { in: ids }, OR: [{ field: "status", newValue: "DONE" }, { field: "aiState", newValue: AI_STATES.DONE }] },
      select: { workItemId: true, field: true, newValue: true, createdAt: true },
    }),
    projectIds.length > 0 ? db.spaceProject.findMany({ where: { id: { in: projectIds } }, select: { id: true, plannerId: true } }) : [],
    canPlanBotsBySpace([...new Set(rows.map((r) => r.spaceId).filter((id): id is string => !!id))]),
  ]);
  const actsOf = new Map<string, typeof activities>();
  for (const a of activities) actsOf.set(a.workItemId, [...(actsOf.get(a.workItemId) ?? []), a]);
  const plannerOf = new Map(projects.map((p) => [p.id, p.plannerId]));
  return rows.flatMap((r) => {
    const code = taskCode(r);
    if (!code) return [];
    const projectId = chainLinks(r).projectId;
    return [
      {
        id: r.id,
        code,
        finishedAt: finishedAtOf(actsOf.get(r.id) ?? [], r.updatedAt),
        ownerBotId: summaryOwnerBot(projectId ? (plannerOf.get(projectId) ?? null) : null, (r.spaceId && bots.get(r.spaceId)) || []),
      },
    ];
  });
}

async function queuesFor(session: AuthzSession): Promise<{ fresh: SummaryCandidate[]; backfill: SummaryCandidate[] }> {
  const now = Date.now();
  const hit = queueCache.get(session.user.id);
  if (hit && now - hit.at < CACHE_MS) return hit.value;
  const [list, dates] = await Promise.all([candidates(session), summaryDates(now)]);
  const value = summaryQueues(list, dates, session.user.id, new Date(now));
  queueCache.set(session.user.id, { at: now, value });
  return value;
}

/**
 * /pending?summary=1: `summary` = số việc Xong ≤ SUMMARY_FRESH_DAYS ngày chờ tổng kết (đánh thức long-poll như việc thường);
 * `summaryBackfill` = số việc cũ hơn (KHÔNG đánh thức long-poll — bộ chạy chỉ làm khi rảnh). Chỉ token canPlan; khác → 0.
 */
export async function countSummaryWork(session: AuthzSession, canPlan: boolean): Promise<{ summary: number; summaryBackfill: number }> {
  if (!canPlan) return { summary: 0, summaryBackfill: 0 };
  const q = await queuesFor(session);
  return { summary: q.fresh.length, summaryBackfill: q.backfill.length };
}

/** Dữ kiện của 1 việc cho tổng kết — chỉ dữ liệu OS chắc chắn có; phần còn lại PO đọc ở GET /tasks/<mã> + bộ nhớ của việc. */
async function factsOf(session: AuthzSession, ids: readonly string[]) {
  const rows = await db.workItem.findMany({
    where: { id: { in: [...ids] } },
    select: {
      id: true,
      title: true,
      description: true,
      createdAt: true,
      space: { select: { key: true, name: true } },
      product: { select: { name: true } },
      reporter: { select: { name: true } },
      manager: { select: { name: true } },
      release: { select: { name: true, releaseDate: true } },
      merges: { select: { repoKey: true, mergedAt: true, releasedAt: true }, orderBy: { mergedAt: "asc" } },
      activities: {
        where: { field: "aiState" },
        orderBy: { createdAt: "asc" },
        select: { field: true, oldValue: true, newValue: true, createdAt: true, user: { select: { name: true, agentTokens: { select: { id: true }, take: 1 } } } },
      },
      comments: { orderBy: { createdAt: "asc" }, take: COMMENTS_FOR_LINKS, select: { content: true } },
      ...ITEM_CHAIN_SELECT,
    },
  });
  const projectIds = [...new Set(rows.map((r) => chainLinks(r).projectId).filter((id): id is string => !!id))];
  // Dự án bot không xem được (space không đọc được / Riêng tư không có tên — EXC-1788) → không đưa tên / sản phẩm của dự án (như GET
  // /memory/corp coi việc không thuộc dự án).
  const projects = projectIds.length
    ? await db.spaceProject.findMany({
        where: { AND: [await readableProjectWhere(session), { id: { in: projectIds } }] },
        select: { id: true, name: true, spaceId: true, product: { select: { name: true } } },
      })
    : [];
  const projectById = new Map(projects.map((p) => [p.id, p]));
  return new Map(
    rows.map((r) => {
      const project = projectById.get(chainLinks(r).projectId ?? "") ?? null;
      const approvers = approversFrom(
        r.activities.map((a) => ({ ...a, userName: a.user.name, isBot: a.user.agentTokens.length > 0 })),
      ).map((a) => ({ name: a.name, step: a.step, at: a.at.toISOString() }));
      const releasedAt = r.merges.length > 0 && r.merges.every((m) => m.releasedAt) ? r.merges.map((m) => m.releasedAt as Date).sort((a, b) => b.getTime() - a.getTime())[0] : null;
      return [
        r.id,
        {
          title: r.title,
          createdAt: r.createdAt.toISOString(),
          space: r.space ? { key: r.space.key, name: r.space.name } : null,
          project: project ? { name: project.name } : null,
          product: r.product?.name ?? project?.product?.name ?? null,
          reporter: r.reporter?.name ?? null,
          manager: r.manager?.name ?? null,
          approvers,
          prLinks: prLinksIn([r.description ?? "", ...r.comments.map((c) => htmlToText(c.content))]),
          merges: r.merges.map((m) => ({ repo: m.repoKey, mergedAt: m.mergedAt.toISOString(), releasedAt: m.releasedAt?.toISOString() ?? null })),
          releasedAt: releasedAt?.toISOString() ?? null,
          fixVersion: r.release ? { name: r.release.name, releaseDate: r.release.releaseDate?.toISOString().slice(0, 10) ?? null } : null,
        },
      ] as const;
    }),
  );
}

/**
 * GET /memory/summaries?scope=fresh|backfill&limit=5 → { scope, freshDays, fresh, backfill, items: [{ code, finishedAt, title, space,
 * project, product, reporter, manager, approvers, prLinks, merges, releasedAt, fixVersion }] } — việc bot này cần tổng kết, mới Xong trước.
 * Chỉ token canPlan (403).
 */
export async function listSummaryWork(session: AuthzSession, canPlan: boolean, params: URLSearchParams) {
  if (!canPlan) throw new AgentApiError(403, "Chỉ token canPlan (Agent PO) viết tổng kết việc");
  let scope: SummaryScope;
  try {
    scope = parseSummaryScope(params.get("scope"));
  } catch (err) {
    throw new AgentApiError(400, err instanceof Error ? err.message : "scope không hợp lệ");
  }
  const limit = parseSummaryLimit(params.get("limit"));
  const q = await queuesFor(session);
  const picked = q[scope].slice(0, limit);
  const facts = await factsOf(session, picked.map((c) => c.id));
  return {
    scope,
    freshDays: SUMMARY_FRESH_DAYS,
    fresh: q.fresh.length,
    backfill: q.backfill.length,
    items: picked.flatMap((c) => {
      const f = facts.get(c.id);
      return f ? [{ code: c.code, finishedAt: c.finishedAt.toISOString(), ...f }] : [];
    }),
  };
}
