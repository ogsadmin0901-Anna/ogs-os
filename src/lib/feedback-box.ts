import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { canAccessSpace, readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { v63RolesOf } from "@/lib/rbac/forbidden";
import { v63HasRole, v63UserRoleWhere } from "@/lib/rbac/v63-model";
import { findFeedbackInbox, FEEDBACK_SPACE_KEY } from "@/lib/feedback-space";
import { createNotifications } from "@/lib/notify";
import { htmlToText } from "@/lib/agent/markdown";
import { displayCode } from "@/lib/work-item-task-code";
import {
  feedbackBoxStatus,
  feedbackInboxHref,
  feedbackNotifyContent,
  feedbackNotifyRecipients,
  isFeedbackAdminRole,
  legacyFeedbackSpaceKeys,
  FEEDBACK_SUBMITTED_TYPE,
  type FeedbackBoxStatus,
} from "@/lib/feedback-box-model";

// Hộp góp ý + Góp ý của tôi (OGS-265) — truy vấn DB, server-only, KHÔNG "use server" (hàm ở đây không tự kiểm quyền người gọi — server
// action ở src/actions/feedback.ts kiểm rồi mới gọi). Luật thuần: lib/feedback-box-model.ts.
//  - CEO/Admin = vai CEO V6.3 hoặc ADMIN hệ thống: xem Hộp góp ý, nhận thông báo góp ý mới.
//  - Phạm vi hộp: góp ý ở dự án nhận phản hồi + góp ý ở space phát triển (FEEDBACK_SPACE_KEY) / QMSDEV + góp ý cũ chưa gắn space.
//    Chỉ đọc — không chuyển / xoá góp ý cũ. Bảng Discovery của space giữ nguyên quyền.

/** Tối đa số góp ý mỗi lần đọc (mới nhất trước). */
const BOX_LIMIT = 500;

export const FEEDBACK_INBOX_DENIED = "Chỉ CEO hoặc Admin xem được Hộp góp ý";

/** Người gọi là CEO/Admin (spec mục 8). */
export async function isFeedbackAdmin(session: AuthzSession): Promise<boolean> {
  if (session.user.role === "ADMIN") return true;
  return isFeedbackAdminRole({ systemRole: session.user.role, ceo: v63HasRole(await v63RolesOf(session.user.id), "ceo") });
}

/** Mọi CEO/Admin là người thật, chưa khoá (bot / tài khoản hệ thống không nhận thông báo). */
export async function feedbackAdminIds(): Promise<string[]> {
  const rows = await db.user.findMany({
    where: {
      locked: false,
      agentTokens: { none: {} },
      // OGS-329: CEO ở vai chính hoặc trong danh sách nhiều vai.
      OR: [{ role: "ADMIN" }, { role: { not: "SYSTEM" }, ...v63UserRoleWhere("ceo") }],
    },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/** Điều kiện Prisma "góp ý nằm trong Hộp góp ý". */
export async function feedbackBoxWhere(): Promise<Prisma.IdeaWhereInput> {
  const [inbox, legacySpaces] = await Promise.all([
    findFeedbackInbox(),
    db.space.findMany({ where: { key: { in: legacyFeedbackSpaceKeys(FEEDBACK_SPACE_KEY) } }, select: { id: true } }),
  ]);
  const or: Prisma.IdeaWhereInput[] = [{ spaceId: null }];
  if (legacySpaces.length > 0) or.push({ spaceId: { in: legacySpaces.map((s) => s.id) } });
  if (inbox) or.push({ projectId: inbox.projectId });
  return { feedbackType: { not: null }, archivedAt: null, OR: or };
}

/** Số góp ý chưa xem trong hộp (số cạnh tab Hộp góp ý). */
export async function countUnseenFeedback(): Promise<number> {
  return db.idea.count({ where: { AND: [await feedbackBoxWhere(), { seenAt: null }] } });
}

/**
 * Báo góp ý mới cho mọi CEO/Admin (trừ người gửi) ở chuông — nhóm "system" (luôn bật). Lỗi ghi thông báo không làm hỏng việc gửi góp ý
 * (góp ý đã lưu) — chỉ ghi log.
 */
export async function notifyFeedbackAdmins(fb: { id: string; title: string; description: string | null; senderId: string; senderName: string | null }): Promise<void> {
  try {
    const recipients = feedbackNotifyRecipients(await feedbackAdminIds(), fb.senderId);
    if (recipients.length === 0) return;
    const content = feedbackNotifyContent({ senderName: fb.senderName, title: fb.title, descriptionText: fb.description ? htmlToText(fb.description) : null });
    await createNotifications(
      recipients.map((userId) => ({ userId, type: FEEDBACK_SUBMITTED_TYPE, group: "system" as const, ...content, link: feedbackInboxHref(fb.id) })),
    );
  } catch (err) {
    console.error(`[feedback] Không tạo được thông báo góp ý ${fb.id}:`, err);
  }
}

/** 1 góp ý trong Hộp góp ý / Góp ý của tôi (đã gửi xuống trình duyệt — ngày dạng ISO). */
export interface FeedbackBoxItem {
  id: string;
  title: string;
  /** Mô tả gốc (HTML của trình soạn thảo hoặc chữ thuần cũ). */
  description: string | null;
  kind: string;
  /** Trạng thái Discovery gốc (NEW / REVIEWING / DISCOVERY / APPROVED / REJECTED). */
  status: string;
  box: FeedbackBoxStatus;
  createdAt: string;
  /** Lúc CEO/Admin mở lần đầu; null = chưa xem. */
  seenAt: string | null;
  sender: { id: string; name: string | null; avatarUrl: string | null };
  space: { key: string; name: string } | null;
  /** Việc tạo từ góp ý — chỉ khi người xem xem được việc đó. */
  workItem: { code: string; href: string } | null;
  /** Link mở trên bảng Discovery của space — chỉ khi người xem vào được space. */
  boardHref: string | null;
}

const BOX_SELECT = {
  id: true,
  title: true,
  description: true,
  feedbackType: true,
  status: true,
  createdAt: true,
  seenAt: true,
  spaceId: true,
  space: { select: { key: true, name: true } },
  createdBy: { select: { id: true, name: true, avatarUrl: true } },
  workItems: {
    select: { id: true, status: true, taskCode: true, taskNumber: true, spaceId: true, space: { select: { key: true } } },
    orderBy: { createdAt: "asc" },
  },
} satisfies Prisma.IdeaSelect;

/** Góp ý trong hộp thoả `extra` (vd của 1 người), mới nhất trước — link việc / bảng chỉ khi người xem có quyền. */
export async function loadFeedbackBox(session: AuthzSession, extra: Prisma.IdeaWhereInput = {}): Promise<FeedbackBoxItem[]> {
  const rows = await db.idea.findMany({
    where: { AND: [await feedbackBoxWhere(), extra] },
    select: BOX_SELECT,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: BOX_LIMIT,
  });
  const workItemIds = rows.flatMap((r) => r.workItems.map((w) => w.id));
  const readable = workItemIds.length
    ? new Set(
        (
          await db.workItem.findMany({ where: { AND: [readableWorkItemWhere(session), { id: { in: workItemIds } }] }, select: { id: true } })
        ).map((w) => w.id),
      )
    : new Set<string>();
  const spaceIds = [...new Set(rows.map((r) => r.spaceId).filter((id): id is string => !!id))];
  const openSpaces = new Set<string>();
  for (const id of spaceIds) if (await canAccessSpace(session, id, "read")) openSpaces.add(id);

  return rows.map((r) => {
    const item = r.workItems.find((w) => readable.has(w.id) && w.spaceId);
    return {
      id: r.id,
      title: r.title,
      description: r.description,
      kind: r.feedbackType ?? "US",
      status: r.status,
      box: feedbackBoxStatus(r),
      createdAt: r.createdAt.toISOString(),
      seenAt: r.seenAt?.toISOString() ?? null,
      sender: { id: r.createdBy.id, name: r.createdBy.name, avatarUrl: r.createdBy.avatarUrl ?? null },
      space: r.space,
      workItem: item
        ? { code: displayCode(item), href: `/spaces/${item.spaceId}/work-items/${item.id}` }
        : null,
      boardHref: r.spaceId && openSpaces.has(r.spaceId) ? `/spaces/${r.spaceId}/feedback?selected=${encodeURIComponent(r.id)}` : null,
    };
  });
}

/** Góp ý `id` có phải của `userId` và nằm trong hộp không (link cũ /feedback?selected=<id>). */
export async function isOwnBoxFeedback(userId: string, id: string): Promise<boolean> {
  return (await db.idea.count({ where: { AND: [await feedbackBoxWhere(), { id, createdById: userId }] } })) > 0;
}
