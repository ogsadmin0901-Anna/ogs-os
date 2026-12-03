import "server-only";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { AgentApiError } from "@/lib/agent/api";
import { canPlanBotsBySpace, DECIDED_BY_HUMAN_WHERE } from "@/lib/agent/discovery-facts";
import { FEEDBACK_BOARD_SPACE_KEYS } from "@/lib/feedback-space";
import { htmlToText } from "@/lib/agent/markdown";
import { AI_LABEL_PREFIX } from "@/lib/agent/pipeline";
import { resolveTaskId, taskCode } from "@/lib/agent/tasks";
import { discoveryOwnerBot } from "@/lib/discovery-queue";
import { discoveryPriority, parseDiscoveryScore, type DiscoveryScore } from "@/lib/discovery-score";
import { isPendingIntake, PENDING_INTAKES } from "@/lib/intake";

// Discovery cho Agent PO (docs/agent-pipeline/README.md — "Discovery do PO chấm"; spec 2026-11-10 mục 4.5):
//  - GET /discovery?scope=score — mục còn ở Discovery (Cần quyết định / Tiếp theo / Để sau) bot sở hữu (discoveryOwnerBot) chưa chấm,
//    hoặc NGƯỜI bình luận sau lần chấm cuối;
//  - GET /discovery?scope=adopt — mục người quyết "Làm ngay" có dự án bot là Agent lên plan, plan đã duyệt / chưa có plan, chưa có Epic
//    cha thuộc dự án, chưa vào dây chuyền AI (mục chờ plan duyệt KHÔNG vào đây — dòng Discovery hiện "Chờ plan dự án được duyệt");
//  - PUT /tasks/<code>/discovery-score — ghi điểm (chỉ token canPlan của bot sở hữu mục);
//  - /pending: `discovery` / `adopt` = số mục của 2 hàng trên.
// Chỉ token canPlan. Bot chỉ thấy việc nó xem được (readableWorkItemWhere — như người thật).

export type DiscoveryScope = "score" | "adopt";
const LIST_MAX = 50;
/** Trần số mục đọc để lọc (2 hàng thường chỉ vài mục — dư nhiều). */
const CANDIDATE_MAX = 200;
const COMMENTS_PER_ITEM = 10;
const COMMENTS_READ_MAX = 1000;

export function parseDiscoveryScope(raw: string | null): DiscoveryScope {
  if (raw === "score" || raw === "adopt") return raw;
  throw new AgentApiError(400, `scope phải là "score" hoặc "adopt"`);
}

function assertCanPlan(canPlan: boolean): void {
  if (!canPlan) throw new AgentApiError(403, "Chỉ token canPlan (Agent PO) làm việc với Discovery");
}

/** Space bot là thành viên mà bot là bot canPlan có username nhỏ nhất → bot chấm mục chưa có Agent lên plan ở đó. */
async function spacesOwnedAsFallback(botId: string): Promise<string[]> {
  const memberships = await db.spaceMember.findMany({ where: { userId: botId }, select: { spaceId: true } });
  const bots = await canPlanBotsBySpace(memberships.map((m) => m.spaceId));
  return [...bots.entries()].filter(([, list]) => discoveryOwnerBot({ projectPlannerId: null }, list) === botId).map(([id]) => id);
}

const spaceFilter = (spaceKey: string | undefined): Prisma.WorkItemWhereInput[] => (spaceKey ? [{ space: { key: spaceKey.toUpperCase() } }] : []);

const ITEM_SELECT = {
  id: true,
  taskNumber: true,
  title: true,
  description: true,
  intake: true,
  createdAt: true,
  space: { select: { key: true } },
  discoveryProjectId: true,
  discoveryProject: { select: { name: true, planStatus: true } },
  discoveryImpact: true,
  discoveryReach: true,
  discoveryEffort: true,
  discoveryReasons: true,
  discoveryScoredAt: true,
} satisfies Prisma.WorkItemSelect;
type ItemRow = Prisma.WorkItemGetPayload<{ select: typeof ITEM_SELECT }>;

/**
 * Id mục cần chấm — điều kiện "cần chấm" nằm TRONG câu truy vấn (không lọc sau `take`, tránh mục cũ đã chấm chiếm hết chỗ): còn ở Discovery,
 * bot sở hữu (discoveryOwnerBot), chưa chấm hoặc NGƯỜI bình luận sau lần chấm; không thuộc space có bảng Feedback. Chưa chấm trước, rồi
 * lần chấm cũ nhất. Quyền xem (security level) lọc sau bằng readableWorkItemWhere.
 */
