"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { canViewGoalsUser, requireGoalViewer } from "@/lib/goal-access";
import { requireSales } from "@/lib/sales/access";
import { createNotification, createOrMergeNotification } from "@/lib/notify";
import { COMMENT_MERGE_WINDOW_MS, commentMessage, commentSubject, mentionTitle, noticeRecipients, watcherTitle } from "@/lib/comment-notify-model";
import { ActionError } from "@/lib/action-error";
import { assertId, canAccessSpace, isSystemAdmin, readableWorkItemWhere, spaceDeniedMessage, userHasPermission } from "@/lib/authz";
import { isFinCreatorItemInSpace } from "@/lib/tasks/fin-creator-server";
import { canUserSeeWorkItem } from "@/lib/permissions";
import { parseInput } from "@/lib/validations/goal";
import { hasRichContent } from "@/lib/rich-media";
import { isSilentBotCommentContent } from "@/lib/agent/pending";
import { workerItemLink } from "@/lib/my-work-item/my-work-item-link-server";

// Bình luận gắn với ĐÚNG 1 đối tượng cha. Quyền (docs/AUTHZ.md):
//  - Xem: xem được đối tượng cha — work item / subtask: thành viên space + security level; bug / test case:
//    thành viên space (bug / test case không thuộc space nào = QMS dùng chung, ai đăng nhập cũng xem); goal: RBAC
//    Goals (OGS-267: chỉ CEO — canViewGoalsUser); khách hàng: thành viên space CRM (requireSales).
//  - Viết: xem được cha + cha thuộc space → quyền "comment.create" của space (tự có khi được tạo / sửa work item —
//    IMPLIED_SPACE_PERMISSIONS; vai trò chỉ xem thì không). Cha không thuộc space (goal, bug / test case dùng chung): như xem.
//  - Sửa: chỉ tác giả (khi còn xem được cha). Xoá: tác giả, người có "comment.delete" trong space chứa cha (tự có với
//    "Quản trị space"), hoặc ADMIN.
//  - Thông báo (@mention, người theo dõi) chỉ gửi cho người xem được đối tượng cha.
// Chỉ nhận các cột cha ở COMMENT_PARENT_KEYS; dealId (CrmDeal ngừng dùng) vẫn còn trong kiểu nhưng bị từ chối.

type CommentParentKey = "bugId" | "testCaseId" | "workItemId" | "subtaskId" | "goalId" | "customerId";
/** `dealId` chỉ còn trong kiểu cho client cũ biên dịch được — server từ chối. */
export type CommentParent = Partial<Record<CommentParentKey | "dealId", string>>;

const COMMENT_PARENT_KEYS: readonly CommentParentKey[] = ["bugId", "testCaseId", "workItemId", "subtaskId", "goalId", "customerId"];
const RETIRED_PARENT_KEYS = ["dealId"] as const;
const COMMENT_NOT_FOUND = "Bình luận không tồn tại hoặc đã bị xoá";
const PARENT_NOT_FOUND = "Đối tượng của bình luận không tồn tại hoặc bạn không có quyền xem";
const DELETE_DENIED = "Chỉ người viết, người có quyền “Xoá bình luận của người khác” trong space hoặc ADMIN được xoá bình luận này";
const CONTENT_MAX = 20_000;
const PREVIEW_MAX = 120;

