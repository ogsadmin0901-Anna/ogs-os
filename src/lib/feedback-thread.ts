import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import type { AuthzSession } from "@/lib/authz";
import { createNotifications } from "@/lib/notify";
import { htmlToText } from "@/lib/agent/markdown";
import { displayCode, legacyCode } from "@/lib/work-item-task-code";
import { feedbackAdminIds, feedbackBoxWhere, isFeedbackAdmin } from "@/lib/feedback-box";
import { hasRichContent } from "@/lib/rich-media";
import {
  feedbackBoxStatus,
  feedbackInboxHref,
  feedbackMineHref,
  feedbackReplyNotifyContent,
  feedbackReplyRecipients,
  feedbackStatusNotifyContent,
  feedbackThreadImages,
  feedbackThreadSyncEvent,
  FEEDBACK_REPLY_EMPTY,
  FEEDBACK_REPLY_MAX,
  FEEDBACK_REPLY_TOO_LONG,
  FEEDBACK_REPLY_TYPE,
  FEEDBACK_STATUS_TYPE,
  FEEDBACK_THREAD_EVENTS,
  type FeedbackThreadEvent,
} from "@/lib/feedback-box-model";

// Luồng trả lời góp ý (OGS-326) — truy vấn DB, server-only, KHÔNG "use server". Luật thuần: lib/feedback-box-model.ts.
//  - Chỉ góp ý trong Hộp góp ý (feedbackBoxWhere). Xem / trả lời: người gửi góp ý hoặc CEO/Admin. Người khác (kể cả thành viên space)
//    → cùng câu "không tồn tại" (không lộ góp ý có hay không).
//  - Dòng hệ thống (rejected / approved / done / reopened) ghi cho mọi mục Discovery có feedbackType (giữ lý do Không làm), nhưng chỉ báo
//    người gửi khi góp ý nằm trong Hộp góp ý (chỉ ở đó người gửi mới xem được luồng).
//  - "Việc Hoàn thành / mở lại → cập nhật luồng" gom về syncFeedbackThreadForWorkItems: gọi SAU khi lưu ở mọi đường đổi trạng thái việc
//    (web, mobile, Việc của tôi, API v1, MCP, agent, phát hành, automation). Hàm đọc trạng thái hiện tại rồi so với dòng trạng thái gần
//    nhất (khoá dòng góp ý) → gọi lặp cho cùng 1 lần Hoàn thành không ghi / báo thêm.
//  - Lỗi ghi luồng / thông báo do đổi trạng thái việc KHÔNG làm hỏng thao tác chính — chỉ ghi log.

export const FEEDBACK_THREAD_NOT_FOUND = "Góp ý không tồn tại hoặc bạn không có quyền xem luồng trả lời";

/** 1 dòng của luồng (đã gửi xuống trình duyệt — ngày dạng ISO). */
export interface FeedbackThreadEntryView {
  id: string;
  kind: "REPLY" | "SYSTEM";
  event: FeedbackThreadEvent | null;
  /** REPLY: HTML của trình soạn thảo. SYSTEM: lý do (rejected) / mã việc (approved, done) / null. */
  body: string | null;
  createdAt: string;
  author: { id: string; name: string | null; avatarUrl: string | null } | null;
}

interface ThreadFeedback {
  id: string;
  title: string;
  createdById: string;
}

/**
 * Góp ý mà người gọi được xem / trả lời luồng: trong Hộp góp ý + (là người gửi hoặc CEO/Admin). Không thoả → ActionError
 * FEEDBACK_THREAD_NOT_FOUND. `isAdmin` = người gọi là CEO/Admin.
 */
export async function threadFeedbackFor(session: AuthzSession, feedbackId: string): Promise<ThreadFeedback & { isAdmin: boolean }> {
  const fb = await db.idea.findFirst({
    where: { AND: [await feedbackBoxWhere(), { id: feedbackId }] },
    select: { id: true, title: true, createdById: true },
  });
  if (!fb) throw new ActionError(FEEDBACK_THREAD_NOT_FOUND);
  const isAdmin = await isFeedbackAdmin(session);
  if (!isAdmin && fb.createdById !== session.user.id) throw new ActionError(FEEDBACK_THREAD_NOT_FOUND);
  return { ...fb, isAdmin };
}

