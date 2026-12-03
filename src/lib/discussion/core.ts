import "server-only";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError, actionErrorMessage } from "@/lib/action-error";
import { assertSpaceAccess, canAccessSpace, isId, listReadableSpaceIds } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { isAgentCaller } from "@/lib/projects/plan-review";
import { isFeedbackBoardSpaceKey } from "@/lib/feedback-space";
import { addStoryToDiscovery } from "@/lib/discussion/add";
import { createSummaryFile, refreshSummaryFile } from "@/lib/discussion/memory";
import {
  absoluteUrl,
  discoveryItemPath,
  discussionPath,
  feedbackLabel,
  sourceLine,
  validateDiscussionContent,
  validateStoryPatch,
  type MemoryStoryRow,
} from "@/lib/discussion/model";
import { assertDiscoverySpace, resolveDiscoveryTarget, targetLabel, type DiscoveryTarget } from "@/lib/discussion/target";
import type {
  DecideResult,
  DiscoveryKind,
  DiscussionDetail,
  DiscussionPriority,
  DiscussionSessionSummary,
  DiscussionStoryStatus,
  DiscussionStoryView,
} from "@/lib/discussion/types";

// Lõi phiên trao đổi với Claude (spec docs/superpowers/specs/2026-11-23-voice-discussion-discovery-design.md) — dùng chung server actions
// (src/actions/discussions.ts) + connector MCP (src/lib/mcp/tools.ts). Quyền (quyết định 3): xem phiên = đọc được space đích; tạo phiên /
// quyết / sửa / ẩn = "issue.create" của space đích (như nút Add của Discovery); bot (role SYSTEM / token agent) không ghi.
// Phiên rời khung "Đề xuất từ trao đổi với Claude" khi: người bấm Ẩn (hiddenAt), hết US chờ, hoặc quá 30 ngày (tính lúc đọc).

export const DISCUSSION_NOT_FOUND = "Phiên trao đổi không tồn tại hoặc bạn không xem được";
const BOT_DENIED = "Bot không dùng được phiên trao đổi với Claude";
export const DISCUSSION_VISIBLE_DAYS = 30;
const LIST_MAX = 50;

const osBase = (): string | undefined => process.env.MCP_PUBLIC_URL || process.env.NEXTAUTH_URL;

async function assertHuman(session: AuthSession): Promise<void> {
  if (session.user.role === "SYSTEM" || (await isAgentCaller(session))) throw new ActionError(BOT_DENIED);
}

const SESSION_SELECT = {
  id: true,
  spaceId: true,
  projectId: true,
  productId: true,
  title: true,
  summaryMd: true,
  memoryFileId: true,
  createdAt: true,
  hiddenAt: true,
  space: { select: { key: true, name: true, type: true } },
  project: { select: { id: true, name: true } },
  product: { select: { id: true, name: true } },
  createdBy: { select: { name: true } },
} satisfies Prisma.DiscussionSessionSelect;

const STORY_SELECT = {
  id: true,
  position: true,
  title: true,
  story: true,
  acceptance: true,
  priority: true,
  status: true,
  discoveryRef: true,
  discoveryKind: true,
  decidedAt: true,
  decidedBy: { select: { name: true } },
} satisfies Prisma.DiscussionStorySelect;

type SessionRow = Prisma.DiscussionSessionGetPayload<{ select: typeof SESSION_SELECT }>;
type StoryRow = Prisma.DiscussionStoryGetPayload<{ select: typeof STORY_SELECT }>;

const isFeedbackSpace = (row: SessionRow): boolean => isFeedbackBoardSpaceKey(row.space.key);
const sessionPath = (row: SessionRow): string => discussionPath({ id: row.id, spaceId: row.spaceId, projectId: row.projectId, feedbackBoard: isFeedbackSpace(row) });
export const sessionUrl = (row: SessionRow): string => absoluteUrl(osBase(), sessionPath(row));

/** Phiên + kiểm đọc được space (không xem được = "không tồn tại", cùng 1 câu). */
async function loadSession(session: AuthSession, id: unknown): Promise<SessionRow> {
  if (!isId(id)) throw new ActionError(DISCUSSION_NOT_FOUND);
  const row = await db.discussionSession.findUnique({ where: { id }, select: SESSION_SELECT });
  if (!row || !(await canAccessSpace(session, row.spaceId))) throw new ActionError(DISCUSSION_NOT_FOUND);
  return row;
}

