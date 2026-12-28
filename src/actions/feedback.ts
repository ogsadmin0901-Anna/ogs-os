"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { parseInput } from "@/lib/validations/goal";
import { assertApprovalOwnershipChange } from "@/lib/agent/code-review";
import {
  assertId,
  assertIdArray,
  assertOwnedSpaceAccess,
  assertSameSpaceFk,
  assertSpaceAccess,
  assertSpaceMemberUser,
  assertWorkItemAccess,
  canAccessOwned,
  canAccessSpace,
  readableWorkItemWhere,
  type AccessibleWorkItem,
  type AuthzSession,
  type OwnerIds,
  type SpacePermission,
} from "@/lib/authz";
import { canViewProjectId, readableProjectIds, readableProjectWhere } from "@/lib/projects/project-access";
import { PROJECT_PRIVATE_MESSAGE } from "@/lib/projects/project-visibility";
import { ensureFeedbackSpace, findFeedbackBoardSpace, findFeedbackInbox, FEEDBACK_PROJECT_ID, FEEDBACK_SPACE_KEY, type FeedbackSpace } from "@/lib/feedback-space";
import { FEEDBACK_INBOX_MISSING, INBOX_FEEDBACK_TYPE } from "@/lib/feedback-inbox";
import { cleanFeedbackDescription, feedbackDescriptionHtml } from "@/lib/feedback-description";
import { feedbackAsksProduct, feedbackProductInput } from "@/lib/feedback-product";
import { feedbackWorkItemHtml, readScoreReasons, type FeedbackScoreReasons } from "@/lib/feedback-po";
import { feedbackProjectDenial } from "@/lib/feedback-project";
import { dropItemTargetsOutside, projectIdOfEpic, unknownProjectTargetIds } from "@/lib/projects/work-item-targets";
import { uniqueIds } from "@/lib/projects/work-item-targets-model";
import { PROJECT_TARGETS_MAX } from "@/lib/projects/types";
import {
  FEEDBACK_TARGETS_NEED_PROJECT,
  FEEDBACK_TARGETS_OUTSIDE_PROJECT,
  compareProjectTargets,
  feedbackTargetsDropOnProjectChange,
  visibleFeedbackTargets,
  type FeedbackTargetRef,
} from "@/lib/feedback-targets";
import { FEEDBACK_BULK_DELETE_MAX, type FeedbackBulkDeleteResult } from "@/lib/feedback-bulk-delete-model";
import { feedbackBoxWhere, isFeedbackAdmin, loadFeedbackBox, notifyFeedbackAdmins, FEEDBACK_INBOX_DENIED, type FeedbackBoxItem } from "@/lib/feedback-box";
import { feedbackRejectReason, needsRejectReason } from "@/lib/feedback-box-model";
import {
  addFeedbackReply,
  loadFeedbackThread,
  recordFeedbackApproved,
  recordFeedbackRejected,
  threadFeedbackFor,
  type FeedbackThreadEntryView,
} from "@/lib/feedback-thread";
import { htmlToText } from "@/lib/agent/markdown";
import { spaceAllowsAgents } from "@/lib/people-options";
import { AGENT_NOT_ALLOWED_IN_SPACE, assertNoNewAgents, findSpaceAgentDev, viewerSeesAgents } from "@/lib/system-users-server";
import {
  FEEDBACK_AGENT_DEV_DENIED,
  FEEDBACK_AGENT_DEV_MISSING,
  FEEDBACK_NO_WORK_TYPE,
  feedbackWorkItemTitle,
  parseApproveOptions,
  pickFeedbackWorkType,
} from "@/lib/feedback-approve-model";

// Bảng Feedback (tab Discovery của space phát triển + DISCOVERY_BOARD_SPACE_KEYS). Quyền theo vai trò của space
// (docs/SPACE-ROLES.md — cờ UI cùng luật: getFeedbackPermissions ở @/lib/feedback-space):
//  - Xem: thành viên space (mọi vai trò) hoặc ADMIN. Feedback không xem được = "không tồn tại" (cùng 1 câu).
//  - Thêm: "issue.create" (nút chat góc màn hình không có spaceId: ai đăng nhập cũng gửi được vào space phát triển).
//  - Sửa field / chấm điểm / trạng thái NEW·REVIEWING·DISCOVERY: "issue.edit" ("Sửa việc của người khác"), hoặc
//    "issue.edit_own" với feedback CỦA MÌNH (mình tạo / là người làm — feedbackOwners). Thêm theme: "issue.edit_own".
//  - Approved (đưa vào Backlog) / Rejected, hoặc gỡ 2 trạng thái đó: "issue.decide" (Approved còn cần "issue.create" —
//    createWorkItem tự kiểm).
//  - Xoá feedback: "issue.delete", hoặc "issue.delete_own" với feedback của mình. Đổi tên / xoá theme (đụng feedback của
//    mọi người): "issue.delete". Mô tả field: "space.manage".
//  - Bình luận / insight: "comment.create"; xoá của người khác: "comment.delete" (người viết luôn xoá được của mình).
// Mọi id từ client qua assertId (chặn filter object kiểu { in: [...] }).

const FEEDBACK_TYPES = ["US", "BUG", "IDEA"] as const;
export type FeedbackType = (typeof FEEDBACK_TYPES)[number];