const ENTRY_SELECT = {
  id: true,
  kind: true,
  event: true,
  body: true,
  createdAt: true,
  author: { select: { id: true, name: true, avatarUrl: true } },
} satisfies Prisma.FeedbackThreadEntrySelect;

function toView(row: Prisma.FeedbackThreadEntryGetPayload<{ select: typeof ENTRY_SELECT }>): FeedbackThreadEntryView {
  return {
    id: row.id,
    kind: row.kind === "SYSTEM" ? "SYSTEM" : "REPLY",
    event: (FEEDBACK_THREAD_EVENTS as readonly string[]).includes(row.event ?? "") ? (row.event as FeedbackThreadEvent) : null,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    author: row.author ? { id: row.author.id, name: row.author.name, avatarUrl: row.author.avatarUrl ?? null } : null,
  };
}

/** Tối đa số dòng đọc mỗi lần (cũ trên, mới dưới — lấy phần mới nhất). */
const THREAD_LIMIT = 300;

/** Luồng của 1 góp ý (đã kiểm quyền ở nơi gọi), cũ ở trên, mới ở dưới. */
export async function loadFeedbackThread(feedbackId: string): Promise<FeedbackThreadEntryView[]> {
  const rows = await db.feedbackThreadEntry.findMany({
    where: { feedbackId },
    select: ENTRY_SELECT,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: THREAD_LIMIT,
  });
  return rows.reverse().map(toView);
}

/** HTML trả lời gửi lên → giá trị lưu. Trống (không chữ, không ảnh) / quá dài → ActionError. */
export function replyBodyInput(raw: unknown): string {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text || !hasRichContent(text)) throw new ActionError(FEEDBACK_REPLY_EMPTY);
  if (text.length > FEEDBACK_REPLY_MAX) throw new ActionError(FEEDBACK_REPLY_TOO_LONG);
  return text;
}

/**
 * Ghi 1 trả lời của người gọi (đã qua threadFeedbackFor) + báo: người gửi trả lời → mọi CEO/Admin; CEO/Admin trả lời → người gửi. Không báo
 * chính người viết. Lỗi thông báo không làm mất trả lời (chỉ ghi log).
 */
export async function addFeedbackReply(
  session: AuthzSession & { user: { name?: string | null } },
  fb: ThreadFeedback,
  rawBody: unknown,
): Promise<FeedbackThreadEntryView> {
  const body = replyBodyInput(rawBody);
  const images = feedbackThreadImages(body);
  const row = await db.feedbackThreadEntry.create({
    data: { feedbackId: fb.id, authorId: session.user.id, kind: "REPLY", body, images },
    select: ENTRY_SELECT,
  });
  try {
    const authorIsSender = session.user.id === fb.createdById;
    const recipients = feedbackReplyRecipients({
      authorId: session.user.id,
      senderId: fb.createdById,
      adminIds: authorIsSender ? await feedbackAdminIds() : [],
    });
    if (recipients.length > 0) {
      const content = feedbackReplyNotifyContent({ authorName: session.user.name ?? null, title: fb.title, bodyText: htmlToText(body), hasImages: images.length > 0 });
      await createNotifications(
        recipients.map((userId) => ({
          userId,
          type: FEEDBACK_REPLY_TYPE,
          group: "system" as const,
          ...content,
          // Người gửi mở ở "Góp ý của tôi"; CEO/Admin mở ở Hộp góp ý.
          link: userId === fb.createdById ? feedbackMineHref(fb.id) : feedbackInboxHref(fb.id),
        })),
      );
    }
  } catch (err) {
    console.error(`[feedback-thread] Không tạo được thông báo trả lời góp ý ${fb.id}:`, err);
  }
  return toView(row);
}