function stripHtml(html: string): string {
  // Hết đoạn / xuống dòng → khoảng trắng (đoạn trích thông báo không dính chữ của 2 đoạn vào nhau).
  return html.replace(/<\/(p|div|li|h[1-6])>|<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

const contentSchema = z
  .string({ error: "Nội dung bình luận không hợp lệ" })
  .max(CONTENT_MAX, `Bình luận tối đa ${CONTENT_MAX} ký tự`)
  // Chỉ 1 ảnh / video (chèn từ R2) cũng là bình luận hợp lệ.
  .refine(hasRichContent, "Bình luận không được để trống");

interface ParentRef {
  key: CommentParentKey;
  id: string;
}

/** Đối tượng cha đã qua kiểm quyền + dữ liệu cho thông báo. */
interface ParentScope {
  ref: ParentRef;
  /** Space chứa đối tượng; null = goal, hoặc bug / test case dùng chung. */
  spaceId: string | null;
  /** Work item chứa đối tượng (cha là work item / subtask) — để kiểm security level của người nhận thông báo. */
  workItemId: string | null;
  link: string | null;
  title: string;
  /** Mã hiển thị (EXC-1466) — tiêu đề thông báo nói rõ việc nào; null = không có mã (goal, bug, test case…). */
  code: string | null;
  /** Người theo dõi (assignee / reporter / người phụ trách / PIC…) được báo khi có bình luận mới — việc giao bot vẫn có người thật nghe. */
  watcherIds: (string | null)[];
  /** label = chữ đầu tiêu đề thông báo người theo dõi ("Bình luận mới"). */
  notice: { type: string; label: string } | null;
}

const isPresent = (v: unknown) => v !== undefined && v !== null && v !== "";

/** Đúng 1 id cha (không nhận cột đã ngừng dùng). Không có id nào → null. */
function parseParent(params: unknown): ParentRef | null {
  if (typeof params !== "object" || params === null) throw new ActionError("Đối tượng bình luận không hợp lệ");
  const record = params as Record<string, unknown>;
  if (RETIRED_PARENT_KEYS.some((key) => isPresent(record[key]))) throw new ActionError("Đối tượng bình luận không còn được hỗ trợ");
  const keys = COMMENT_PARENT_KEYS.filter((key) => isPresent(record[key]));
  if (keys.length === 0) return null;
  if (keys.length > 1) throw new ActionError("Bình luận chỉ gắn với 1 đối tượng");
  return { key: keys[0], id: assertId(record[keys[0]], "Mã đối tượng bình luận") };
}

const parentColumns = (ref: ParentRef) => ({ [ref.key]: ref.id }) as Partial<Record<CommentParentKey, string>>;
// OGS-242: thông báo bình luận về Task của người → màn việc gọn (workerItemLink); loại khác → trang việc trong không gian.
const workItemLink = workerItemLink;

/** Làm mới trang của đối tượng được bình luận. OGS-242: link có thể là màn việc gọn → làm mới cả trang việc trong không gian. */
function revalidateScope(scope: ParentScope | null): void {
  if (!scope) return;
  if (scope.link) revalidatePath(scope.link);
  if (scope.spaceId && scope.workItemId) revalidatePath(`/spaces/${scope.spaceId}/work-items/${scope.workItemId}`);
}
const codeOf = (key: string | null | undefined, n: number | null | undefined) => (key && n != null ? `${key}-${n}` : null);

async function resolveWorkItemParent(session: AuthSession, ref: ParentRef): Promise<ParentScope | null> {
  const item = await db.workItem.findFirst({
    where: { AND: [{ id: ref.id }, readableWorkItemWhere(session)] },
    select: { id: true, spaceId: true, title: true, assigneeId: true, reporterId: true, managerId: true, taskNumber: true, space: { select: { key: true } } },
  });
  if (!item) return null;
  return {
    ref, spaceId: item.spaceId, workItemId: item.id, link: await workItemLink(item.spaceId, item.id), title: item.title,
    code: codeOf(item.space?.key, item.taskNumber),
    watcherIds: [item.assigneeId, item.reporterId, item.managerId], notice: { type: "workitem_comment", label: "Bình luận mới" },
  };
}

async function resolveSubtaskParent(session: AuthSession, ref: ParentRef): Promise<ParentScope | null> {
  const sub = await db.subtask.findFirst({
    where: { id: ref.id, workItem: readableWorkItemWhere(session) },
    select: {
      title: true, assigneeId: true, reporterId: true, managerId: true, workItemId: true, taskNumber: true,
      workItem: { select: { spaceId: true, managerId: true, space: { select: { key: true } } } },
    },
  });
  if (!sub) return null;
  const spaceId = sub.workItem.spaceId;
  return {
    ref, spaceId, workItemId: sub.workItemId, link: await workItemLink(spaceId, sub.workItemId), title: sub.title,
    code: codeOf(sub.workItem.space?.key, sub.taskNumber),
    // Người phụ trách: của subtask, trống thì của việc cha (effectiveManager).
    watcherIds: [sub.assigneeId, sub.reporterId, sub.managerId ?? sub.workItem.managerId],
    notice: { type: "subtask_comment", label: "Bình luận mới (subtask)" },
  };
}

/** Bug / test case: thuộc space → phải đọc được space đó; không thuộc space nào → QMS dùng chung. */
async function resolveQmsParent(session: AuthSession, ref: ParentRef): Promise<ParentScope | null> {
  const record = ref.key === "bugId"
    ? await db.bug.findUnique({ where: { id: ref.id }, select: { title: true, spaceId: true, assigneeId: true, reporterId: true } })
    : await db.testCase.findUnique({ where: { id: ref.id }, select: { title: true, spaceId: true, assigneeId: true, createdById: true } });
  if (!record || (record.spaceId && !(await canAccessSpace(session, record.spaceId, "read")))) return null;
  const isBug = ref.key === "bugId";
  const second = "reporterId" in record ? record.reporterId : record.createdById;
  return {
    ref, spaceId: record.spaceId, workItemId: null, link: isBug ? `/bugs/${ref.id}` : `/test-cases/${ref.id}`,
    title: record.title, code: null, watcherIds: [record.assigneeId, second],
    notice: isBug ? { type: "bug_comment", label: "Bình luận mới (bug)" } : { type: "testcase_comment", label: "Bình luận mới (test case)" },
  };
}

async function resolveGoalParent(ref: ParentRef): Promise<ParentScope | null> {
  await requireGoalViewer(); // Thảo luận goal: ai xem được Goals (OGS-267: CEO có goals.view) thì bình luận được.
  const goal = await db.goal.findUnique({ where: { id: ref.id }, select: { title: true, ownerId: true } });
  if (!goal) return null;
  return {
    ref, spaceId: null, workItemId: null, link: `/goals/${ref.id}`, title: goal.title, code: null,
    watcherIds: [goal.ownerId], notice: { type: "goal_comment", label: "Bình luận mới (goal)" },
  };
}

/** Khách hàng: thành viên space CRM của khách (requireSales ném lỗi khi không phải). */
async function resolveCustomerParent(ref: ParentRef): Promise<ParentScope | null> {
  const customer = await db.crmCustomer.findUnique({ where: { id: ref.id }, select: { spaceId: true, name: true } });
  if (!customer) return null;
  const access = await requireSales(customer.spaceId);
  // OGS-174: bình luận hồ sơ khách theo cùng phạm vi mở hồ sơ (team / vai trò).
  if (!(await db.crmCustomer.count({ where: { AND: [{ id: ref.id }, access.customerWhere] } }))) return null;
  return {
    ref, spaceId: customer.spaceId, workItemId: null, link: `/spaces/${customer.spaceId}/customers/${ref.id}`,
    title: customer.name, code: null, watcherIds: [], notice: null,
  };
}

/** Đối tượng cha nếu người gọi xem được; null nếu không có / không xem được (goal / khách: helper riêng ném lỗi). */
async function resolveParent(session: AuthSession, ref: ParentRef): Promise<ParentScope | null> {
  switch (ref.key) {
    case "workItemId":
      return resolveWorkItemParent(session, ref);
    case "subtaskId":
      return resolveSubtaskParent(session, ref);
    case "bugId":
    case "testCaseId":
      return resolveQmsParent(session, ref);
    case "goalId":
      return resolveGoalParent(ref);
    case "customerId":
      return resolveCustomerParent(ref);
  }
}

/** Cha của 1 bình luận đã lưu (cột cha đầu tiên khác null). Bình luận cũ gắn với cột không còn hỗ trợ → null. */
async function resolveStoredParent(
  session: AuthSession,
  comment: Partial<Record<CommentParentKey, string | null>>,
): Promise<ParentScope | null> {
  const key = COMMENT_PARENT_KEYS.find((k) => comment[k]);
  return key ? resolveParent(session, { key, id: comment[key] as string }) : null;
}

/** Người nhận thông báo phải xem được đối tượng cha (không gửi nội dung cho người ngoài space / security level). */
async function canRecipientSee(userId: string, scope: ParentScope): Promise<boolean> {
  if (scope.ref.key === "goalId") return canViewGoalsUser(userId);
  if (scope.workItemId && !scope.spaceId) return false; // item không thuộc space nào: chỉ ADMIN xem, bỏ qua thông báo.
  if (scope.spaceId && !(await userHasPermission(userId, scope.spaceId, "read"))) return false;
  return !scope.workItemId || canUserSeeWorkItem(scope.workItemId, userId);
}

function parseMentions(content: string, users: { id: string; name: string }[]): string[] {
  const plain = stripHtml(content);
  const mentionedIds: string[] = [];
  for (const user of users) {
    // Match @FullName as a word boundary (avoids matching "@Alice" when user is "Al")
    const pattern = new RegExp(`@${user.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-zA-Z])`, "i");
    if (pattern.test(plain)) {
      mentionedIds.push(user.id);
    }
  }
  return mentionedIds;
}

function queueNotification(input: Parameters<typeof createNotification>[0], merge?: boolean): void {
  // merge: thông báo người theo dõi của cùng việc (cùng tiêu đề) còn chưa đọc trong 12 giờ → cập nhật dòng đó, không thêm dòng mới.
  const write = merge ? createOrMergeNotification(input, { prefix: "", withinMs: COMMENT_MERGE_WINDOW_MS }) : createNotification(input);
  after(
    write.catch((err: unknown) => {
      console.error("[comments] Không tạo được thông báo", input.type, err);
    }),
  );
}

/** Id bot trong `ids` (có token agent hoặc role SYSTEM) — bot không đọc thông báo. */
async function botIdsAmong(ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const bots = await db.user.findMany({
    where: { id: { in: [...ids] }, OR: [{ role: "SYSTEM" }, { agentTokens: { some: {} } }] },
    select: { id: true },
  });
  return new Set(bots.map((b) => b.id));
}

/**
 * @mention + người theo dõi đối tượng cha — mỗi người tối đa 1 thông báo, bỏ qua tác giả và người không xem được. Bình luận "🤖 AI · ĐÃ
 * NHẬN" / "🤖 PM-AI · ĐÃ ĐỌC" của bot vẫn đăng nhưng không báo ai (isSilentBotCommentContent).
 */
async function notifyComment(session: AuthSession, scope: ParentScope, content: string): Promise<void> {
  if (isSilentBotCommentContent(content)) return;
  const authorId = session.user.id;
  const users = await db.user.findMany({ where: { locked: false }, select: { id: true, name: true } });
  const mentionedAll = parseMentions(content, users).filter((uid) => uid !== authorId);
  const watcherAll = [...new Set(scope.watcherIds)].filter(
    (uid): uid is string => !!uid && uid !== authorId && !mentionedAll.includes(uid),
  );
  const botIds = await botIdsAmong([authorId, ...mentionedAll, ...watcherAll]);
  const { mentioned, watchers } = noticeRecipients({ authorIsBot: botIds.has(authorId), watcherIds: watcherAll, mentionedIds: mentionedAll, botIds });
  const [mentionOk, watcherOk] = await Promise.all([
    Promise.all(mentioned.map((uid) => canRecipientSee(uid, scope))),
    Promise.all(watchers.map((uid) => canRecipientSee(uid, scope))),
  ]);
  const authorName = session.user.name ?? "Ai đó";
  const subject = commentSubject(scope.code, scope.title);
  const message = commentMessage(authorName, stripHtml(content).slice(0, PREVIEW_MAX));
  mentioned.forEach((uid, i) => {
    if (!mentionOk[i]) return;
    queueNotification({ userId: uid, type: "mention", title: mentionTitle(authorName, subject), message, link: scope.link });
  });
  const notice = scope.notice;
  if (!notice) return;
  watchers.forEach((uid, i) => {
    if (!watcherOk[i]) return;
    queueNotification({ userId: uid, type: notice.type, title: watcherTitle(notice.label, subject), message, link: scope.link }, true);
  });
}

/**
 * Viết bình luận: cha thuộc space → "comment.create" (ADMIN luôn được); cha không thuộc space → xem được là viết được. OGS-235: nhóm Tài
 * chính bình luận được trên việc Finance mình tạo ở space HR & FIN mình không là thành viên (như sửa việc của mình).
 */
async function canWriteComment(session: AuthSession, scope: ParentScope): Promise<boolean> {
  if (!scope.spaceId || (await canAccessSpace(session, scope.spaceId, "comment.create"))) return true;
  return !!scope.workItemId && isFinCreatorItemInSpace(session, scope.spaceId, scope.workItemId);
}

/** Xoá bình luận của người khác: ADMIN, hoặc "comment.delete" trong space chứa cha. */
async function canModerateComments(session: AuthSession, scope: ParentScope | null): Promise<boolean> {
  if (isSystemAdmin(session)) return true;
  return !!scope?.spaceId && canAccessSpace(session, scope.spaceId, "comment.delete");
}

export async function addComment(data: { content: string } & CommentParent) {
  const session = await requireAuth();
  const content = parseInput(contentSchema, (data as { content?: unknown } | null)?.content);
  const ref = parseParent(data);
  // Comment không gắn đối tượng nào sẽ "mồ côi" (getComments không bao giờ trả về) → chặn từ đầu.
  if (!ref) throw new ActionError("Bình luận phải gắn với 1 đối tượng");
  const scope = await resolveParent(session, ref);
  if (!scope) throw new ActionError(PARENT_NOT_FOUND);
  if (!(await canWriteComment(session, scope))) throw new ActionError(spaceDeniedMessage("comment.create"));

  const comment = await db.comment.create({
    data: { content, authorId: session.user.id, ...parentColumns(ref) },
  });
  await notifyComment(session, scope, content);
  revalidateScope(scope);
  return comment;
}

export async function getComments(params: CommentParent) {
  const session = await requireAuth();
  const ref = parseParent(params);
  if (!ref) return [];
  // Không xem được đối tượng cha → rỗng (không lộ bình luận; trang server gọi hàm này vẫn render / notFound bình thường).
  const scope = await resolveParent(session, ref);
  if (!scope) return [];

  return db.comment.findMany({
    where: parentColumns(ref),
    include: {
      author: { select: { id: true, name: true, role: true, avatarUrl: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

export interface CommentThread {
  comments: Awaited<ReturnType<typeof getComments>>;
  /** Người xem viết được bình luận (ẩn ô nhập khi false). */
  canComment: boolean;
  /** Người xem xoá được bình luận của người khác ("comment.delete" / ADMIN). */
  canModerate: boolean;
  /** Id người xem — UI hiện nút xoá bình luận của chính mình. */
  viewerId: string;
}

/** Bình luận + cờ quyền của người xem (cho UI). Không xem được cha → rỗng, không quyền gì. */
export async function getCommentThread(params: CommentParent): Promise<CommentThread> {
  const session = await requireAuth();
  const ref = parseParent(params);
  const scope = ref ? await resolveParent(session, ref) : null;
  if (!ref || !scope) return { comments: [], canComment: false, canModerate: false, viewerId: session.user.id };
  const [comments, canComment, canModerate] = await Promise.all([
    db.comment.findMany({
      where: parentColumns(ref),
      include: {
        author: { select: { id: true, name: true, role: true, avatarUrl: true } },
        // Bộ câu hỏi có lựa chọn của bot AI (components/agent-question-card) — null với bình luận thường.
        agentQuestion: { select: { id: true, payload: true, answers: true, answeredAt: true, answeredBy: { select: { name: true } } } },
      },
      orderBy: { createdAt: "desc" },
    }),
    canWriteComment(session, scope),
    canModerateComments(session, scope),
  ]);
  return { comments, canComment, canModerate, viewerId: session.user.id };
}

const COMMENT_PARENT_SELECT = {
  id: true, authorId: true, bugId: true, testCaseId: true, workItemId: true, subtaskId: true, goalId: true, customerId: true,
} as const;

export async function updateComment(id: string, content: string) {
  const session = await requireAuth();
  const commentId = assertId(id, "Mã bình luận");
  const next = parseInput(contentSchema, content);
  const comment = await db.comment.findUnique({ where: { id: commentId }, select: COMMENT_PARENT_SELECT });
  const scope = comment ? await resolveStoredParent(session, comment) : null;
  if (!comment || !scope) throw new ActionError(COMMENT_NOT_FOUND);
  if (comment.authorId !== session.user.id) throw new ActionError("Chỉ người viết được sửa bình luận này");

  await db.comment.update({ where: { id: comment.id }, data: { content: next } });
  revalidateScope(scope);
}

export async function deleteComment(id: string) {
  const session = await requireAuth();
  const commentId = assertId(id, "Mã bình luận");
  const comment = await db.comment.findUnique({ where: { id: commentId }, select: COMMENT_PARENT_SELECT });
  if (!comment) throw new ActionError(COMMENT_NOT_FOUND);
  const isAdmin = isSystemAdmin(session);
  const scope = await resolveStoredParent(session, comment);
  // Không xem được cha (hoặc bình luận cũ gắn với cột không còn hỗ trợ): chỉ ADMIN dọn được.
  if (!scope && !isAdmin) throw new ActionError(COMMENT_NOT_FOUND);

  const isAuthor = comment.authorId === session.user.id;
  if (!isAuthor && !(await canModerateComments(session, scope))) throw new ActionError(DELETE_DENIED);

  await db.comment.delete({ where: { id: comment.id } });
  revalidateScope(scope);
}