/** Space đích của phiên — tạo được mục (như nút Add) + vẫn Discovery được. */
async function targetOf(session: AuthSession, row: SessionRow): Promise<DiscoveryTarget> {
  const space = await assertDiscoverySpace(session, row.spaceId);
  return {
    spaceId: space.id,
    spaceKey: space.key,
    spaceName: space.name,
    kind: space.kind,
    projectId: row.projectId,
    projectName: row.project?.name ?? null,
    productId: row.productId,
    productName: row.product?.name ?? null,
  };
}

const asPriority = (p: string): DiscussionPriority => (p === "HIGH" || p === "LOW" ? p : "MEDIUM");
const asStatus = (s: string): DiscussionStoryStatus => (s === "ADDED" || s === "DROPPED" ? s : "PENDING");
const asKind = (k: string | null): DiscoveryKind | null => (k === "feedback" || k === "work_item" ? k : null);

/** Nhãn mục Discovery đã tạo: mã việc (EXC-12) / Feedback "…" (mục đã xoá → nhãn theo tiêu đề US). */
async function discoveryLabels(stories: readonly StoryRow[]): Promise<Map<string, string>> {
  const added = stories.filter((s) => s.status === "ADDED" && s.discoveryRef);
  const itemIds = added.filter((s) => s.discoveryKind === "work_item").map((s) => s.discoveryRef as string);
  const items = itemIds.length
    ? await db.workItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, taskNumber: true, space: { select: { key: true } } } })
    : [];
  const keyOf = new Map(items.map((i) => [i.id, i.space && i.taskNumber != null ? `${i.space.key}-${i.taskNumber}` : null]));
  return new Map(
    added.map((s) => [
      s.id,
      s.discoveryKind === "work_item" ? (keyOf.get(s.discoveryRef as string) ?? s.title) : feedbackLabel(s.title),
    ]),
  );
}

function toView(row: SessionRow, s: StoryRow, labels: ReadonlyMap<string, string>): DiscussionStoryView {
  const kind = asKind(s.discoveryKind);
  return {
    id: s.id,
    position: s.position,
    title: s.title,
    story: s.story,
    acceptance: s.acceptance,
    priority: asPriority(s.priority),
    status: asStatus(s.status),
    discovery:
      s.status === "ADDED" && kind && s.discoveryRef
        ? { kind, label: labels.get(s.id) ?? feedbackLabel(s.title), href: discoveryItemPath(kind, row.spaceId, s.discoveryRef) }
        : null,
    decidedBy: s.decidedBy?.name ?? null,
    decidedAt: s.decidedAt?.toISOString() ?? null,
  };
}

const toMemoryRows = (views: readonly DiscussionStoryView[]): MemoryStoryRow[] =>
  views.map((v) => ({ position: v.position, title: v.title, story: v.story, acceptance: v.acceptance, priority: v.priority, status: v.status, label: v.discovery?.label ?? null }));

async function storyViews(row: SessionRow): Promise<DiscussionStoryView[]> {
  const stories = await db.discussionStory.findMany({ where: { sessionId: row.id }, orderBy: { position: "asc" }, select: STORY_SELECT });
  const labels = await discoveryLabels(stories);
  return stories.map((s) => toView(row, s, labels));
}

function revalidateSpace(spaceId: string): void {
  // Tab Discovery / bảng Feedback / trang dự án (đều dưới layout space).
  revalidatePath(`/spaces/${spaceId}`, "layout");
}

// ---------- Tạo ----------

export interface CreateDiscussionInput {
  projectId?: string | null;
  productId?: string | null;
  /** Mã space khi sản phẩm có nhiều space Discovery (câu trả lời của người sau khi Claude hỏi lại). */
  spaceKey?: string | null;
  title: unknown;
  summary: unknown;
  stories: unknown;
}

export interface CreatedDiscussion {
  id: string;
  spaceId: string;
  spaceKey: string;
  /** "dự án X" / "sản phẩm Y". */
  target: string;
  /** Link tuyệt đối mở sẵn hộp duyệt. */
  url: string;
  stories: { id: string; position: number; title: string }[];
  memoryFileId: string | null;
}