const WORK_SELECT = {
  status: true,
  isPrivate: true,
  taskCode: true,
  taskNumber: true,
  space: { select: { key: true } },
} satisfies Prisma.WorkItemSelect;

/** Mã hiển thị các việc (TASK-0378, OGS-12…), cách nhau dấu phẩy — bỏ việc Riêng tư (người gửi không được biết việc đó). Trống → null. */
function codesOf(items: readonly { isPrivate: boolean; taskCode: string | null; taskNumber: number | null; space: { key: string } | null }[]): string | null {
  const codes = items.filter((w) => !w.isPrivate).map((w) => displayCode(w, legacyCode(w.space?.key, w.taskNumber)));
  return codes.length > 0 ? codes.join(", ") : null;
}

/** Góp ý có nằm trong Hộp góp ý không (chỉ khi đó mới báo người gửi). */
async function inFeedbackBox(feedbackId: string): Promise<boolean> {
  return (await db.idea.count({ where: { AND: [await feedbackBoxWhere(), { id: feedbackId }] } })) > 0;
}

/** Báo người gửi góp ý đổi trạng thái (chỉ góp ý trong hộp, không báo chính người vừa đổi). Lỗi chỉ ghi log. */
async function notifySender(
  fb: ThreadFeedback,
  actorId: string | null,
  args: { event: Exclude<FeedbackThreadEvent, "reopened">; reason?: string | null; taskCode?: string | null },
): Promise<void> {
  try {
    if (fb.createdById === actorId) return;
    if (!(await inFeedbackBox(fb.id))) return;
    const content = feedbackStatusNotifyContent({ ...args, title: fb.title });
    await createNotifications([{ userId: fb.createdById, type: FEEDBACK_STATUS_TYPE, group: "system", ...content, link: feedbackMineHref(fb.id) }]);
  } catch (err) {
    console.error(`[feedback-thread] Không báo được người gửi góp ý ${fb.id} (${args.event}):`, err);
  }
}

/**
 * Góp ý vừa sang Không làm (lý do đã kiểm ở updateFeedback) → dòng hệ thống "không làm: <lý do>" + báo người gửi. Gọi SAU khi đã lưu
 * trạng thái. Lỗi chỉ ghi log (trạng thái đã lưu).
 */
export async function recordFeedbackRejected(feedbackId: string, reason: string, actorId: string): Promise<void> {
  try {
    const fb = await db.idea.findUnique({ where: { id: feedbackId }, select: { id: true, title: true, createdById: true } });
    if (!fb) return;
    await db.feedbackThreadEntry.create({ data: { feedbackId, kind: "SYSTEM", event: "rejected", body: reason }, select: { id: true } });
    await notifySender(fb, actorId, { event: "rejected", reason });
  } catch (err) {
    console.error(`[feedback-thread] Không ghi được dòng Không làm của góp ý ${feedbackId}:`, err);
  }
}

/**
 * Góp ý vừa sang Đã duyệt và có việc liên kết → dòng hệ thống "Đã nhận, đang làm — <mã việc>" + báo người gửi; việc đã Hoàn thành sẵn
 * thì thêm dòng "Đã xong" (syncFeedbackThread). Chưa có việc nào (tạo việc lỗi) → không ghi. Lỗi chỉ ghi log.
 */
export async function recordFeedbackApproved(feedbackId: string, actorId: string): Promise<void> {
  try {
    // Mã việc Riêng tư không ghi vào luồng (codesOf) — người gửi không được biết việc đó.
    const fb = await db.idea.findUnique({
      where: { id: feedbackId },
      select: { id: true, title: true, createdById: true, status: true, workItems: { select: WORK_SELECT, orderBy: { createdAt: "asc" } } },
    });
    if (!fb || fb.status !== "APPROVED" || fb.workItems.length === 0) return;
    const taskCode = codesOf(fb.workItems);
    await db.feedbackThreadEntry.create({ data: { feedbackId, kind: "SYSTEM", event: "approved", body: taskCode }, select: { id: true } });
    await notifySender(fb, actorId, { event: "approved", taskCode });
    await syncFeedbackThread(feedbackId, actorId);
  } catch (err) {
    console.error(`[feedback-thread] Không ghi được dòng Đã duyệt của góp ý ${feedbackId}:`, err);
  }
}

