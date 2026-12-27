"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { invalidateCache } from "@/lib/cache";
import { createBugSchema, updateBugSchema, type CreateBugInput } from "@/lib/validations/bug";
import { assertResolveGate } from "@/lib/bug-rules";
import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { r2, R2_BUCKET } from "@/lib/r2";
import { uploadedFileKey } from "@/lib/upload-route";
import { createNotification } from "@/lib/notify";
import { ActionError } from "@/lib/action-error";
import { parseInput } from "@/lib/validations/goal";
import {
  assertId,
  assertOwnedSpaceAccess,
  assertSpaceAccess,
  assertSpaceMemberUser,
  assertWorkItemAccess,
  isId,
  userHasPermission,
  type AccessLevel,
} from "@/lib/authz";
import { readableQmsWhere } from "@/lib/qms-access";
import { IN_DELIVERY } from "@/lib/intake";
import { statusGateErrorOf } from "@/lib/work-item-status-gate";
import { isDirectApprovalMove, taskReviewLockErrorOf } from "@/lib/task-review-gate";
import { recordDirectCeoApproval } from "@/lib/task-approval-server";
import { syncFeedbackThreadForWorkItems } from "@/lib/feedback-thread";

// Bug QMS (model Bug, khác work item loại Bug). Đọc (readableQmsWhere): bug thuộc space → thành viên space đó / ADMIN;
// bug không thuộc space nào → mọi người đã đăng nhập (tracker QMS dùng chung).
// Ghi: bug gắn space → cần quyền space ("create" tạo, "edit" sửa / đính kèm, "delete" xoá — "của mình" khi mình báo /
// được giao bug, không thì cần quyền "của người khác"), người được giao phải là thành viên space; bug gắn work item → sửa status / người được giao (đồng bộ sang work item) cần quyền SỬA work item đó.
// Không đưa bug ra khỏi space (spaceId "" / null) — sẽ lộ bug cho cả công ty. Không spread input client vào Prisma.
// Luật role "DEV" toàn cục (không tạo / xoá, chỉ sửa 4 trường) giữ nguyên — owner chốt.

const BUG_NOT_FOUND = "Bug không tồn tại";
const BUG_LEAVE_SPACE = "Không thể đưa bug ra khỏi space — chỉ chuyển được sang space khác";

const STORY_STATUS_OF_BUG: Record<string, "TODO" | "IN_PROGRESS" | "DONE"> = { NEW: "TODO", IN_PROGRESS: "IN_PROGRESS", RESOLVED: "DONE" };

/**
 * Đổi trạng thái việc liên kết theo bug. Đi qua bước kiểm trạng thái như mọi đường đổi khác (OGS-84 — PIC, minh chứng…):
 * việc không đạt → giữ nguyên trạng thái việc, ghi log; bug vẫn lưu / đóng bình thường.
 */
async function syncLinkedItemStatus(session: AuthSession, workItemId: string, bugStatus: string, bugId: string): Promise<void> {
  const storyStatus = STORY_STATUS_OF_BUG[bugStatus];
  if (!storyStatus) return;
  const row = await db.workItem.findUnique({
    where: { id: workItemId },
    select: { id: true, spaceId: true, status: true, assigneeId: true, reviewerId: true, blockedReason: true, typeId: true, resultLinks: true },
  });
  if (!row || row.status === storyStatus) return;
  // OGS-153 / OGS-172: việc của người đang Chờ duyệt → Hoàn thành chỉ CEO / Quản trị.
  const lockError = await taskReviewLockErrorOf({ fromStatus: row.status, assigneeId: row.assigneeId, toStatus: storyStatus, actor: session });
  const gateError = lockError ?? await statusGateErrorOf({
    workItemId: row.id,
    status: storyStatus,
    assigneeId: row.assigneeId,
    blockedReason: row.blockedReason,
    typeId: row.typeId,
    resultLinks: row.resultLinks,
    statusChanged: true,
    approval: { spaceId: row.spaceId, fromStatus: row.status, assigneeId: row.assigneeId, reviewerId: row.reviewerId, actor: session },
  });
  if (gateError) {
    console.warn(`[bugs] Bug ${bugId} → ${bugStatus}: không đổi việc liên kết ${row.id} sang ${storyStatus} — ${gateError}`);
    return;
  }
  // Discovery: item chưa quyết định làm không đổi trạng thái theo bug (thực tế không xảy ra — có Bug liên kết thì
  // không đưa về Discovery được).
  const moved = await db.workItem.updateMany({ where: { id: row.id, ...IN_DELIVERY }, data: { status: storyStatus } });
  // OGS-172: CEO / Quản trị đóng Bug → việc Chờ duyệt sang Hoàn thành → ghi dòng duyệt cấp 2.
  if (moved.count > 0 && isDirectApprovalMove(row.status, storyStatus)) await recordDirectCeoApproval([row], session.user.id);
  // OGS-326: việc tạo từ góp ý Hoàn thành / mở lại theo bug → luồng trả lời góp ý (+ báo người gửi khi Xong).
  if (moved.count > 0) await syncFeedbackThreadForWorkItems([row.id], session.user.id);
}