/** Lưu phiên + US (1 transaction) rồi tạo file tóm tắt (best-effort). Người nói = người gọi. */
export async function createDiscussion(session: AuthSession, input: CreateDiscussionInput): Promise<CreatedDiscussion> {
  await assertHuman(session);
  const content = validateDiscussionContent(input);
  const target = await resolveDiscoveryTarget(session, input);
  const row = await db.discussionSession.create({
    data: {
      spaceId: target.spaceId,
      projectId: target.projectId,
      productId: target.productId,
      title: content.title,
      summaryMd: content.summary,
      createdById: session.user.id,
      stories: { create: content.stories.map((s, i) => ({ position: i + 1, title: s.title, story: s.story, acceptance: s.acceptance, priority: s.priority })) },
    },
    select: { ...SESSION_SELECT, stories: { orderBy: { position: "asc" }, select: { id: true, position: true, title: true } } },
  });
  const url = sessionUrl(row);
  const memoryFileId = await createSummaryFile(
    session,
    row.id,
    { projectId: target.projectId, productId: target.productId },
    {
      title: content.title,
      summary: content.summary,
      createdAt: row.createdAt,
      speaker: row.createdBy.name ?? "Không rõ",
      project: target.projectName,
      product: target.productName,
      link: url,
      stories: content.stories.map((s, i) => ({ ...s, position: i + 1, status: "PENDING" })),
    },
  );
  revalidateSpace(target.spaceId);
  return { id: row.id, spaceId: target.spaceId, spaceKey: target.spaceKey, target: targetLabel(target), url, stories: row.stories, memoryFileId };
}

// ---------- Quyết ----------

const unique = (ids: unknown): string[] => {
  if (ids === undefined || ids === null) return [];
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string")) throw new ActionError("Danh sách US không hợp lệ");
  return [...new Set(ids as string[])];
};

function alreadyDecided(status: string): string {
  return status === "ADDED" ? "đã đưa vào Discovery trước đó" : "đã bỏ trước đó";
}

async function revertClaim(storyId: string): Promise<void> {
  await db.discussionStory.updateMany({ where: { id: storyId, status: "ADDED", discoveryRef: null }, data: { status: "PENDING", decidedById: null, decidedAt: null } });
}

/**
 * Đưa US (theo id) vào Discovery / bỏ (quyết định 3, 5): PENDING → ADDED giữ chỗ bằng 1 câu UPDATE có điều kiện (2 người bấm cùng lúc chỉ 1
 * người tạo mục), tạo mục qua addStoryToDiscovery, lỗi → trả về PENDING; PENDING → DROPPED trong 1 transaction. Id lạ / đã quyết / vừa
 * đưa vừa bỏ → bỏ qua + báo, không huỷ cả lệnh. Cập nhật file tóm tắt best-effort.
 */