/**
 * Đồng bộ luồng của 1 góp ý theo trạng thái hiện tại của việc liên kết (khoá dòng góp ý — 2 lần gọi cùng lúc không ghi 2 dòng):
 * thành Đã xong → dòng "Đã xong — <mã việc>" + báo người gửi; mở lại sau Đã xong → dòng "Việc mở lại", không báo. Trả sự kiện đã ghi.
 */
async function syncFeedbackThread(feedbackId: string, actorId: string | null): Promise<"done" | "reopened" | null> {
  // Qua bộ lọc việc Riêng tư của `db` như mọi truy vấn (OGS-175): việc Riêng tư người / bot vừa đổi không thấy thì không tính — giống trạng
  // thái Hộp góp ý họ thấy.
  const written = await db.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "idea" WHERE "id" = ${feedbackId} AND "feedbackType" IS NOT NULL FOR UPDATE`;
    if (locked.length === 0) return null;
    const fb = await tx.idea.findUnique({
      where: { id: feedbackId },
      select: {
        id: true, title: true, createdById: true, status: true,
        workItems: { select: WORK_SELECT, orderBy: { createdAt: "asc" } },
      },
    });
    if (!fb) return null;
    const last = await tx.feedbackThreadEntry.findFirst({
      where: { feedbackId, kind: "SYSTEM", event: { in: [...FEEDBACK_THREAD_EVENTS] } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { event: true },
    });
    const event = feedbackThreadSyncEvent(feedbackBoxStatus(fb), last?.event ?? null);
    if (!event) return null;
    const taskCode = codesOf(fb.workItems.filter((w) => w.status === "DONE"));
    await tx.feedbackThreadEntry.create({
      data: { feedbackId, kind: "SYSTEM", event, body: event === "done" ? taskCode : null },
      select: { id: true },
    });
    return { event, fb: { id: fb.id, title: fb.title, createdById: fb.createdById }, taskCode };
  });
  if (!written) return null;
  // Báo SAU khi đã ghi (giao dịch xong) — mở lại không báo (spec mục 5).
  if (written.event === "done") await notifySender(written.fb, actorId, { event: "done", taskCode: written.taskCode });
  return written.event;
}

/**
 * HÀM DÙNG CHUNG (OGS-326): việc `workItemIds` vừa đổi trạng thái (Hoàn thành / mở lại / huỷ…) → cập nhật luồng của góp ý liên kết. Gọi
 * SAU khi đã lưu (ngoài giao dịch) ở mọi đường đổi trạng thái việc. Việc không tạo từ góp ý → không làm gì. Gọi lặp an toàn. Không bao giờ
 * ném lỗi (chỉ ghi log) — không làm hỏng thao tác đổi trạng thái.
 */
export async function syncFeedbackThreadForWorkItems(workItemIds: readonly string[], actorId: string | null): Promise<void> {
  const ids = [...new Set(workItemIds.filter(Boolean))];
  if (ids.length === 0) return;
  try {
    const rows = await db.workItem.findMany({ where: { id: { in: ids }, ideaId: { not: null } }, select: { ideaId: true } });
    for (const ideaId of new Set(rows.map((r) => r.ideaId).filter((v): v is string => !!v))) {
      try {
        await syncFeedbackThread(ideaId, actorId);
      } catch (err) {
        console.error(`[feedback-thread] Không đồng bộ được luồng góp ý ${ideaId}:`, err);
      }
    }
  } catch (err) {
    console.error("[feedback-thread] Không đọc được góp ý của việc vừa đổi trạng thái:", err);
  }
}