/** Id bug nếu người gọi xem được, ngược lại null (đọc: trả rỗng / null thay vì báo lỗi). */
async function readableBugId(session: AuthSession, bugId: unknown): Promise<string | null> {
  if (!isId(bugId)) return null;
  const bug = await db.bug.findFirst({ where: { AND: [{ id: bugId }, readableQmsWhere(session)] }, select: { id: true } });
  return bug?.id ?? null;
}

/** Người được giao: bug thuộc space → thành viên space đó (hoặc ADMIN); không thuộc space → chỉ cần id hợp lệ. */
async function bugAssignee(spaceId: string | null, assigneeId: string | null | undefined): Promise<string | null> {
  if (!assigneeId) return null;
  return spaceId ? assertSpaceMemberUser(spaceId, assigneeId, "Người được giao") : assertId(assigneeId, "Người được giao");
}

/**
 * Bug + quyền ghi `level` trên space của nó (bug không gắn space: chỉ cần đăng nhập, như trước). Sửa / xoá: quyền "của
 * người khác", hoặc "của mình" khi người gọi báo (reporter) / được giao (assignee) bug.
 */
async function assertBugWritable(session: AuthSession, bugId: unknown, level: AccessLevel) {
  const id = assertId(bugId, "Mã bug");
  const bug = await db.bug.findUnique({
    where: { id },
    select: {
      id: true, spaceId: true, workItemId: true, status: true, rootCause: true, solution: true, expectedSolveDate: true,
      reporterId: true, assigneeId: true,
    },
  });
  if (!bug) throw new ActionError(BUG_NOT_FOUND);
  if (bug.spaceId) await assertOwnedSpaceAccess(session, bug.spaceId, level, [bug.reporterId, bug.assigneeId]);
  return bug;
}

/** zod v4 `.partial()` vẫn điền giá trị default (description "", status "NEW"…) → chỉ giữ key client thật sự gửi. */
function onlySentKeys<T extends object>(parsed: T, input: Record<string, unknown>): Partial<T> {
  return Object.fromEntries(Object.entries(parsed).filter(([key]) => Object.hasOwn(input, key))) as Partial<T>;
}

function solveDate(value: string | undefined): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === "") return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new ActionError("Expected solve date không hợp lệ");
  return date;
}

export async function createBug(data: CreateBugInput) {
  const session = await requireAuth();
  if (session.user.role === "DEV") throw new ActionError("Not authorized to create bugs");

  const validated = parseInput(createBugSchema, data);
  const spaceId = validated.spaceId ? await assertSpaceAccess(session, validated.spaceId, "create") : null;

  const bug = await db.bug.create({
    data: {
      title: validated.title,
      description: validated.description,
      environment: validated.environment,
      severity: validated.severity,
      status: validated.status,
      stepsToReproduce: validated.stepsToReproduce,
      rootCause: validated.rootCause,
      solution: validated.solution,
      expectedSolveDate: solveDate(validated.expectedSolveDate) ?? null,
      spaceId,
      productId: validated.productId ? assertId(validated.productId, "Sản phẩm") : null,
      assigneeId: await bugAssignee(spaceId, validated.assigneeId),
      reporterId: session.user.id,
    },
  });

  // Notify assignee
  if (validated.assigneeId && validated.assigneeId !== session.user.id) {
    createNotification({
      userId: validated.assigneeId,
      type: "bug_assigned",
      title: "Bug assigned to you",
      message: validated.title,
      link: `/bugs/${bug.id}`,
    }).catch(() => {});
  }

  invalidateCache("dashboard:");
  revalidatePath("/bugs");
  revalidatePath("/");
  return bug;
}