export async function decideStories(session: AuthSession, sessionId: string, input: { add: unknown; drop: unknown }): Promise<DecideResult> {
  await assertHuman(session);
  const row = await loadSession(session, sessionId);
  const target = await targetOf(session, row);
  const addIds = unique(input.add);
  const dropIds = unique(input.drop);
  if (addIds.length + dropIds.length === 0) throw new ActionError("Chưa chọn US nào");
  const stories = await db.discussionStory.findMany({ where: { sessionId: row.id }, select: STORY_SELECT });
  const byId = new Map(stories.map((s) => [s.id, s]));
  const result: DecideResult = { added: [], dropped: [], skipped: [], pendingLeft: 0 };
  const both = new Set(addIds.filter((id) => dropIds.includes(id)));
  const skip = (storyId: string, reason: string) => result.skipped.push({ storyId, position: byId.get(storyId)?.position ?? null, reason });
  const eligible = (id: string): StoryRow | null => {
    const s = byId.get(id);
    if (!s) skip(id, "không có trong phiên này");
    else if (s.status !== "PENDING") skip(id, alreadyDecided(s.status));
    else return s;
    return null;
  };
  for (const id of both) skip(id, "vừa chọn đưa vào vừa chọn bỏ — chưa làm gì");
  const toAdd = addIds.filter((id) => !both.has(id)).map(eligible).filter((s): s is StoryRow => s !== null);
  const toDrop = dropIds.filter((id) => !both.has(id)).map(eligible).filter((s): s is StoryRow => s !== null);
  const source = sourceLine({ createdAt: row.createdAt, speaker: row.createdBy.name ?? "Không rõ", link: sessionUrl(row) });

  for (const s of [...toAdd].sort((a, b) => a.position - b.position)) {
    const claimed = await db.discussionStory.updateMany({ where: { id: s.id, status: "PENDING" }, data: { status: "ADDED", decidedById: session.user.id, decidedAt: new Date() } });
    if (claimed.count === 0) {
      skip(s.id, "vừa được người khác quyết");
      continue;
    }
    let item: Awaited<ReturnType<typeof addStoryToDiscovery>>;
    try {
      // Đọc lại sau khi giữ chỗ: người vừa sửa chữ giữa lúc đọc danh sách và lúc giữ chỗ → dùng bản mới nhất.
      const fresh = (await db.discussionStory.findUnique({ where: { id: s.id }, select: STORY_SELECT })) ?? s;
      item = await addStoryToDiscovery(target, fresh, source);
    } catch (err) {
      await revertClaim(s.id);
      if (!(err instanceof ActionError)) console.error("[discussion] không đưa được US vào Discovery", err);
      skip(s.id, err instanceof ActionError ? actionErrorMessage(err, err.message) : "lỗi máy chủ, thử lại sau");
      continue;
    }
    // Mục đã tạo → giữ ADDED (không trả về PENDING nữa, tránh tạo trùng khi bấm lại). Ghi link lỗi → chỉ log, vẫn báo đã đưa (mục có
    // thật trong Discovery) và làm tiếp các US còn lại.
    await db.discussionStory.update({ where: { id: s.id }, data: { discoveryRef: item.ref, discoveryKind: item.kind } }).catch((err: unknown) => {
      console.error("[discussion] đã tạo mục Discovery nhưng không ghi được link vào US", s.id, item.ref, err);
    });
    result.added.push({ storyId: s.id, position: s.position, label: item.label, href: item.path });
  }

  if (toDrop.length > 0) {
    const now = new Date();
    const counts = await db.$transaction(
      toDrop.map((s) => db.discussionStory.updateMany({ where: { id: s.id, status: "PENDING" }, data: { status: "DROPPED", decidedById: session.user.id, decidedAt: now } })),
    );
    toDrop.forEach((s, i) => (counts[i].count > 0 ? result.dropped.push({ storyId: s.id, position: s.position }) : skip(s.id, "vừa được người khác quyết")));
  }

  const views = await storyViews(row);
  result.pendingLeft = views.filter((v) => v.status === "PENDING").length;
  await refreshSummaryFile(row.memoryFileId, toMemoryRows(views));
  revalidateSpace(row.spaceId);
  return result;
}

// ---------- Đọc ----------

async function summaries(where: Prisma.DiscussionSessionWhereInput, take: number): Promise<DiscussionSessionSummary[]> {
  const rows = await db.discussionSession.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      title: true,
      createdAt: true,
      createdBy: { select: { name: true } },
      project: { select: { id: true, name: true } },
      product: { select: { id: true, name: true } },
      stories: { select: { status: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    createdAt: r.createdAt.toISOString(),
    createdBy: r.createdBy.name ?? "Không rõ",
    project: r.project,
    product: r.product,
    pendingCount: r.stories.filter((s) => s.status === "PENDING").length,
    totalCount: r.stories.length,
  }));
}

const visibleSince = (now: Date): Date => new Date(now.getTime() - DISCUSSION_VISIBLE_DAYS * 86_400_000);

/** Khung "Đề xuất từ trao đổi với Claude" của 1 space (lọc dự án khi ở trang dự án): phiên chưa ẩn, ≤ 30 ngày, còn US chờ. */
export async function listSpaceDiscussions(session: AuthSession, input: { spaceId: unknown; projectId?: unknown }): Promise<DiscussionSessionSummary[]> {
  const spaceId = await assertSpaceAccess(session, input.spaceId, "read");
  const projectId = input.projectId === undefined || input.projectId === null || input.projectId === "" ? null : input.projectId;
  if (projectId !== null && !isId(projectId)) throw new ActionError("Dự án không hợp lệ");
  return summaries(
    { spaceId, hiddenAt: null, createdAt: { gte: visibleSince(new Date()) }, stories: { some: { status: "PENDING" } }, ...(projectId ? { projectId } : {}) },
    LIST_MAX,
  );
}

export interface RecentDiscussionFilter {
  projectId?: string | null;
  productId?: string | null;
  pendingOnly: boolean;
  limit: number;
}

