import "server-only";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isId, type AuthzSession } from "@/lib/authz";
import { AgentApiError } from "@/lib/agent/api";
import { canPlanBotWhere } from "@/lib/agent/discovery-facts";
import { htmlToText } from "@/lib/agent/markdown";
import { taskCode } from "@/lib/agent/tasks";
import {
  clip,
  FEEDBACK_OPEN_STATUSES,
  feedbackScoreBlocker,
  isFeedbackOwnerBot,
  parseFeedbackLimit,
  parseFeedbackScore,
  readScoreReasons,
  type FeedbackScoreInput,
} from "@/lib/feedback-po";
import { feedbackBoardSpaceKeys } from "@/lib/feedback-space";
import { FEEDBACK_SCALE_DEFAULTS, FEEDBACK_SCALE_KEYS, type FeedbackScaleKey } from "@/lib/feedback-scales";
import { isFeedbackAdmin, loadFeedbackBox } from "@/lib/feedback-box";
import { feedbackBoxCounts, parseFeedbackBoxFilter } from "@/lib/feedback-box-model";

// Bảng Feedback cho Agent PO (docs/superpowers/specs/2026-11-11-feedback-po-score-design.md):
//  - GET /feedback?scope=score — "hàng chấm": mục trên bảng Feedback chưa quyết, chưa ai chấm, hoặc bot chấm lần cuối mà NGƯỜI bình
//    luận / thêm insight sau đó (luật thuần needsFeedbackScore — lib/feedback-po.ts; câu SQL dưới viết lại đúng luật đó);
//  - PUT /feedback/<id>/score — ghi điểm + lý do + spec;
//  - /pending: `feedback` = số mục hàng chấm.
// Chỉ token canPlan, và chỉ 1 bot làm cho toàn bộ bảng (feedbackOwnerBot) — bot KHÔNG cần là thành viên space (owner quyết: PO đọc / ghi
// bảng Feedback qua API riêng này), nên không lọc theo quyền xem space như Discovery.

const DESCRIPTION_MAX = 4000;
const NOTE_MAX = 500;
const NOTES_PER_ITEM = 10;
/** Trần số mục hàng chấm khi đếm cho /pending (bảng chỉ vài chục mục — dư nhiều). */
const COUNT_MAX = 200;

function assertCanPlan(canPlan: boolean): void {
  if (!canPlan) throw new AgentApiError(403, "Chỉ token canPlan (Agent PO) làm việc với bảng Feedback");
}

/** Bot canPlan còn hạn (mọi space) — để chọn bot làm cho bảng Feedback. */
async function canPlanBots() {
  return db.user.findMany({ where: canPlanBotWhere(new Date()), select: { id: true, username: true } });
}

async function isOwnerBot(botId: string): Promise<boolean> {
  return isFeedbackOwnerBot(botId, await canPlanBots());
}

/** "Là bot" = có agent_token (cùng phép thử với Discovery). */
const isBotSql = (userIdColumn: Prisma.Sql) => Prisma.sql`EXISTS (SELECT 1 FROM "agent_token" t WHERE t."userId" = ${userIdColumn})`;

/**
 * Điều kiện hàng chấm (mục `i` join space `s`) — đúng luật needsFeedbackScore: chưa ai chấm; hoặc người chấm lần cuối là bot VÀ có bình
 * luận / insight của NGƯỜI tạo sau lần chấm. Người chấm tay (hoặc người chấm đã bị xoá — scoredById null) → không bao giờ.
 */