export async function updateBug(id: string, data: Record<string, unknown>) {
  const session = await requireAuth();
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new ActionError("Dữ liệu không hợp lệ");

  if (session.user.role === "DEV") {
    const allowedKeys = ["status", "rootCause", "solution", "expectedSolveDate"];
    if (Object.keys(data).some((k) => !allowedKeys.includes(k))) {
      throw new ActionError("Dev can only update status, root cause, solution, and expected solve date");
    }
  }

  const validated = onlySentKeys(parseInput(updateBugSchema, data), data);

  // Bug hiện tại (+ quyền sửa trong space của bug).
  const current = await assertBugWritable(session, id, "edit");
  // Chuyển bug sang space khác → cần quyền tạo ở space đích. Bỏ space ("" / null) → từ chối (bug lộ ra cả công ty).
  if (validated.spaceId !== undefined && !validated.spaceId && current.spaceId) throw new ActionError(BUG_LEAVE_SPACE);
  const nextSpaceId = validated.spaceId
    ? validated.spaceId === current.spaceId
      ? current.spaceId
      : await assertSpaceAccess(session, validated.spaceId, "create")
    : current.spaceId;
  const assigneeId = validated.assigneeId !== undefined ? await bugAssignee(nextSpaceId, validated.assigneeId) : undefined;
  // Status / người được giao được đồng bộ sang work item liên kết → phải có quyền SỬA work item đó.
  const syncsWorkItem = current.workItemId && (validated.status !== undefined || validated.assigneeId !== undefined);
  const linkedItem = syncsWorkItem ? await assertWorkItemAccess(session, current.workItemId, "edit") : null;

  // Block RESOLVED without root cause, solution, expected solve date.
  // Centralized in @/lib/bug-rules so the gate stays consistent across surfaces.
  if (validated.status === "RESOLVED" && current) {
    assertResolveGate({
      rootCause: validated.rootCause ?? current.rootCause,
      solution: validated.solution ?? current.solution,
      expectedSolveDate: validated.expectedSolveDate ?? current.expectedSolveDate,
    });
  }

  // Auto-set resolvedAt/resolvedById when status changes to RESOLVED/CLOSED
  const updateData: Prisma.BugUncheckedUpdateInput = {
    ...(validated.title !== undefined && { title: validated.title }),
    ...(validated.description !== undefined && { description: validated.description }),
    ...(validated.environment !== undefined && { environment: validated.environment }),
    ...(validated.severity !== undefined && { severity: validated.severity }),
    ...(validated.status !== undefined && { status: validated.status }),
    ...(validated.stepsToReproduce !== undefined && { stepsToReproduce: validated.stepsToReproduce }),
    ...(validated.rootCause !== undefined && { rootCause: validated.rootCause }),
    ...(validated.solution !== undefined && { solution: validated.solution }),
    ...(nextSpaceId !== current.spaceId && { spaceId: nextSpaceId }),
    ...(validated.productId !== undefined && { productId: validated.productId ? assertId(validated.productId, "Sản phẩm") : null }),
    ...(assigneeId !== undefined && { assigneeId }),
  };
  const expectedSolveDate = solveDate(validated.expectedSolveDate);
  if (expectedSolveDate !== undefined) updateData.expectedSolveDate = expectedSolveDate;
  if (validated.status && current && validated.status !== current.status) {
    if (validated.status === "RESOLVED") {
      updateData.resolvedAt = new Date();
      updateData.resolvedById = session.user.id;
    }
  }

  const bug = await db.bug.update({
    where: { id: current.id },
    data: updateData,
  });
  // 3 trường xử lý bug: đồng bộ sang work item liên kết (panel chi tiết việc hiện + gate Done đọc từ đó) — CHỈ khi người
  // gọi có quyền sửa work item đó; không có quyền thì vẫn lưu bug, bỏ qua đồng bộ (panel đọc bù từ Bug khi work item trống).
  const touchesResolveFields = validated.rootCause !== undefined || validated.solution !== undefined || expectedSolveDate !== undefined;
  if (current.workItemId && touchesResolveFields) {
    const syncTarget = linkedItem ?? (await assertWorkItemAccess(session, current.workItemId, "edit").catch(() => null));
    if (syncTarget) {
      await db.workItem.update({
        where: { id: syncTarget.id },
        data: { rootCause: bug.rootCause, solution: bug.solution, expectedSolveDate: bug.expectedSolveDate },
      });
    }
  }

  // Log status change history
  if (validated.status && current && validated.status !== current.status) {
    const isResolved = validated.status === "RESOLVED";
    await db.bugHistory.create({
      data: {
        bugId: id,
        fromStatus: current.status,
        toStatus: validated.status,
        solvedAt: isResolved ? new Date() : null,
        changedById: session.user.id,
      },
    });

    // Notify assignee about status change
    const updatedBug = await db.bug.findUnique({ where: { id }, select: { title: true, assigneeId: true, reporterId: true } });
    const notifyUsers = [updatedBug?.assigneeId, updatedBug?.reporterId].filter(
      (uid): uid is string => !!uid && uid !== session.user.id
    );
    for (const uid of [...new Set(notifyUsers)]) {
      createNotification({
        userId: uid,
        type: "bug_status",
        title: `Bug status → ${validated.status}`,
        message: updatedBug?.title ?? "",
        link: `/bugs/${id}`,
      }).catch(() => {});
    }
  }

  // Sync assignee — chỉ khi người được giao là thành viên space của work item (hoặc ADMIN); không thì giữ nguyên
  // người được giao của work item (tracker bug toàn công ty có thể giao cho người ngoài space).
  if (linkedItem && validated.assigneeId !== undefined) {
    const assigneeId = validated.assigneeId || null;
    const canAssign = !assigneeId || (linkedItem.spaceId !== null && (await userHasPermission(assigneeId, linkedItem.spaceId, "read")));
    // OGS-175: việc Riêng tư chỉ giao cho người tạo → giao cho người khác thì không đồng bộ sang việc.
    if (canAssign) {
      await db.workItem.updateMany({
        where: { id: linkedItem.id, ...(assigneeId ? { OR: [{ isPrivate: false }, { reporterId: assigneeId }] } : {}) },
        data: { assigneeId },
      });
    }
  }

  // Sync linked story status when bug status changes (quyền sửa work item đã kiểm ở trên). Chạy SAU đồng bộ người được giao để
  // bước kiểm thấy PIC mới.
  if (linkedItem && validated.status) await syncLinkedItemStatus(session, linkedItem.id, validated.status, id);

  revalidatePath("/bugs");
  revalidatePath(`/bugs/${id}`);
  revalidatePath("/");
  if (bug.spaceId) revalidatePath(`/spaces/${bug.spaceId}`);
  return bug;
}