/** list_discussions (MCP): phiên gần đây (≤ 30 ngày, chưa ẩn) ở mọi space người gọi đọc được, lọc dự án / sản phẩm, mặc định còn US chờ. */
export async function listRecentDiscussions(session: AuthSession, f: RecentDiscussionFilter): Promise<(DiscussionSessionSummary & { url: string; pending: { position: number; title: string }[] })[]> {
  const readable = await listReadableSpaceIds(session);
  const rows = await db.discussionSession.findMany({
    where: {
      ...(readable === "ALL" ? {} : { spaceId: { in: readable } }),
      hiddenAt: null,
      createdAt: { gte: visibleSince(new Date()) },
      ...(f.projectId ? { projectId: f.projectId } : {}),
      ...(f.productId ? { productId: f.productId } : {}),
      ...(f.pendingOnly ? { stories: { some: { status: "PENDING" } } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: f.limit,
    select: { ...SESSION_SELECT, stories: { orderBy: { position: "asc" }, select: { position: true, title: true, status: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    createdAt: r.createdAt.toISOString(),
    createdBy: r.createdBy.name ?? "Không rõ",
    project: r.project,
    product: r.product,
    pendingCount: r.stories.filter((s) => s.status === "PENDING").length,
    totalCount: r.stories.length,
    url: sessionUrl(r),
    pending: r.stories.filter((s) => s.status === "PENDING").map((s) => ({ position: s.position, title: s.title })),
  }));
}

/** Hộp duyệt: tóm tắt + mọi US (kể cả đã quyết). canDecide = người (không bot) tạo được mục ở space đích. */
export async function getDiscussionDetail(session: AuthSession, id: unknown): Promise<{ detail: DiscussionDetail; url: string; spaceKey: string }> {
  const row = await loadSession(session, id);
  const [stories, canCreate, bot] = await Promise.all([storyViews(row), canAccessSpace(session, row.spaceId, "create"), isAgentCaller(session)]);
  const detail: DiscussionDetail = {
    id: row.id,
    title: row.title,
    createdAt: row.createdAt.toISOString(),
    createdBy: row.createdBy.name ?? "Không rõ",
    project: row.project,
    product: row.product,
    pendingCount: stories.filter((s) => s.status === "PENDING").length,
    totalCount: stories.length,
    spaceId: row.spaceId,
    summaryMd: row.summaryMd,
    stories,
    canDecide: canCreate && !bot && session.user.role !== "SYSTEM",
  };
  return { detail, url: sessionUrl(row), spaceKey: row.space.key };
}

/** Nhãn "dự án X" / "sản phẩm Y" của phiên (câu đọc to). */
export function sessionTargetLabel(d: { project: { name: string } | null; product: { name: string } | null }): string {
  return targetLabel({ projectName: d.project?.name ?? null, productName: d.product?.name ?? null });
}

// ---------- Sửa / ẩn ----------

/** Sửa tại chỗ 1 US còn chờ (tiêu đề / story / tiêu chí / ưu tiên) — "issue.create" của space đích. */
export async function updateStory(session: AuthSession, input: { id: unknown } & Record<string, unknown>): Promise<void> {
  await assertHuman(session);
  if (!isId(input.id)) throw new ActionError("US không tồn tại");
  const story = await db.discussionStory.findUnique({ where: { id: input.id }, select: { id: true, sessionId: true, status: true } });
  if (!story) throw new ActionError("US không tồn tại");
  const row = await loadSession(session, story.sessionId);
  await targetOf(session, row);
  if (story.status !== "PENDING") throw new ActionError("US đã được quyết — không sửa được nữa");
  const patch = validateStoryPatch({ title: input.title, story: input.story, acceptance: input.acceptance, priority: input.priority });
  const { count } = await db.discussionStory.updateMany({ where: { id: story.id, status: "PENDING" }, data: patch });
  if (count === 0) throw new ActionError("US vừa được người khác quyết — không sửa được nữa");
  await refreshSummaryFile(row.memoryFileId, toMemoryRows(await storyViews(row)));
  revalidateSpace(row.spaceId);
}

/** "Ẩn phiên" khỏi khung đề xuất (US còn chờ giữ nguyên, mở lại bằng link). */
export async function hideSession(session: AuthSession, id: unknown): Promise<void> {
  await assertHuman(session);
  const row = await loadSession(session, id);
  await targetOf(session, row);
  if (row.hiddenAt) return;
  await db.discussionSession.update({ where: { id: row.id }, data: { hiddenAt: new Date() } });
  revalidateSpace(row.spaceId);
}