const FEEDBACK_STATUSES = ["NEW", "REVIEWING", "DISCOVERY", "APPROVED", "REJECTED"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export interface FeedbackItem {
  id: string;
  title: string;
  description: string | null;
  feedbackType: FeedbackType;
  status: FeedbackStatus;
  reach: number;
  impact: number;
  effort: number;
  /** Theme (cột idea.category). */
  category: string | null;
  /** Month — "YYYY-MM". */
  targetMonth: string | null;
  createdAt: Date;
  product: { id: string; name: string } | null;
  /** Dự án (cùng space) mà feedback thuộc về — EXC-1563. */
  project: { id: string; name: string } | null;
  /**
   * Chỉ tiêu của dự án mà feedback đóng góp (EXC-2088), theo thứ tự chỉ tiêu của dự án. Chỉ có khi đọc cho tab Discovery của dự án
   * (bảng chung của space không có cột này → luôn []).
   */
  targets: FeedbackTargetRef[];
  epic: { id: string; title: string; taskNumber: number | null } | null;
  sprint: { id: string; name: string; status: string } | null;
  createdBy: { id: string; name: string | null; avatarUrl?: string | null };
  assignee: { id: string; name: string | null; avatarUrl?: string | null } | null;
  workItems: { id: string; taskNumber: number | null; taskCode: string | null; spaceId: string | null; space: { key: string; name: string } | null }[];
  _count: { comments: number; insights: number };
  /** Lần chấm Reach / Impact / Effort gần nhất (Agent PO hoặc người chỉnh tay); null = chưa ai chấm. */
  scoredAt: Date | null;
  /** Ai chấm lần gần nhất — isBot = Agent PO (có token agent). */
  scoredBy: { id: string; name: string | null; isBot: boolean } | null;
  /** Lý do Agent PO chấm từng điểm (giữ cả khi người chỉnh tay sau đó). */
  scoreReasons: FeedbackScoreReasons | null;
  /** Spec Agent PO viết (Markdown) + lúc viết. */
  specMd: string | null;
  specAt: Date | null;
}

const FEEDBACK_NOT_FOUND = "Feedback không tồn tại hoặc đã bị xoá";
const COMMENT_NOT_FOUND = "Bình luận không tồn tại hoặc đã bị xoá";
const INSIGHT_NOT_FOUND = "Insight không tồn tại hoặc đã bị xoá";
const MODERATE_DENIED = "Chỉ người viết hoặc người có quyền “Xoá bình luận của người khác” được xoá mục này";

/** Mức kiểm: "view" = thành viên space; còn lại là key quyền của space. */
type FeedbackLevel = "view" | SpacePermission;

function feedbackPath(spaceId: string) {
  return `/spaces/${spaceId}/feedback`;
}

/** Bảng Feedback của space + tab Discovery của các trang dự án trong space (bảng nhúng lọc theo dự án — EXC-1563). */
function revalidateFeedback(spaceId: string) {
  revalidatePath(feedbackPath(spaceId));
  revalidatePath(`/spaces/${spaceId}/projects`, "layout");
}

/** Dự án gắn feedback: trống → null; có → phải là dự án của cùng space (AC6 — EXC-1563), không thì báo lỗi, không lưu. */
async function assertFeedbackProject(session: AuthzSession, spaceId: string, projectId: unknown): Promise<string | null> {
  if (projectId === undefined || projectId === null || projectId === "") return null;
  const id = assertId(projectId, "Dự án");
  const project = await db.spaceProject.findUnique({ where: { id }, select: { spaceId: true } });
  const denial = feedbackProjectDenial(project, spaceId);
  if (denial) throw new ActionError(denial);
  // Dự án Riêng tư người gọi không xem được (EXC-1788) → không gắn được, kể cả gọi thẳng server.
  if (!(await canViewProjectId(session, id))) throw new ActionError(PROJECT_PRIVATE_MESSAGE);
  return id;
}

/** Chuỗi bắt buộc từ client (server action nhận bất cứ gì) → ActionError thay vì TypeError khi gọi .trim(). */
function textInput(value: unknown, label: string): string {
  if (typeof value !== "string") throw new ActionError(`${label} không hợp lệ`);
  return value;
}

/**
 * Space chứa bảng feedback. Có spaceId → space đó (phải là space có bảng Feedback, vd QMSDEV, EXECUTION); không có →
 * space phát triển (tạo nếu chưa có).
 */
async function resolveFeedbackSpace(spaceId?: unknown): Promise<FeedbackSpace> {
  if (spaceId === undefined || spaceId === null || spaceId === "") return ensureFeedbackSpace();
  const space = await findFeedbackBoardSpace(assertId(spaceId, "spaceId"));
  if (!space) throw new ActionError("Space này không có bảng Discovery");
  return space;
}

/** Người gọi có quyền `level` trong space chứa bảng (không xem được → câu của assertSpaceAccess). */
async function requireFeedbackAccess(level: FeedbackLevel, spaceId?: unknown) {
  const session = await requireAuth();
  const space = await resolveFeedbackSpace(spaceId);
  await assertSpaceAccess(session, space.id, level === "view" ? "read" : level);
  return { session, space };
}

/** Mô tả gửi lên (HTML của trình soạn thảo hoặc chữ thuần) → giá trị lưu; quá dài → ActionError. */
function descriptionInput(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  try {
    return cleanFeedbackDescription(textInput(value, "Mô tả"));
  } catch (err) {
    if (err instanceof ActionError) throw err;
    throw new ActionError(err instanceof Error ? err.message : "Mô tả không hợp lệ");
  }
}

/**
 * Không có spaceId (nút tròn góc màn hình — OGS-8): ai đăng nhập cũng gửi được, kể cả người ngoài space / dự án Riêng tư (không mở
 * thêm quyền xem); vào dự án nhận phản hồi (env FEEDBACK_PROJECT_ID, tìm theo ID) — space lấy từ dự án, loại luôn là User Story, không
 * gắn sản phẩm. Dự án không có → FEEDBACK_INBOX_MISSING, không tạo gì, ghi log.
 * Có spaceId (nút Add trên tab Discovery): vào bảng của space đó, phải có "issue.create" của space.
 * productId: chỉ áp cho User Story ở space Discovery không phải space phát triển (vd Execution); tuỳ chọn.
 * projectId: dự án của cùng space (nút Add ở tab Discovery của trang dự án — EXC-1563); tuỳ chọn.
 * description: HTML của trình soạn thảo (có ảnh) hoặc chữ thuần (phiên trao đổi) — lib/feedback-description.
 * Trả id mục vừa tạo (phiên trao đổi với Claude ghi lại mục đã đưa — src/lib/discussion/add.ts).
 */
export async function createFeedback(data: {
  title: string;
  description?: string;
  feedbackType: FeedbackType;
  spaceId?: string;
  productId?: string | null;
  projectId?: string | null;
}): Promise<{ id: string; spaceId: string }> {
  const session = await requireAuth();
  if (!data || typeof data !== "object") throw new ActionError("Dữ liệu không hợp lệ");
  const title = textInput(data.title ?? "", "Tiêu đề").trim();
  if (!title) throw new ActionError("Nhập tiêu đề");
  if (!FEEDBACK_TYPES.includes(data.feedbackType)) throw new ActionError("Invalid feedback type");
  const description = descriptionInput(data.description);

  let target: { space: FeedbackSpace; feedbackType: FeedbackType; productId: string | null; projectId: string | null };
  if (data.spaceId) {
    // Nút Add trên bảng (có spaceId) = tạo mục trong space đó → "issue.create".
    const { space } = await requireFeedbackAccess("issue.create", data.spaceId);
    target = {
      space,
      feedbackType: data.feedbackType,
      productId: await assertProduct(feedbackProductInput(feedbackAsksProduct(space.key, FEEDBACK_SPACE_KEY), data.feedbackType, data.productId)),
      projectId: await assertFeedbackProject(session, space.id, data.projectId),
    };
  } else {
    const inbox = await findFeedbackInbox({ fresh: true });
    if (!inbox) {
      console.error(`[feedback] Không tìm thấy dự án nhận phản hồi FEEDBACK_PROJECT_ID="${FEEDBACK_PROJECT_ID}" — kiểm env / dự án đã xoá`);
      throw new ActionError(FEEDBACK_INBOX_MISSING);
    }
    target = { space: inbox.space, feedbackType: INBOX_FEEDBACK_TYPE, productId: null, projectId: inbox.projectId };
  }

  const created = await db.idea.create({
    data: {
      title: title.slice(0, 200),
      description,
      feedbackType: target.feedbackType,
      status: "NEW",
      source: "Customer Feedback",
      spaceId: target.space.id,
      productId: target.productId,
      projectId: target.projectId,
      createdById: session.user.id,
    },
    select: { id: true },
  });
  revalidateFeedback(target.space.id);
  if (!data.spaceId) {
    // Góp ý từ nút góc màn hình / tab "Gửi góp ý" (OGS-265): báo mọi CEO/Admin ở chuông (trừ người gửi), hiện ngay trong "Góp ý của tôi".
    await notifyFeedbackAdmins({ id: created.id, title: title.slice(0, 200), description, senderId: session.user.id, senderName: session.user.name ?? null });
    revalidatePath("/feedback");
  }
  return { id: created.id, spaceId: target.space.id };
}

// ── Góp ý của tôi + Hộp góp ý (OGS-265 — trang /feedback) ────────────────────────────
// Phạm vi = góp ý gửi tới Admin (dự án nhận phản hồi, space phát triển / QMSDEV, góp ý cũ chưa gắn space) — lib/feedback-box.ts.
// Trạng thái hộp quy đổi từ trạng thái Discovery (lib/feedback-box-model.ts), không đổi dữ liệu.

/** Góp ý của chính người đang đăng nhập, mới nhất trước. Nhân viên không bao giờ nhận góp ý của người khác qua action này. */
export async function getMyFeedback(): Promise<FeedbackBoxItem[]> {
  const session = await requireAuth();
  return loadFeedbackBox(session, { createdById: session.user.id });
}

/** Mọi góp ý trong Hộp góp ý — chỉ CEO/Admin (người khác → ActionError, không trả dữ liệu). */
export async function getFeedbackInbox(): Promise<FeedbackBoxItem[]> {
  const session = await requireAuth();
  if (!(await isFeedbackAdmin(session))) throw new ActionError(FEEDBACK_INBOX_DENIED);
  return loadFeedbackBox(session);
}

/**
 * CEO/Admin mở 1 góp ý trong Hộp góp ý → đánh dấu đã xem (tính chung cho mọi CEO/Admin, chỉ ghi lần đầu). Không phải CEO/Admin → ActionError;
 * id không có / ngoài hộp → "không tồn tại".
 */
export async function markFeedbackSeen(id: string): Promise<{ seen: boolean }> {
  const feedbackId = assertId(id, "Mã góp ý");
  const session = await requireAuth();
  if (!(await isFeedbackAdmin(session))) throw new ActionError(FEEDBACK_INBOX_DENIED);
  const where = await feedbackBoxWhere();
  const { count } = await db.idea.updateMany({ where: { AND: [where, { id: feedbackId, seenAt: null }] }, data: { seenAt: new Date() } });
  if (count === 0 && (await db.idea.count({ where: { AND: [where, { id: feedbackId }] } })) === 0) throw new ActionError(FEEDBACK_NOT_FOUND);
  if (count > 0) revalidatePath("/feedback");
  return { seen: count > 0 };
}

// ── Luồng trả lời góp ý (OGS-326) ────────────────────────────────────────────────────
// Chỉ người gửi góp ý + CEO/Admin (người khác, kể cả thành viên space → "không tồn tại"). Luật + thông báo: lib/feedback-thread.ts.

/** Luồng trả lời của 1 góp ý trong hộp (cũ trên, mới dưới). */
export async function getFeedbackThread(id: string): Promise<FeedbackThreadEntryView[]> {
  const feedbackId = assertId(id, "Mã góp ý");
  const session = await requireAuth();
  await threadFeedbackFor(session, feedbackId);
  return loadFeedbackThread(feedbackId);
}

/**
 * Gửi 1 trả lời (HTML của trình soạn thảo: chữ và / hoặc ảnh tải qua /api/upload-feedback). Người gửi góp ý trả lời → báo mọi CEO/Admin;
 * CEO/Admin trả lời → báo người gửi. Trống / quá dài → ActionError.
 */
export async function replyFeedback(id: string, body: string): Promise<FeedbackThreadEntryView> {
  const feedbackId = assertId(id, "Mã góp ý");
  const session = await requireAuth();
  const fb = await threadFeedbackFor(session, feedbackId);
  const entry = await addFeedbackReply(session, fb, body);
  revalidatePath("/feedback");
  return entry;
}

/** projectId: chỉ feedback gắn dự án đó (tab Discovery của trang dự án — EXC-1563); không có → cả bảng của space. */
export async function getFeedbacks(spaceId?: string, projectId?: string): Promise<FeedbackItem[]> {
  const { session, space } = await requireFeedbackAccess("view", spaceId);
  const project = projectId === undefined ? undefined : assertId(projectId, "Dự án");
  const rows = await db.idea.findMany({
    where: { spaceId: space.id, feedbackType: { not: null }, archivedAt: null, ...(project ? { projectId: project } : {}) },
    select: {
      id: true,
      title: true,
      description: true,
      feedbackType: true,
      status: true,
      reach: true,
      impact: true,
      effort: true,
      category: true,
      targetMonth: true,
      createdAt: true,
      product: { select: { id: true, name: true } },
      project: { select: { id: true, name: true } },
      epic: { select: { id: true, title: true, taskNumber: true } },
      sprint: { select: { id: true, name: true, status: true } },
      createdBy: { select: { id: true, name: true, avatarUrl: true } },
      assignee: { select: { id: true, name: true, avatarUrl: true } },
      workItems: {
        select: {
          id: true, taskNumber: true, taskCode: true, spaceId: true,
          space: { select: { key: true, name: true } },
          assignee: { select: { id: true, name: true, avatarUrl: true } },
        },
        orderBy: { createdAt: "asc" },
        take: 1,
      },
      _count: { select: { comments: true, insights: true } },
      scoredAt: true,
      scoredBy: { select: { id: true, name: true, agentTokens: { select: { id: true }, take: 1 } } },
      scoreReasons: true,
      specMd: true,
      specAt: true,
      // Chỉ tab Discovery của dự án dùng (EXC-2088) — bảng chung không đọc (take 0), không gửi xuống.
      targets: {
        select: { target: { select: { id: true, name: true, projectId: true, sortOrder: true, createdAt: true } } },
        ...(project ? {} : { take: 0 }),
      },
    },
    orderBy: { createdAt: "desc" },
  });
  // Cột "Dự án": dự án Riêng tư người xem không có quyền → để trống (EXC-1788).
  const readableProjects = await readableProjectIds(session, rows.map((r) => r.project?.id));
  // Đã vào Backlog: người làm lấy từ work item (giao ở Backlog / panel / bulk / automation đều không ghi ngược vào
  // idea) → bảng Feedback luôn hiện đúng người đang nhận US, không lệch với Backlog.
  return rows.map(({ workItems, scoredBy, scoreReasons, targets, ...row }) => ({
    ...row,
    project: row.project && readableProjects.has(row.project.id) ? row.project : null,
    // Dự án Riêng tư không xem được → không lộ tên chỉ tiêu; chỉ giữ chỉ tiêu của dự án hiện tại.
    targets:
      row.project && readableProjects.has(row.project.id)
        ? visibleFeedbackTargets(targets.map((t) => t.target), row.project.id)
        : [],
    assignee: workItems[0] ? workItems[0].assignee : row.assignee,
    workItems: workItems.map((w) => ({ id: w.id, taskNumber: w.taskNumber, spaceId: w.spaceId, space: w.space })),
    scoredBy: scoredBy ? { id: scoredBy.id, name: scoredBy.name, isBot: scoredBy.agentTokens.length > 0 } : null,
    scoreReasons: readScoreReasons(scoreReasons),
  })) as FeedbackItem[];
}

export type FeedbackPatch = Partial<{
  title: string;
  description: string | null;
  feedbackType: FeedbackType;
  status: FeedbackStatus;
  reach: number;
  impact: number;
  effort: number;
  assigneeId: string | null;
  productId: string | null;
  projectId: string | null;
  epicId: string | null;
  sprintId: string | null;
  category: string | null;
  targetMonth: string | null;
  /**
   * OGS-326: lý do Không làm — BẮT BUỘC khi chuyển sang REJECTED (máy chủ chặn nếu trống, mọi đường gọi). Không lưu vào góp ý: thành dòng
   * hệ thống trong luồng trả lời + gửi người gửi. Bỏ qua khi không chuyển sang Không làm.
   */
  rejectReason: string;
}>;

/** Điểm 1–5 (số lạ / không phải số → lỗi thay vì ghi NaN). */
function clampScore(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new ActionError("Điểm không hợp lệ");
  return Math.min(5, Math.max(1, Math.round(v)));
}

/**
 * Tạo work item trong backlog của space chứa feedback. Loại + tên việc theo lib/feedback-approve-model.ts (OGS-297): space OGS → Task (lỗi:
 * Bug), space khác giữ cách cũ; không bao giờ ra Epic, không có Task lẫn Story → FEEDBACK_NO_WORK_TYPE. Tiêu đề quá ngắn → câu đầu của nội
 * dung. Có spec Agent PO → mô tả = spec + đoạn "Feedback gốc" (feedbackWorkItemHtml); không có → mô tả gốc như cũ.
 */
async function createBacklogItem(
  feedback: { id: string; title: string; description: string | null; specMd: string | null; feedbackType: string | null; createdById: string; assigneeId: string | null; productId: string | null; epicId: string | null; sprintId: string | null },
  space: { id: string; key: string },
) {
  const types = await db.workItemType.findMany({ where: { spaceId: space.id }, select: { id: true, name: true }, orderBy: { sortOrder: "asc" } });
  const type = pickFeedbackWorkType(types, feedback.feedbackType, spaceAllowsAgents(space.key));
  if (!type) throw new ActionError(FEEDBACK_NO_WORK_TYPE);

  // createWorkItem: kiểm quyền create_issue của space, cấp taskNumber, tạo Bug record, automation.
  const { createWorkItem } = await import("@/actions/work-items");
  const item = await createWorkItem({
    title: feedbackWorkItemTitle(feedback.title, feedback.description ? htmlToText(feedback.description) : null),
    // Mô tả có định dạng / ảnh chép nguyên; chữ thuần cũ → đoạn <p> giữ xuống dòng (OGS-8).
    description: feedbackWorkItemHtml(feedback.specMd, feedback.description) ?? (feedbackDescriptionHtml(feedback.description) || undefined),
    typeId: type.id,
    spaceId: space.id,
    assigneeId: feedback.assigneeId ?? undefined,
    productId: feedback.productId ?? undefined,
    parentId: feedback.epicId ?? undefined,
    sprintId: feedback.sprintId ?? undefined,
  });
  // createWorkItem chỉ nhận field client được phép gửi (docs/AUTHZ.md) → gắn idea + người báo ở server sau khi đã kiểm quyền.
  await db.workItem.update({ where: { id: item.id }, data: { ideaId: feedback.id, reporterId: feedback.createdById } });
  // OGS-331: mã người dùng thấy (toast "Đã chuyển vào backlog") — TASK-####, chưa có thì tên việc.
  return item.taskCode ?? item.title;
}

/**
 * Chủ của 1 feedback ("của mình"): người tạo, người làm (idea.assigneeId) và người làm của work item đã tạo từ nó (bảng
 * hiện người làm theo work item — getFeedbacks).
 */
function feedbackOwners(fb: { createdById: string; assigneeId: string | null; workItems: { assigneeId: string | null }[] }): OwnerIds {
  return [fb.createdById, fb.assigneeId, ...fb.workItems.map((w) => w.assigneeId)];
}

/** Trạng thái là một QUYẾT ĐỊNH ("issue.decide"): đặt vào hoặc gỡ khỏi Approved / Rejected. */
const DECISION_STATUSES: ReadonlySet<string> = new Set<FeedbackStatus>(["APPROVED", "REJECTED"]);

/** Quyền cần cho bản vá: field thường → "issue.edit"; đổi trạng thái chạm Approved / Rejected → "issue.decide". */
function patchPermissions(data: FeedbackPatch, currentStatus: string): SpacePermission[] {
  const needed = new Set<SpacePermission>();
  const statusChanges = data.status !== undefined && data.status !== currentStatus;
  if (statusChanges && (DECISION_STATUSES.has(data.status!) || DECISION_STATUSES.has(currentStatus))) needed.add("issue.decide");
  else if (data.status !== undefined) needed.add("issue.edit");
  // Lý do Không làm đi kèm trạng thái (không phải field sửa riêng).
  if (Object.keys(data).some((key) => key !== "status" && key !== "rejectReason")) needed.add("issue.edit");
  return [...needed];
}

async function assertProduct(productId: unknown): Promise<string | null> {
  if (productId === undefined || productId === null || productId === "") return null;
  const id = assertId(productId, "Sản phẩm");
  const product = await db.product.findUnique({ where: { id }, select: { id: true } });
  if (!product) throw new ActionError("Sản phẩm không tồn tại");
  return product.id;
}

/** Epic của space: cùng space, người gọi xem được (security level) và đúng loại Epic. */
async function assertFeedbackEpic(session: AuthSession, spaceId: string, epicId: unknown): Promise<string | null> {
  if (epicId === undefined || epicId === null || epicId === "") return null;
  const id = await assertSameSpaceFk(spaceId, "workItem", epicId, { visibleTo: session.user.id, label: "Epic" });
  const epic = await db.workItem.findUnique({ where: { id }, select: { workItemType: { select: { name: true } } } });
  if (epic?.workItemType?.name !== "Epic") throw new ActionError("Epic không tồn tại trong space này");
  return id;
}

/**
 * Work item đã tạo từ feedback mà bản vá đồng bộ sang (người làm / epic / sprint): mỗi item phải SỬA được (vai trò +
 * security level) — qua đúng guard của work item, không updateMany thô. Người làm mới phải là thành viên space của item.
 */
async function guardLinkedItems(
  session: AuthSession,
  linked: { id: string }[],
  assigneeId: string | null | undefined,
): Promise<AccessibleWorkItem[]> {
  const items: AccessibleWorkItem[] = [];
  for (const row of linked) {
    const item = await assertWorkItemAccess(session, row.id, "edit");
    if (assigneeId) await assertSpaceMemberUser(item.spaceId, assigneeId, "Người làm");
    items.push(item);
  }
  return items;
}

/** Tuỳ chọn khi duyệt (OGS-297). */
export interface FeedbackApproveOptions {
  /** Giao việc vừa tạo cho Agent Dev của space (chỉ CEO / Admin, chỉ space OGS, Agent Dev phải là thành viên space). */
  assignAgentDev?: boolean;
}

/**
 * Cập nhật feedback. Chuyển sang APPROVED = tự đưa vào Backlog (tạo work item nếu chưa có).
 * `options.assignAgentDev` (chỉ khi lần này tạo việc): người làm của việc = Agent Dev → vào luồng giao thẳng của Dev (đọc, hỏi PO rồi code).
 * Trả về mã work item vừa tạo (nếu có) để UI báo.
 */
export async function updateFeedback(id: string, data: FeedbackPatch, options?: FeedbackApproveOptions): Promise<{ workItemKey: string | null }> {
  const { session, space, feedbackId } = await requireFeedbackInSpace(id, "view");
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new ActionError("Dữ liệu không hợp lệ");
  const approveOptions = parseApproveOptions(options);
  const feedback = await db.idea.findFirst({
    where: { id: feedbackId, spaceId: space.id, feedbackType: { not: null } },
    select: {
      id: true, title: true, description: true, specMd: true, feedbackType: true, status: true,
      createdById: true, assigneeId: true, productId: true, projectId: true, epicId: true, sprintId: true,
      workItems: { select: { id: true, spaceId: true, assigneeId: true } },
    },
  });
  if (!feedback) throw new ActionError(FEEDBACK_NOT_FOUND);
  if (data.status !== undefined && !FEEDBACK_STATUSES.includes(data.status)) throw new ActionError("Invalid status");
  // OGS-326: chuyển sang Không làm phải có lý do — kiểm trước mọi lần ghi (gọi thẳng API cũng bị chặn).
  let rejectReason: string | null = null;
  if (needsRejectReason(feedback.status, data.status)) {
    try {
      rejectReason = feedbackRejectReason(data.rejectReason);
    } catch (err) {
      throw new ActionError(err instanceof Error ? err.message : "Lý do Không làm không hợp lệ");
    }
  }
  // "issue.edit": feedback của mình cần "Sửa việc của mình"; "issue.decide" không phân biệt của ai.
  const owners = feedbackOwners(feedback);
  for (const level of patchPermissions(data, feedback.status)) await assertOwnedSpaceAccess(session, space.id, level, owners);

  const clean: Prisma.IdeaUncheckedUpdateInput = {};
  if (data.title !== undefined) {
    const title = textInput(data.title, "Tiêu đề").trim();
    if (!title) throw new ActionError("Title is required");
    clean.title = title.slice(0, 200);
  }
  if ("description" in data) clean.description = descriptionInput(data.description);
  if (data.feedbackType !== undefined) {
    if (!FEEDBACK_TYPES.includes(data.feedbackType)) throw new ActionError("Invalid feedback type");
    clean.feedbackType = data.feedbackType;
  }
  if (data.reach !== undefined) clean.reach = clampScore(data.reach);
  if (data.impact !== undefined) clean.impact = clampScore(data.impact);
  if (data.effort !== undefined) clean.effort = clampScore(data.effort);
  // Người chỉnh tay điểm = người đã quyết điểm → Agent PO không chấm lại mục này nữa (lib/feedback-po.ts needsFeedbackScore). Giữ lý do
  // và spec của PO để người xem vẫn đọc được.
  if (data.reach !== undefined || data.impact !== undefined || data.effort !== undefined) {
    clean.scoredAt = new Date();
    clean.scoredById = session.user.id;
  }
  const syncProduct = "productId" in data;
  if (syncProduct) clean.productId = await assertProduct(data.productId);
  // Dự án = field thường ("issue.edit" như trên); không đụng work item đã tạo (Approved không tự gắn việc vào dự án).
  if ("projectId" in data) clean.projectId = await assertFeedbackProject(session, space.id, data.projectId);
  // EXC-2088: đổi / bỏ dự án → bỏ hết chỉ tiêu của dự án cũ (chỉ tiêu phải thuộc dự án hiện tại của feedback).
  const dropTargets = "projectId" in data && feedbackTargetsDropOnProjectChange(feedback.projectId, (clean.projectId as string | null) ?? null);
  const syncEpic = "epicId" in data;
  const epicId = syncEpic ? await assertFeedbackEpic(session, space.id, data.epicId) : undefined;
  if (syncEpic) clean.epicId = epicId;
  const syncSprint = "sprintId" in data;
  let sprintId: string | null | undefined;
  if (syncSprint) {
    sprintId = data.sprintId ? await assertSameSpaceFk(space.id, "sprint", data.sprintId, { label: "Sprint" }) : null;
    if (sprintId) {
      const sprint = await db.sprint.findUnique({ where: { id: sprintId }, select: { status: true } });
      if (sprint?.status === "COMPLETED") throw new ActionError("Sprint đã kết thúc");
    }
    clean.sprintId = sprintId;
  }
  if ("category" in data) {
    const theme = (data.category == null ? "" : textInput(data.category, "Theme")).trim().slice(0, 50) || null;
    // Theme gõ mới từ ô chọn → thêm luôn vào danh sách theme (= thêm theme, đã kiểm quyền sửa feedback ở trên).
    if (theme) {
      await db.feedbackTheme.upsert({
        where: { spaceId_name: { spaceId: space.id, name: theme } },
        create: { spaceId: space.id, name: theme, sortOrder: 999 },
        update: {},
      });
    }
    clean.category = theme;
  }
  if ("targetMonth" in data) {
    const m = (data.targetMonth == null ? "" : textInput(data.targetMonth, "Tháng")).trim() || null;
    if (m && !/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw new ActionError("Month must be YYYY-MM");
    clean.targetMonth = m;
  }
  const syncAssignee = "assigneeId" in data;
  const assigneeId = syncAssignee && data.assigneeId ? await assertSpaceMemberUser(space.id, data.assigneeId, "Người làm") : null;
  // OGS-297: chọn Agent MỚI làm người làm góp ý — chỉ space OGS, chỉ CEO / Admin (Agent đã gán từ trước giữ / gỡ được).
  if (syncAssignee) await assertNoNewAgents(space.id, [assigneeId], [feedback.assigneeId, ...feedback.workItems.map((w) => w.assigneeId)], session);
  if (syncAssignee) clean.assigneeId = assigneeId;

  // Đã vào Backlog: đổi người làm thì đổi luôn trên mọi work item đã tạo; đổi epic / sprint thì chỉ item trong space của
  // bảng (epic / sprint thuộc space này) — qua guard của work item.
  const toSync = syncAssignee
    ? feedback.workItems
    : syncEpic || syncSprint
      ? feedback.workItems.filter((w) => w.spaceId === space.id)
      : [];
  const linked = await guardLinkedItems(session, toSync, syncAssignee ? assigneeId : undefined);
  const linkedHere = linked.filter((item) => item.spaceId === space.id);
  // Đổi epic = đổi item cha của work item đã tạo: việc đang trong dây chuyền AI → chỉ người duyệt code hiện tại (PIC / người tạo /
  // admin) — như updateWorkItem; 1 việc không qua → bỏ cả lần sửa.
  if (syncEpic) {
    for (const item of linkedHere) await assertApprovalOwnershipChange(session, item, { parentId: epicId ?? null });
  }

  // Duyệt lần đầu (chưa có work item) → giữ chỗ trạng thái rồi tạo item; tạo lỗi thì trả lại trạng thái cũ.
  const approveToBacklog = data.status === "APPROVED" && feedback.workItems.length === 0;
  if (data.status !== undefined && !approveToBacklog) clean.status = data.status;
  // "Giao Agent Dev" (OGS-297): kiểm hết trước khi ghi gì.
  const agentDevId = approveToBacklog && approveOptions.assignAgentDev ? await resolveAgentDevForApprove(session, space) : null;

  // EXC-1791: đổi Epic cha → bỏ chỉ tiêu không thuộc dự án của Epic mới (luật "chỉ tiêu thuộc dự án hiện tại của việc").
  const epicProjectId = syncEpic && linkedHere.length > 0 ? await projectIdOfEpic(epicId ?? null) : null;

  await db.$transaction([
    db.idea.update({ where: { id: feedback.id }, data: clean }),
    ...(dropTargets ? [db.ideaTarget.deleteMany({ where: { ideaId: feedback.id } })] : []),
    // OGS-175: việc Riêng tư chỉ giao cho người tạo (hoặc bỏ trống) → không đồng bộ người làm khác sang.
    ...(syncAssignee
      ? linked.map((item) => db.workItem.updateMany({ where: { id: item.id, ...(assigneeId ? { OR: [{ isPrivate: false }, { reporterId: assigneeId }] } : {}) }, data: { assigneeId } }))
      : []),
    // Đổi epic → work item đã tạo (trong space của bảng) chuyển sang epic mới.
    ...(syncEpic ? linkedHere.map((item) => db.workItem.update({ where: { id: item.id }, data: { parentId: epicId ?? null } })) : []),
    ...(syncEpic ? linkedHere.map((item) => dropItemTargetsOutside(db, item.id, epicProjectId)) : []),
    // Đổi sprint → work item đã tạo cũng chuyển sang sprint đó.
    ...(syncSprint ? linkedHere.map((item) => db.workItem.update({ where: { id: item.id }, data: { sprintId: sprintId ?? null } })) : []),
  ]);

  let workItemKey: string | null = null;
  if (approveToBacklog) {
    // 2 người duyệt cùng lúc: chỉ người giữ được chỗ mới tạo item, tránh tạo trùng.
    const claimed = await db.idea.updateMany({ where: { id: feedback.id, status: { not: "APPROVED" } }, data: { status: "APPROVED" } });
    if (claimed.count > 0) {
      try {
        workItemKey = await createBacklogItem(
          {
            ...feedback,
            assigneeId: agentDevId ?? (syncAssignee ? assigneeId : feedback.assigneeId),
            productId: syncProduct ? (clean.productId as string | null) : feedback.productId,
            epicId: syncEpic ? (epicId ?? null) : feedback.epicId,
            sprintId: syncSprint ? (sprintId ?? null) : feedback.sprintId,
          },
          space,
        );
      } catch (e) {
        await db.idea.update({ where: { id: feedback.id }, data: { status: feedback.status } });
        throw e;
      }
      revalidatePath(`/spaces/${space.id}`);
    }
  }

  // OGS-326: dòng hệ thống trong luồng trả lời + báo người gửi (sau khi đã lưu; lỗi chỉ ghi log).
  if (rejectReason) await recordFeedbackRejected(feedback.id, rejectReason, session.user.id);
  const approvedNow = data.status === "APPROVED" && feedback.status !== "APPROVED" && (approveToBacklog ? workItemKey !== null : true);
  if (approvedNow) await recordFeedbackApproved(feedback.id, session.user.id);
  if (rejectReason || approvedNow) revalidatePath("/feedback");

  revalidateFeedback(space.id);
  for (const sid of new Set(linked.map((w) => w.spaceId))) if (sid) revalidatePath(`/spaces/${sid}`);
  return { workItemKey };
}

/** Agent Dev nhận việc khi duyệt có bật "Giao Agent Dev": người gọi là CEO / Admin, space cho chọn Agent, Agent Dev là thành viên space. */
async function resolveAgentDevForApprove(session: AuthSession, space: { id: string; key: string }): Promise<string> {
  if (!(await viewerSeesAgents(session))) throw new ActionError(FEEDBACK_AGENT_DEV_DENIED);
  if (!spaceAllowsAgents(space.key)) throw new ActionError(AGENT_NOT_ALLOWED_IN_SPACE);
  const dev = await findSpaceAgentDev(space.id);
  if (!dev) throw new ActionError(FEEDBACK_AGENT_DEV_MISSING);
  return dev.id;
}

// ── Epic ─────────────────────────────────────────────────────────────────────────────

/** Epic của space chứa bảng (người xem thấy được — security level) — chọn để gom feedback; item tạo khi Approved nằm dưới epic. */
export async function getFeedbackEpics(spaceId?: string) {
  const { session, space } = await requireFeedbackAccess("view", spaceId);
  const epics = await db.workItem.findMany({
    where: { AND: [readableWorkItemWhere(session), { spaceId: space.id, workItemType: { name: "Epic" } }] },
    select: { id: true, title: true, taskNumber: true, taskCode: true },
    orderBy: { taskNumber: "desc" },
  });
  return epics.map((e) => ({ ...e, key: e.taskCode }));
}

// ── Dự án ────────────────────────────────────────────────────────────────────────────

/** Dự án của space chứa bảng — lựa chọn cho cột "Dự án" (EXC-1563). Thành viên space xem được mọi dự án của space. */
export async function getFeedbackProjects(spaceId?: string): Promise<{ id: string; name: string }[]> {
  const { session, space } = await requireFeedbackAccess("view", spaceId);
  const projects = await db.spaceProject.findMany({
    // Chỉ dự án người xem thấy được (EXC-1788).
    where: { AND: [await readableProjectWhere(session), { spaceId: space.id }] },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return projects.sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

// ── Chỉ tiêu (tab Discovery của dự án — EXC-2088) ─────────────────────────────────────

/**
 * Chỉ tiêu của 1 dự án trong space chứa bảng — lựa chọn cho cột "Chỉ tiêu" và thứ tự nhóm khi Group by "Chỉ tiêu". Dự án không thuộc
 * space / Riêng tư người xem không thấy → [] (không lộ tên chỉ tiêu).
 */
export async function getFeedbackProjectTargets(spaceId: string, projectId: string): Promise<FeedbackTargetRef[]> {
  const { session, space } = await requireFeedbackAccess("view", spaceId);
  const id = assertId(projectId, "Dự án");
  const project = await db.spaceProject.findUnique({
    where: { id },
    select: { spaceId: true, targets: { select: { id: true, name: true, sortOrder: true, createdAt: true } } },
  });
  if (!project || project.spaceId !== space.id || !(await canViewProjectId(session, id))) return [];
  return project.targets.sort(compareProjectTargets).map((t) => ({ id: t.id, name: t.name }));
}

const feedbackTargetsSchema = z.strictObject({
  feedbackId: z.string().trim().min(1).max(40),
  targetIds: z.array(z.string().trim().min(1).max(40)).max(PROJECT_TARGETS_MAX, `Mỗi feedback gắn tối đa ${PROJECT_TARGETS_MAX} chỉ tiêu`),
});

/**
 * Lưu cả bộ chỉ tiêu của 1 feedback (thay toàn bộ). Quyền = sửa được feedback đó (như updateFeedback: "issue.edit", hoặc
 * "issue.edit_own" với feedback của mình). Chỉ tiêu phải thuộc dự án hiện tại của feedback — gọi thẳng với chỉ tiêu dự án khác bị chặn,
 * không ghi gì.
 */
export async function setFeedbackTargets(input: { feedbackId: string; targetIds: string[] }): Promise<void> {
  const data = parseInput(feedbackTargetsSchema, input);
  const { session, space, feedbackId } = await requireFeedbackInSpace(data.feedbackId, "view");
  const feedback = await db.idea.findFirst({
    where: { id: feedbackId, spaceId: space.id, feedbackType: { not: null } },
    select: { id: true, projectId: true, createdById: true, assigneeId: true, workItems: { select: { assigneeId: true } } },
  });
  if (!feedback) throw new ActionError(FEEDBACK_NOT_FOUND);
  await assertOwnedSpaceAccess(session, space.id, "issue.edit", feedbackOwners(feedback));
  if (!feedback.projectId) throw new ActionError(FEEDBACK_TARGETS_NEED_PROJECT);
  if (!(await canViewProjectId(session, feedback.projectId))) throw new ActionError(PROJECT_PRIVATE_MESSAGE);
  const targetIds = uniqueIds(data.targetIds);
  if ((await unknownProjectTargetIds(feedback.projectId, targetIds)).length > 0) throw new ActionError(FEEDBACK_TARGETS_OUTSIDE_PROJECT);
  await db.$transaction([
    db.ideaTarget.deleteMany({ where: { ideaId: feedback.id } }),
    db.ideaTarget.createMany({ data: targetIds.map((targetId) => ({ ideaId: feedback.id, targetId })), skipDuplicates: true }),
  ]);
  revalidateFeedback(space.id);
}

// ── Sprint ───────────────────────────────────────────────────────────────────────────

/** Sprint chưa kết thúc của space phát triển (đang chạy trước, rồi tới sprint lên kế hoạch). */
export async function getFeedbackSprints(spaceId?: string) {
  const { space } = await requireFeedbackAccess("view", spaceId);
  const sprints = await db.sprint.findMany({
    where: { spaceId: space.id, status: { not: "COMPLETED" } },
    select: { id: true, name: true, status: true, startDate: true, endDate: true },
    orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
  });
  return sprints.sort((a, b) => (a.status === "ACTIVE" ? 0 : 1) - (b.status === "ACTIVE" ? 0 : 1));
}

// ── Theme (thêm / đổi tên / xoá) ─────────────────────────────────────────────────────

/** Tên theme: danh sách đã lưu + theme đang dùng mà chưa có trong danh sách. */
export async function getFeedbackThemes(spaceId?: string): Promise<string[]> {
  const { space } = await requireFeedbackAccess("view", spaceId);
  const [saved, used] = await Promise.all([
    db.feedbackTheme.findMany({ where: { spaceId: space.id }, select: { name: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }).catch(() => []),
    db.idea.findMany({
      where: { spaceId: space.id, feedbackType: { not: null }, category: { not: null } },
      select: { category: true },
      distinct: ["category"],
    }),
  ]);
  const names = saved.map((t) => t.name);
  for (const u of used) if (u.category && !names.includes(u.category)) names.push(u.category);
  return names;
}

function cleanThemeName(name: unknown) {
  const n = textInput(name, "Tên theme").trim().slice(0, 50);
  if (!n) throw new ActionError("Tên theme không được trống");
  return n;
}

/**
 * Thêm theme = thêm 1 lựa chọn cho field Theme (không đụng feedback nào) → "issue.edit_own": ai sửa được feedback của mình
 * cũng gõ theme mới được từ ô chọn (updateFeedback).
 */
export async function addFeedbackTheme(name: string, spaceId?: string) {
  const { space } = await requireFeedbackAccess("issue.edit_own", spaceId);
  const n = cleanThemeName(name);
  const max = await db.feedbackTheme.aggregate({ where: { spaceId: space.id }, _max: { sortOrder: true } });
  await db.feedbackTheme.upsert({
    where: { spaceId_name: { spaceId: space.id, name: n } },
    create: { spaceId: space.id, name: n, sortOrder: (max._max.sortOrder ?? 0) + 1 },
    update: {},
  });
  revalidateFeedback(space.id);
}

/** Đổi tên theme — mọi feedback đang gắn theme cũ chuyển sang tên mới (trùng tên có sẵn = gộp). Ghi đè hàng loạt: "issue.delete". */
export async function renameFeedbackTheme(oldName: string, newName: string, spaceId?: string) {
  const { space } = await requireFeedbackAccess("issue.delete", spaceId);
  const from = cleanThemeName(oldName);
  const to = cleanThemeName(newName);
  if (from === to) return;
  await db.$transaction(async (tx) => {
    const old = await tx.feedbackTheme.findUnique({ where: { spaceId_name: { spaceId: space.id, name: from } } });
    const exists = await tx.feedbackTheme.findUnique({ where: { spaceId_name: { spaceId: space.id, name: to } } });
    if (old) await tx.feedbackTheme.delete({ where: { spaceId_name: { spaceId: space.id, name: from } } });
    if (!exists) await tx.feedbackTheme.create({ data: { spaceId: space.id, name: to, sortOrder: old?.sortOrder ?? 999 } });
    await tx.idea.updateMany({ where: { spaceId: space.id, feedbackType: { not: null }, category: from }, data: { category: to } });
  });
  revalidateFeedback(space.id);
}

/** Xoá theme — feedback đang gắn theme đó trở về "không theme". "issue.delete". */
export async function deleteFeedbackTheme(name: string, spaceId?: string) {
  const { space } = await requireFeedbackAccess("issue.delete", spaceId);
  const n = cleanThemeName(name);
  await db.$transaction([
    db.feedbackTheme.deleteMany({ where: { spaceId: space.id, name: n } }),
    db.idea.updateMany({ where: { spaceId: space.id, feedbackType: { not: null }, category: n }, data: { category: null } }),
  ]);
  revalidateFeedback(space.id);
}

// ── Comments & Insights (tab trong ngăn chi tiết) ───────────────────────────────────────

/**
 * Feedback theo id → kiểm quyền `level` trên space chứa nó (space đó phải có bảng Feedback). Không có / không xem được
 * → cùng 1 câu FEEDBACK_NOT_FOUND (không lộ feedback nào có thật); xem được mà thiếu quyền → câu của assertSpaceAccess.
 */
async function requireFeedbackInSpace(id: unknown, level: FeedbackLevel = "view") {
  const feedbackId = assertId(id, "Mã feedback");
  const session = await requireAuth();
  const fb = await db.idea.findFirst({ where: { id: feedbackId, feedbackType: { not: null } }, select: { spaceId: true } });
  const space = fb?.spaceId ? await findFeedbackBoardSpace(fb.spaceId) : null;
  if (!space || !(await canAccessSpace(session, space.id, "read"))) throw new ActionError(FEEDBACK_NOT_FOUND);
  if (level !== "view") await assertSpaceAccess(session, space.id, level);
  return { session, space, feedbackId };
}

/** Bình luận / insight của feedback không xem được → "không tồn tại" của chính nó (không lộ feedback). */
function asNotFound(message: string) {
  return (err: unknown): never => {
    if (err instanceof ActionError && err.message === FEEDBACK_NOT_FOUND) throw new ActionError(message);
    throw err;
  };
}

/** Xoá bình luận / insight: người viết, hoặc người có "comment.delete" trong space (ADMIN luôn được). */
async function assertCanRemove(session: AuthSession, spaceId: string, authorId: string): Promise<void> {
  if (authorId === session.user.id) return;
  if (!(await canAccessSpace(session, spaceId, "comment.delete"))) throw new ActionError(MODERATE_DENIED);
}

export type FeedbackComment = { id: string; content: string; createdAt: Date; author: { id: string; name: string | null; avatarUrl?: string | null } };
export type FeedbackInsight = { id: string; content: string; link: string | null; createdAt: Date; author: { id: string; name: string | null; avatarUrl?: string | null } };

export async function getFeedbackActivity(id: string): Promise<{ comments: FeedbackComment[]; insights: FeedbackInsight[] }> {
  const { feedbackId } = await requireFeedbackInSpace(id);
  const [comments, insights] = await Promise.all([
    db.comment.findMany({
      where: { ideaId: feedbackId },
      select: { id: true, content: true, createdAt: true, author: { select: { id: true, name: true, avatarUrl: true } } },
      orderBy: { createdAt: "asc" },
    }),
    db.ideaInsight.findMany({
      where: { ideaId: feedbackId },
      select: { id: true, content: true, link: true, createdAt: true, author: { select: { id: true, name: true, avatarUrl: true } } },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  return { comments, insights };
}

export async function addFeedbackComment(id: string, content: string) {
  const { session, space, feedbackId } = await requireFeedbackInSpace(id, "comment.create");
  const text = textInput(content, "Bình luận").trim();
  if (!text) throw new ActionError("Comment is empty");
  await db.comment.create({ data: { content: text.slice(0, 10000), ideaId: feedbackId, authorId: session.user.id } });
  revalidateFeedback(space.id);
}

/**
 * Xoá feedback ("issue.delete", hoặc "issue.delete_own" với feedback của mình). Work item đã tạo trong Backlog vẫn giữ
 * (chỉ mất liên kết); comment / insight bị xoá theo.
 */
export async function deleteFeedback(id: string) {
  const { session, space, feedbackId } = await requireFeedbackInSpace(id, "view");
  const fb = await db.idea.findUniqueOrThrow({
    where: { id: feedbackId },
    select: { createdById: true, assigneeId: true, workItems: { select: { assigneeId: true } } },
  });
  await assertOwnedSpaceAccess(session, space.id, "issue.delete", feedbackOwners(fb));
  await db.idea.delete({ where: { id: feedbackId } });
  revalidateFeedback(space.id);
}

/**
 * Xoá nhiều feedback (ô tick trên bảng — OGS-269). Mỗi mục kiểm quyền đúng như deleteFeedback; mục thiếu quyền bị bỏ qua
 * (đếm `denied`), mục không có / không xem được đếm `missing` (không lộ mục nào có thật). Xoá hẳn như nút Xoá lẻ: comment /
 * insight / vote xoá theo khoá ngoại, work item đã tạo giữ nguyên (chỉ mất liên kết).
 */
export async function deleteFeedbacks(ids: string[]): Promise<FeedbackBulkDeleteResult> {
  const session = await requireAuth();
  const feedbackIds = assertIdArray(ids, FEEDBACK_BULK_DELETE_MAX, "Danh sách phản hồi");
  if (feedbackIds.length === 0) return { deletedIds: [], denied: 0, missing: 0 };
  const rows = await db.idea.findMany({
    where: { id: { in: feedbackIds }, feedbackType: { not: null } },
    select: { id: true, spaceId: true, createdById: true, assigneeId: true, workItems: { select: { assigneeId: true } } },
  });
  // Space có bảng Feedback + người gọi xem được — kiểm 1 lần mỗi space (như requireFeedbackInSpace).
  const boardSpaces = new Map<string, boolean>();
  const allowed: { id: string; spaceId: string }[] = [];
  let denied = 0;
  for (const row of rows) {
    const spaceId = row.spaceId;
    if (!spaceId) continue;
    if (!boardSpaces.has(spaceId)) {
      const board = await findFeedbackBoardSpace(spaceId);
      boardSpaces.set(spaceId, board !== null && (await canAccessSpace(session, spaceId, "read")));
    }
    if (!boardSpaces.get(spaceId)) continue;
    if (await canAccessOwned(session, spaceId, "issue.delete", feedbackOwners(row))) allowed.push({ id: row.id, spaceId });
    else denied += 1;
  }
  const allowedIds = allowed.map((a) => a.id);
  if (allowedIds.length > 0) {
    // Lọc lại theo đúng space đã kiểm — feedback bị chuyển space giữa chừng không bị xoá theo quyền cũ.
    const stillThere = await db.idea.findMany({
      where: { OR: allowed.map((a) => ({ id: a.id, spaceId: a.spaceId })) },
      select: { id: true },
    });
    const deletable = stillThere.map((r) => r.id);
    if (deletable.length > 0) await db.idea.deleteMany({ where: { id: { in: deletable } } });
    for (const spaceId of new Set(allowed.map((a) => a.spaceId))) revalidateFeedback(spaceId);
    return { deletedIds: deletable, denied, missing: feedbackIds.length - deletable.length - denied };
  }
  return { deletedIds: [], denied, missing: feedbackIds.length - denied };
}

/** Bình luận của 1 feedback (id đã kiểm) + space chứa feedback (người gọi xem được). */
async function loadFeedbackComment(commentId: unknown) {
  const id = assertId(commentId, "Mã bình luận");
  const c = await db.comment.findUnique({ where: { id }, select: { id: true, authorId: true, ideaId: true } });
  if (!c?.ideaId) throw new ActionError(COMMENT_NOT_FOUND);
  const { session, space } = await requireFeedbackInSpace(c.ideaId).catch(asNotFound(COMMENT_NOT_FOUND));
  return { session, space, comment: c };
}

export async function updateFeedbackComment(commentId: string, content: string) {
  const { session, space, comment } = await loadFeedbackComment(commentId);
  if (comment.authorId !== session.user.id) throw new ActionError("Chỉ người viết mới sửa được bình luận");
  const text = textInput(content, "Bình luận").trim();
  if (!text) throw new ActionError("Comment is empty");
  await db.comment.update({ where: { id: comment.id }, data: { content: text.slice(0, 10000) } });
  revalidateFeedback(space.id);
}

export async function deleteFeedbackComment(commentId: string) {
  const { session, space, comment } = await loadFeedbackComment(commentId);
  await assertCanRemove(session, space.id, comment.authorId);
  await db.comment.delete({ where: { id: comment.id } });
  revalidateFeedback(space.id);
}

/** Nội dung insight từ client: chữ và / hoặc link http(s). */
function insightInput(data: unknown): { content: string; link: string | null } {
  if (!data || typeof data !== "object") throw new ActionError("Insight không hợp lệ");
  const raw = data as { content?: unknown; link?: unknown };
  const content = textInput(raw.content ?? "", "Nội dung insight").trim();
  const link = (raw.link == null ? "" : textInput(raw.link, "Link")).trim() || null;
  if (!content && !link) throw new ActionError("Insight is empty");
  if (link && !/^https?:\/\//i.test(link)) throw new ActionError("Link phải bắt đầu bằng http:// hoặc https://");
  return { content: content.slice(0, 10000), link: link?.slice(0, 2000) ?? null };
}

export async function addFeedbackInsight(id: string, data: { content: string; link?: string }) {
  const { session, space, feedbackId } = await requireFeedbackInSpace(id, "comment.create");
  const input = insightInput(data);
  await db.ideaInsight.create({ data: { ideaId: feedbackId, ...input, authorId: session.user.id } });
  revalidateFeedback(space.id);
}

/** Insight (id đã kiểm) + space chứa feedback của nó (người gọi xem được). */
async function loadFeedbackInsight(insightId: unknown) {
  const id = assertId(insightId, "Mã insight");
  const ins = await db.ideaInsight.findUnique({ where: { id }, select: { id: true, authorId: true, ideaId: true } });
  if (!ins) throw new ActionError(INSIGHT_NOT_FOUND);
  const { session, space } = await requireFeedbackInSpace(ins.ideaId).catch(asNotFound(INSIGHT_NOT_FOUND));
  return { session, space, insight: ins };
}

export async function updateFeedbackInsight(insightId: string, data: { content: string; link?: string }) {
  const { session, space, insight } = await loadFeedbackInsight(insightId);
  if (insight.authorId !== session.user.id) throw new ActionError("Chỉ người tạo mới sửa được insight");
  await db.ideaInsight.update({ where: { id: insight.id }, data: insightInput(data) });
  revalidateFeedback(space.id);
}

export async function deleteFeedbackInsight(insightId: string) {
  const { session, space, insight } = await loadFeedbackInsight(insightId);
  await assertCanRemove(session, space.id, insight.authorId);
  await db.ideaInsight.delete({ where: { id: insight.id } });
  revalidateFeedback(space.id);
}

// ── Field settings (mô tả thang điểm từng cột, kiểu Jira) ─────────────────────────────

export async function getFeedbackFieldSettings(spaceId?: string): Promise<Record<string, string>> {
  const { space } = await requireFeedbackAccess("view", spaceId);
  try {
    const rows = await db.feedbackFieldSetting.findMany({ where: { spaceId: space.id }, select: { key: true, description: true } });
    return Object.fromEntries(rows.map((r) => [r.key, r.description ?? ""]));
  } catch {
    // Chưa chạy SQL tạo bảng feedback_field_setting → dùng mô tả mặc định.
    return {};
  }
}

const FIELD_KEYS = new Set([
  "title", "kind", "product", "project", "theme", "insights", "comments", "reach", "impact", "effort",
  "score", "status", "month", "sprint", "assignee", "reporter", "created", "epic", "target",
]);

/** Mô tả field = cấu hình bảng của space: "space.manage". */
export async function saveFeedbackFieldSetting(key: string, description: string, spaceId?: string) {
  const { space } = await requireFeedbackAccess("space.manage", spaceId);
  if (typeof key !== "string" || !FIELD_KEYS.has(key)) throw new ActionError("Unknown field");
  const text = textInput(description, "Mô tả").trim().slice(0, 5000);
  try {
    await db.feedbackFieldSetting.upsert({
      where: { spaceId_key: { spaceId: space.id, key } },
      create: { spaceId: space.id, key, description: text },
      update: { description: text },
    });
  } catch {
    throw new ActionError("Chưa có bảng feedback_field_setting — chạy SQL tạo bảng trước");
  }
  revalidateFeedback(space.id);
}