export async function getBugHistory(bugId: string) {
  const session = await requireAuth();
  const id = await readableBugId(session, bugId);
  if (!id) return [];
  return db.bugHistory.findMany({
    where: { bugId: id },
    include: {
      changedBy: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function deleteBug(id: string) {
  const session = await requireAuth();
  if (session.user.role === "DEV") throw new ActionError("Not authorized to delete bugs");
  const bug = await assertBugWritable(session, id, "delete");

  const attachments = await db.attachment.findMany({ where: { bugId: bug.id }, select: { fileUrl: true } });
  for (const att of attachments) {
    // Chỉ xoá object đã tải lên cho ĐÚNG bug này (URL cũ có thể do client gửi → không suy key tuỳ ý từ nó).
    const key = uploadedFileKey("bug", bug.id, att.fileUrl);
    if (key) await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key })).catch(() => {});
  }

  await db.bug.delete({ where: { id: bug.id } });

  invalidateCache("dashboard:");
  revalidatePath("/bugs");
  revalidatePath("/");
}

export async function addAttachment(data: {
  bugId: string;
  fileName: string;
  fileUrl: string;
  fileSize: number;
  mimeType: string;
}) {
  const session = await requireAuth();
  const bug = await assertBugWritable(session, data?.bugId, "edit");
  const fileName = typeof data.fileName === "string" ? data.fileName.trim().slice(0, 255) : "";
  const mimeType = typeof data.mimeType === "string" ? data.mimeType.slice(0, 100) : "";
  // Chỉ nhận file /api/upload đã tải lên cho ĐÚNG bug này (key mang id bug) — không gắn link tuỳ ý.
  const fileUrl = typeof data.fileUrl === "string" && data.fileUrl.length <= 500 ? data.fileUrl : "";
  if (!fileName || !uploadedFileKey("bug", bug.id, fileUrl)) throw new ActionError("File đính kèm không hợp lệ");
  if (!Number.isInteger(data.fileSize) || data.fileSize < 0) throw new ActionError("Dung lượng file không hợp lệ");

  // Ghi đúng các trường của file đính kèm bug (không spread input: chặn gắn file vào work item / goal khác).
  const attachment = await db.attachment.create({
    data: { bugId: bug.id, fileName, fileUrl, fileSize: data.fileSize, mimeType, uploadedById: session.user.id },
  });

  revalidatePath(`/bugs/${bug.id}`);
  return attachment;
}

export async function getBugAttachments(bugId: string) {
  const session = await requireAuth();
  const id = await readableBugId(session, bugId);
  if (!id) return [];
  return db.attachment.findMany({
    where: { bugId: id },
    orderBy: { createdAt: "desc" },
    select: { id: true, fileName: true, fileUrl: true, fileSize: true, mimeType: true },
  });
}

export async function getBugs(filters?: {
  spaceId?: string;
  environment?: string;
  severity?: string;
  status?: string;
  productId?: string;
  search?: string;
}) {
  const session = await requireAuth();
  const where: Prisma.BugWhereInput = {};
  const text = (value: unknown, label: string) => {
    if (typeof value !== "string" || value.length > 200) throw new ActionError(`${label} không hợp lệ`);
    return value;
  };

  // Lọc theo space → phải đọc được space đó; luôn AND phạm vi đọc (trang /bugs toàn cục chỉ thấy space mình đọc được).
  if (filters?.spaceId) where.spaceId = await assertSpaceAccess(session, filters.spaceId, "read");
  if (filters?.environment) where.environment = parseInput(createBugSchema.shape.environment, text(filters.environment, "Môi trường"));
  if (filters?.severity) where.severity = parseInput(createBugSchema.shape.severity, text(filters.severity, "Mức độ"));
  if (filters?.status) where.status = parseInput(createBugSchema.shape.status, text(filters.status, "Trạng thái"));
  if (filters?.productId) where.productId = assertId(filters.productId, "Sản phẩm");
  if (filters?.search) {
    where.title = { contains: text(filters.search, "Từ khoá"), mode: "insensitive" };
  }

  return db.bug.findMany({
    where: { AND: [readableQmsWhere(session), where] },
    include: {
      product: { select: { id: true, name: true } },
      reporter: { select: { id: true, name: true } },
      assignee: { select: { id: true, name: true, avatarUrl: true } },
      _count: { select: { comments: true, attachments: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

/** Bug người gọi xem được; không có / không xem được → null (trang notFound). */
export async function getBug(id: string) {
  const session = await requireAuth();
  if (!isId(id)) return null;
  return db.bug.findFirst({
    where: { AND: [{ id }, readableQmsWhere(session)] },
    include: {
      product: { select: { id: true, name: true } },
      reporter: { select: { id: true, name: true } },
      assignee: { select: { id: true, name: true } },
      resolvedBy: { select: { id: true, name: true } },
      attachments: {
        include: {
          uploadedBy: { select: { id: true, name: true } },
        },
      },
      history: {
        include: { changedBy: { select: { id: true, name: true, avatarUrl: true } } },
        orderBy: { createdAt: "desc" },
      },
    },
  });
}