function queueWhere(spaceKey: string | undefined, boardKeys: readonly string[]): Prisma.Sql {
  return Prisma.sql`
    i."feedbackType" IS NOT NULL
    AND i."archivedAt" IS NULL
    AND i."status"::text IN (${Prisma.join([...FEEDBACK_OPEN_STATUSES])})
    AND s."key" = ANY(${[...boardKeys]}::text[])
    AND (${spaceKey?.toUpperCase() ?? null}::text IS NULL OR s."key" = ${spaceKey?.toUpperCase() ?? null}::text)
    AND (
      i."scoredAt" IS NULL
      OR (
        ${isBotSql(Prisma.sql`i."scoredById"`)}
        AND (
          EXISTS (
            SELECT 1 FROM "comment" c
            WHERE c."ideaId" = i."id" AND c."createdAt" > i."scoredAt" AND NOT ${isBotSql(Prisma.sql`c."authorId"`)}
          )
          OR EXISTS (
            SELECT 1 FROM "idea_insight" n
            WHERE n."ideaId" = i."id" AND n."createdAt" > i."scoredAt" AND NOT ${isBotSql(Prisma.sql`n."authorId"`)}
          )
        )
      )
    )`;
}

/** Id hàng chấm, theo thứ tự: chưa chấm trước, rồi lần chấm cũ nhất, rồi mục cũ nhất. */
async function queueIds(spaceKey: string | undefined, limit: number): Promise<string[]> {
  const boardKeys = await feedbackBoardSpaceKeys();
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT i."id"
    FROM "idea" i
    JOIN "space" s ON s."id" = i."spaceId"
    WHERE ${queueWhere(spaceKey, boardKeys)}
    ORDER BY i."scoredAt" ASC NULLS FIRST, i."createdAt" ASC, i."id" ASC
    LIMIT ${limit}`;
  return rows.map((r) => r.id);
}

const ITEM_SELECT = {
  id: true,
  title: true,
  description: true,
  feedbackType: true,
  status: true,
  category: true,
  createdAt: true,
  reach: true,
  impact: true,
  effort: true,
  scoredAt: true,
  scoreReasons: true,
  specMd: true,
  space: { select: { key: true } },
  product: { select: { name: true } },
  epic: { select: { title: true, taskNumber: true, space: { select: { key: true } } } },
  createdBy: { select: { name: true, username: true } },
  insights: {
    orderBy: { createdAt: "desc" },
    take: NOTES_PER_ITEM,
    select: { content: true, source: true, link: true, createdAt: true },
  },
  // Chỉ bình luận của NGƯỜI (bỏ bot) — dữ liệu người nhập, bộ chạy rào lại.
  comments: {
    where: { author: { agentTokens: { none: {} } } },
    orderBy: { createdAt: "desc" },
    take: NOTES_PER_ITEM,
    select: { content: true, createdAt: true, author: { select: { name: true, username: true } } },
  },
} satisfies Prisma.IdeaSelect;
type ItemRow = Prisma.IdeaGetPayload<{ select: typeof ITEM_SELECT }>;

function toApiItem(r: ItemRow) {
  return {
    id: r.id,
    space: r.space?.key ?? "",
    kind: r.feedbackType,
    status: r.status,
    title: r.title,
    description: r.description ? clip(htmlToText(r.description), DESCRIPTION_MAX) : "",
    product: r.product?.name ?? null,
    theme: r.category,
    epic: r.epic ? { code: taskCode(r.epic), title: r.epic.title } : null,
    reporter: r.createdBy.name ?? r.createdBy.username,
    createdAt: r.createdAt.toISOString(),
    reach: r.reach,
    impact: r.impact,
    effort: r.effort,
    scoredAt: r.scoredAt?.toISOString() ?? null,
    reasons: readScoreReasons(r.scoreReasons),
    spec: r.specMd,
    // Mới nhất 10 cái, trả cũ → mới (đọc theo thời gian).
    insights: [...r.insights].reverse().map((n) => ({
      content: clip(htmlToText(n.content), NOTE_MAX),
      source: n.source,
      link: n.link,
      createdAt: n.createdAt.toISOString(),
    })),
    comments: [...r.comments].reverse().map((c) => ({
      author: c.author.name ?? c.author.username,
      text: clip(htmlToText(c.content), NOTE_MAX),
      createdAt: c.createdAt.toISOString(),
    })),
  };
}

/** Thang điểm từng space: mô tả cột trong Field settings của space, trống → mô tả mặc định. */
async function scalesOf(spaceKeys: readonly string[]): Promise<Record<string, Record<FeedbackScaleKey, string>>> {
  const out: Record<string, Record<FeedbackScaleKey, string>> = {};
  if (spaceKeys.length === 0) return out;
  const rows = await db.feedbackFieldSetting.findMany({
    where: { space: { key: { in: [...spaceKeys] } }, key: { in: [...FEEDBACK_SCALE_KEYS] } },
    select: { key: true, description: true, space: { select: { key: true } } },
  });
  for (const spaceKey of spaceKeys) {
    const custom = (k: FeedbackScaleKey) => rows.find((r) => r.space.key === spaceKey && r.key === k)?.description?.trim();
    out[spaceKey] = {
      reach: custom("reach") || FEEDBACK_SCALE_DEFAULTS.reach,
      impact: custom("impact") || FEEDBACK_SCALE_DEFAULTS.impact,
      effort: custom("effort") || FEEDBACK_SCALE_DEFAULTS.effort,
    };
  }
  return out;
}

/** GET /api/agent/v1/feedback?scope=score[&space=KEY][&limit=N] → { items, scales }. Bot canPlan khác bot làm → danh sách rỗng. */
export async function listFeedbackForAgent(
  session: AuthzSession,
  opts: { scope: string | null; spaceKey?: string; limit: string | null; canPlan: boolean },
) {
  assertCanPlan(opts.canPlan);
  if (opts.scope !== "score") throw new AgentApiError(400, `scope phải là "score" hoặc "inbox"`);
  let limit: number;
  try {
    limit = parseFeedbackLimit(opts.limit);
  } catch (err) {
    throw new AgentApiError(400, err instanceof Error ? err.message : "limit không hợp lệ");
  }
  if (!(await isOwnerBot(session.user.id))) return { items: [], scales: {} };
  const ids = await queueIds(opts.spaceKey, limit);
  if (ids.length === 0) return { items: [], scales: {} };
  const rows = await db.idea.findMany({ where: { id: { in: ids } }, select: ITEM_SELECT });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const items = ids.flatMap((id) => byId.get(id) ?? []).map(toApiItem);
  const scales = await scalesOf([...new Set(items.map((it) => it.space).filter(Boolean))]);
  return { items, scales };
}

/**
 * GET /api/agent/v1/feedback?scope=inbox[&box=new,in_progress,done,rejected][&limit=N] — Hộp góp ý (OGS-265) cho agent chia thành việc.
 * Chỉ token canPlan hoặc tài khoản CEO/Admin (403). `box` = trạng thái hộp (quy đổi từ trạng thái Discovery — lib/feedback-box-model.ts),
 * nhiều giá trị cách nhau dấu phẩy; trống = mọi trạng thái; sai → 400. Mới nhất trước. Đọc không đánh dấu đã xem.
 * → { items: [{ id, space, kind, status, box, title, description, reporter, createdAt, seenAt, workItem }], counts: { all, unseen, new,
 *    in_progress, done, rejected } } (counts tính trên cả hộp, trước khi lọc).
 */
export async function listFeedbackInboxForAgent(session: AuthzSession, opts: { box: string | null; limit: string | null; canPlan: boolean }) {
  if (!opts.canPlan && !(await isFeedbackAdmin(session))) throw new AgentApiError(403, "Chỉ token canPlan hoặc tài khoản CEO/Admin đọc được Hộp góp ý");
  let limit: number;
  let boxes: ReturnType<typeof parseFeedbackBoxFilter>;
  try {
    limit = parseFeedbackLimit(opts.limit);
    boxes = parseFeedbackBoxFilter(opts.box);
  } catch (err) {
    throw new AgentApiError(400, err instanceof Error ? err.message : "Tham số không hợp lệ");
  }
  const all = await loadFeedbackBox(session);
  const items = (boxes ? all.filter((it) => boxes.includes(it.box)) : all).slice(0, limit).map((it) => ({
    id: it.id,
    space: it.space?.key ?? "",
    kind: it.kind,
    status: it.status,
    box: it.box,
    title: it.title,
    description: it.description ? clip(htmlToText(it.description), DESCRIPTION_MAX) : "",
    reporter: it.sender.name,
    createdAt: it.createdAt,
    seenAt: it.seenAt,
    workItem: it.workItem?.code ?? null,
  }));
  return { items, counts: feedbackBoxCounts(all) };
}

/** Số mục hàng chấm cho /pending (`feedback`) — 0 nếu không phải token canPlan của bot làm. */
export async function countFeedbackWork(session: AuthzSession, canPlan: boolean): Promise<number> {
  if (!canPlan || !(await isOwnerBot(session.user.id))) return 0;
  const boardKeys = await feedbackBoardSpaceKeys();
  const rows = await db.$queryRaw<{ n: number }[]>`
    SELECT COUNT(*)::int AS n FROM (
      SELECT 1 FROM "idea" i JOIN "space" s ON s."id" = i."spaceId"
      WHERE ${queueWhere(undefined, boardKeys)}
      LIMIT ${COUNT_MAX}
    ) q`;
  return rows[0]?.n ?? 0;
}

const NOT_FOUND = "Mục Feedback không tồn tại, đã lưu trữ hoặc không thuộc bảng Feedback";

/**
 * PUT /feedback/<id>/score — Agent PO ghi điểm + lý do + spec. Chỉ token canPlan của bot làm (403); mục phải trên bảng Feedback, chưa lưu
 * trữ (404), chưa quyết và người chưa chấm tay (409). Body sai → 400. Không đổi Status / tiêu đề / mô tả.
 */
export async function scoreFeedbackForAgent(session: AuthzSession, rawId: string, body: unknown, canPlan: boolean) {
  assertCanPlan(canPlan);
  const botId = session.user.id;
  if (!(await isOwnerBot(botId))) {
    throw new AgentApiError(403, "Bot không phải Agent PO chấm bảng Feedback (bot lên plan có username nhỏ nhất làm việc này)");
  }
  if (!isId(rawId)) throw new AgentApiError(404, NOT_FOUND);
  const item = await db.idea.findFirst({
    where: { id: rawId, feedbackType: { not: null }, archivedAt: null, space: { key: { in: await feedbackBoardSpaceKeys() } } },
    select: { id: true, spaceId: true, status: true, scoredAt: true, scoredBy: { select: { agentTokens: { select: { id: true }, take: 1 } } } },
  });
  if (!item?.spaceId) throw new AgentApiError(404, NOT_FOUND);
  const blocker = feedbackScoreBlocker({ status: item.status, scoredAt: item.scoredAt, scoredByBot: (item.scoredBy?.agentTokens.length ?? 0) > 0 });
  if (blocker) throw new AgentApiError(409, blocker);
  let input: FeedbackScoreInput;
  try {
    input = parseFeedbackScore(body);
  } catch (err) {
    throw new AgentApiError(400, err instanceof Error ? err.message : "Điểm Feedback không hợp lệ");
  }
  const now = new Date();
  // Ghi có điều kiện: người vừa chấm tay / vừa quyết giữa lúc kiểm và lúc ghi → không ghi đè (409), không có cửa sổ giẫm nhau.
  const written = await db.idea.updateMany({
    where: {
      id: item.id,
      status: { in: [...FEEDBACK_OPEN_STATUSES] },
      OR: [{ scoredAt: null }, { scoredBy: { agentTokens: { some: {} } } }],
    },
    data: {
      reach: input.reach,
      impact: input.impact,
      effort: input.effort,
      scoreReasons: input.reasons,
      specMd: input.spec,
      specAt: now,
      scoredAt: now,
      scoredById: botId,
    },
  });
  if (written.count === 0) throw new AgentApiError(409, "Mục vừa được người chấm tay hoặc quyết — PO không ghi đè");
  revalidatePath(`/spaces/${item.spaceId}/feedback`);
  revalidatePath(`/spaces/${item.spaceId}/projects`, "layout"); // tab Discovery của dự án (bảng nhúng)
  return { ok: true };
}