async function scoreCandidateIds(botId: string, spaceKey: string | undefined): Promise<string[]> {
  const fallbackSpaces = await spacesOwnedAsFallback(botId);
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT w."id"
    FROM "work_item" w
    JOIN "space" s ON s."id" = w."spaceId"
    LEFT JOIN "space_project" p ON p."id" = w."discoveryProjectId"
    WHERE w."intake"::text IN (${Prisma.join([...PENDING_INTAKES])})
      AND s."key" <> ALL(${FEEDBACK_BOARD_SPACE_KEYS}::text[])
      AND (${spaceKey ?? null}::text IS NULL OR s."key" = ${spaceKey?.toUpperCase() ?? null}::text)
      AND (p."plannerId" = ${botId} OR (p."plannerId" IS NULL AND w."spaceId" = ANY(${fallbackSpaces}::varchar[])))
      AND (
        w."discoveryScoredAt" IS NULL
        OR EXISTS (
          SELECT 1 FROM "comment" c
          WHERE c."workItemId" = w."id" AND c."createdAt" > w."discoveryScoredAt"
            AND NOT EXISTS (SELECT 1 FROM "agent_token" t WHERE t."userId" = c."authorId")
        )
      )
    ORDER BY w."discoveryScoredAt" ASC NULLS FIRST, w."createdAt" ASC
    LIMIT ${CANDIDATE_MAX}`;
  return rows.map((r) => r.id);
}

/** Mục cần chấm, theo thứ tự scoreCandidateIds, chỉ mục bot xem được. */
async function scoreCandidates(session: AuthzSession, spaceKey: string | undefined): Promise<ItemRow[]> {
  const ids = await scoreCandidateIds(session.user.id, spaceKey);
  if (ids.length === 0) return [];
  const rows = await db.workItem.findMany({ where: { AND: [{ id: { in: ids } }, readableWorkItemWhere(session)] }, select: ITEM_SELECT });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/**
 * Mục "Làm ngay" chờ bot (Agent lên plan của dự án) đưa vào dự án — mọi điều kiện của isAdoptCandidate nằm trong câu truy vấn: người quyết
 * qua Discovery, TO DO, chưa có nhãn `ai:*`, không thuộc space có bảng Feedback (trạng thái plan cả dự án không còn giữ). Mục đã nằm trong Epic của
 * dự án mà chưa có nhãn vẫn ở hàng (thử lại sau khi /state hỏng).
 */
async function adoptCandidates(session: AuthzSession, spaceKey: string | undefined): Promise<ItemRow[]> {
  return db.workItem.findMany({
    where: {
      AND: [
        readableWorkItemWhere(session),
        { intake: "ACCEPTED", status: "TODO" },
        DECIDED_BY_HUMAN_WHERE,
        { discoveryProject: { plannerId: session.user.id } },
        { labels: { none: { name: { startsWith: AI_LABEL_PREFIX } } } },
        { space: { key: { notIn: FEEDBACK_BOARD_SPACE_KEYS } } },
        ...spaceFilter(spaceKey),
      ],
    },
    orderBy: [{ intakeDecidedAt: "asc" }, { id: "asc" }],
    take: CANDIDATE_MAX,
    select: ITEM_SELECT,
  });
}

function storedScore(r: Pick<ItemRow, "discoveryImpact" | "discoveryReach" | "discoveryEffort" | "discoveryReasons">): DiscoveryScore | null {
  if (r.discoveryImpact === null || r.discoveryReach === null || r.discoveryEffort === null) return null;
  const why = (r.discoveryReasons ?? {}) as Record<string, unknown>;
  const reason = (key: string) => (typeof why[key] === "string" ? (why[key] as string) : "");
  return {
    impact: r.discoveryImpact,
    reach: r.discoveryReach,
    effort: r.discoveryEffort,
    reasons: { impact: reason("impact"), reach: reason("reach"), effort: reason("effort") },
  };
}

/** 10 bình luận gần nhất mỗi mục, cũ → mới, dạng "Tên: nội dung" (dữ liệu người nhập — bộ chạy rào lại). */
async function commentsOf(ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (ids.length === 0) return out;
  const rows = await db.comment.findMany({
    where: { workItemId: { in: ids } },
    orderBy: { createdAt: "desc" },
    take: COMMENTS_READ_MAX,
    select: { workItemId: true, content: true, author: { select: { name: true } } },
  });
  for (const row of rows) {
    if (!row.workItemId) continue;
    const list = out.get(row.workItemId) ?? [];
    if (list.length < COMMENTS_PER_ITEM) out.set(row.workItemId, [...list, `${row.author.name}: ${htmlToText(row.content)}`]);
  }
  for (const [id, list] of out) out.set(id, [...list].reverse());
  return out;
}

/** GET /api/agent/v1/discovery?space=<KEY>&scope=score|adopt → ≤ 50 mục. */
export async function listDiscoveryForAgent(
  session: AuthzSession,
  opts: { scope: DiscoveryScope; spaceKey?: string; canPlan: boolean },
) {
  assertCanPlan(opts.canPlan);
  const rows = (opts.scope === "score" ? await scoreCandidates(session, opts.spaceKey) : await adoptCandidates(session, opts.spaceKey)).slice(0, LIST_MAX);
  const comments = await commentsOf(rows.map((r) => r.id));
  return rows.map((r) => ({
    code: taskCode(r),
    title: r.title,
    description: r.description ? htmlToText(r.description) : "",
    projectId: r.discoveryProjectId,
    projectName: r.discoveryProject?.name ?? null,
    intake: r.intake,
    score: storedScore(r),
    comments: comments.get(r.id) ?? [],
  }));
}

/** Số mục 2 hàng cho /pending (chỉ token canPlan; bot khác luôn 0). */
export async function countDiscoveryWork(session: AuthzSession, canPlan: boolean): Promise<{ discovery: number; adopt: number }> {
  if (!canPlan) return { discovery: 0, adopt: 0 };
  const [score, adopt] = await Promise.all([scoreCandidates(session, undefined), adoptCandidates(session, undefined)]);
  return { discovery: score.length, adopt: adopt.length };
}

/**
 * PUT /tasks/<code>/discovery-score — ghi điểm PO. Chỉ token canPlan của bot sở hữu mục (discoveryOwnerBot); mục phải còn ở Discovery
 * (Cần quyết định / Tiếp theo / Để sau — đã Làm ngay / Không làm → 409). Điểm sai → 400 câu tiếng Việt.
 */
export async function scoreDiscoveryForAgent(session: AuthzSession, code: string, body: unknown, canPlan: boolean) {
  assertCanPlan(canPlan);
  const id = await resolveTaskId(session, code);
  const item = await db.workItem.findUnique({
    where: { id },
    select: { spaceId: true, intake: true, discoveryProject: { select: { plannerId: true } } },
  });
  if (!item?.spaceId) throw new AgentApiError(404, "Task không tồn tại hoặc bạn không có quyền xem");
  if (!isPendingIntake(item.intake)) {
    throw new AgentApiError(409, "Mục không còn ở Discovery (đã quyết Làm ngay / Không làm) — không chấm lại");
  }
  const bots = (await canPlanBotsBySpace([item.spaceId])).get(item.spaceId) ?? [];
  if (discoveryOwnerBot({ projectPlannerId: item.discoveryProject?.plannerId ?? null }, bots) !== session.user.id) {
    throw new AgentApiError(403, "Bot không phải Agent PO chấm mục này (Agent lên plan của dự án, hoặc bot lên plan đầu tiên của space)");
  }
  let score: DiscoveryScore;
  try {
    score = parseDiscoveryScore(body);
  } catch (err) {
    throw new AgentApiError(400, err instanceof Error ? err.message : "Điểm Discovery không hợp lệ");
  }
  const scoredAt = new Date();
  await db.workItem.update({
    where: { id },
    data: {
      discoveryImpact: score.impact,
      discoveryReach: score.reach,
      discoveryEffort: score.effort,
      discoveryReasons: score.reasons,
      discoveryScoredAt: scoredAt,
      discoveryScoredById: session.user.id,
    },
    select: { id: true },
  });
  revalidatePath(`/spaces/${item.spaceId}`, "layout");
  return { code: code.toUpperCase(), score, priority: discoveryPriority(score), scoredAt: scoredAt.toISOString() };
}
