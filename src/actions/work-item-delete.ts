"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { invalidateCache } from "@/lib/cache";
import {
  assertIdArray,
  canAccessSpace,
  isOwnedBy,
  isSystemAdmin,
  loadVisibleWorkItem,
  readableWorkItemWhere,
  WORK_ITEM_NOT_FOUND,
  workItemDeniedMessage,
  workItemDeniedReason,
  type AccessibleWorkItem,
  type AuthzSession,
} from "@/lib/authz";
import { assertApprovalOwnershipChange, OWNERSHIP_LOCKED } from "@/lib/agent/code-review";
import { AI_LABEL_PREFIX } from "@/lib/agent/pipeline";
import {
  BULK_DELETE_MAX,
  bulkDeleteLimitMessage,
  isActiveAiLabel,
  isActiveAiState,
  partitionBulkDelete,
  type BulkDeletePermissions,
  type BulkDeleteResult,
  type BulkDeleteSkipReason,
} from "@/lib/work-item-bulk-delete-model";
import { releaseFromProject } from "@/lib/projects/plan-leave";
import { dropChildTargetsOutside } from "@/lib/projects/work-item-targets";
import { myProjectItemIds } from "@/lib/projects/project-item-access";
import { schedulePush } from "@/lib/google/os-push";

/**
 * Xoá work item kiểu Jira (Epic / Story / Task / Bug…) — 1 đường duy nhất cho mọi màn hình.
 *
 *  - Subtask của item BỊ XOÁ theo (kèm bình luận của subtask; khối lịch của subtask chỉ gỡ liên kết).
 *  - Work item con (parentId = item này, vd story dưới epic) KHÔNG bị xoá — chỉ gỡ liên kết + ghi activity. Việc con PO đề xuất của
 *    dự án (plan_state) rời dự án theo luật chung — lib/projects/plan-leave.ts.
 *  - Bình luận, tệp đính kèm, activity, link, nhãn, custom field, SLA, time log của item bị xoá theo (FK cascade);
 *    file đính kèm trên R2 được dọn sau khi DB commit (best-effort).
 *  - Bản ghi Bug tự tạo cùng item loại Bug BỊ XOÁ theo (kèm lịch sử / bình luận / đính kèm của bug) — nếu giữ lại,
 *    bug "mồ côi" vẫn tính là đang mở ở /bugs và dashboard mà không còn đồng bộ được trạng thái.
 *  - Khối lịch giữ lại (FK SetNull).
 *
 * Quyền (server-side, KHÔNG dựa vào UI) — @/lib/authz, docs/AUTHZ.md:
 *  1. Xem được item (loadVisibleWorkItem): security level + thành viên space (global ADMIN qua; item không thuộc space →
 *     chỉ ADMIN). Không xem được → CÙNG câu "không tồn tại" như item đã xoá (không lộ key/title/số đếm).
 *  2. Xoá (workItemDeniedReason "delete"): global ADMIN, Owner, "Xoá việc của người khác" (issue.delete), hoặc "Xoá việc
 *     của mình" (issue.delete_own) khi người gọi là reporter / assignee / owner của item, hoặc item thuộc dự án người gọi
 *     (người thật) là PIC / người tạo / người tham gia (epic của dự án + việc con trực tiếp — 2026-11-27).
 */

export interface WorkItemDeleteInfo {
  id: string;
  /** Mã kiểu Jira (KEY-12) hoặc null khi item chưa có số. */
  key: string | null;
  title: string;
  typeName: string | null;
  isEpic: boolean;
  spaceId: string | null;
  /** Subtask sẽ bị xoá theo. */
  subtaskCount: number;
  /** Work item con sẽ được gỡ liên kết (không xoá). */
  childCount: number;
  /** Trong đó: việc con Agent PO đề xuất chưa duyệt / đã bỏ — xoá Epic thì chúng rời dự án (lib/projects/plan-leave.ts). */
  poChildCount: number;
  canDelete: boolean;
  /** Lý do không xoá được (hiện cạnh mục "Xoá" bị khoá). */
  deniedReason: string | null;
}

const ACTIVITY_VALUE_MAX = 500;

/** Item xem được (ném WORK_ITEM_NOT_FOUND nếu không) + phần hiển thị của hộp xác nhận. Query thêm SAU khi đã kiểm quyền. */
async function loadDeleteTarget(session: AuthzSession, id: unknown) {
  const item = await loadVisibleWorkItem(session, id);
  const extra = await db.workItem.findUnique({
    where: { id: item.id },
    select: {
      space: { select: { key: true } },
      workItemType: { select: { name: true } },
      _count: { select: { subtasks: true, children: true } },
    },
  });
  const typeName = extra?.workItemType?.name ?? null;
  const childCount = extra?._count.children ?? 0;
  return {
    item,
    key: keyOf(item, extra?.space?.key ?? null),
    typeName,
    isEpic: typeName === EPIC_TYPE_NAME,
    subtaskCount: extra?._count.subtasks ?? 0,
    childCount,
    poChildCount:
      childCount > 0 ? await db.workItem.count({ where: { parentId: item.id, planState: { in: ["de-xuat", "can-sua", "da-bo"] } } }) : 0,
  };
}

function keyOf(item: AccessibleWorkItem, spaceKey: string | null): string | null {
  return item.taskNumber != null && spaceKey ? `${spaceKey}-${item.taskNumber}` : null;
}

/** Thông tin cho menu "Xoá" + hộp xác nhận: quyền, số subtask bị xoá theo, số item con bị gỡ liên kết. */
export async function getWorkItemDeleteInfo(id: string): Promise<WorkItemDeleteInfo> {
  const session = await requireAuth();
  const target = await loadDeleteTarget(session, id);
  const deniedReason = await workItemDeniedReason(session, target.item, "delete");
  return {
    id: target.item.id,
    key: target.key,
    title: target.item.title,
    typeName: target.typeName,
    isEpic: target.isEpic,
    spaceId: target.item.spaceId,
    subtaskCount: target.subtaskCount,
    childCount: target.childCount,
    poChildCount: target.poChildCount,
    canDelete: deniedReason === null,
    deniedReason,
  };
}

/** Xoá file đính kèm trên R2 sau khi DB đã commit — lỗi R2 không làm hỏng thao tác xoá. */
async function removeAttachmentFiles(fileUrls: string[]): Promise<void> {
  if (fileUrls.length === 0) return;
  const [{ DeleteObjectCommand }, { r2, R2_BUCKET }] = await Promise.all([import("@aws-sdk/client-s3"), import("@/lib/r2")]);
  await Promise.allSettled(
    fileUrls.map((url) => r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: url.split("/").slice(-2).join("/") }))),
  );
}

type DeleteTarget = Awaited<ReturnType<typeof loadDeleteTarget>>;

/**
 * Luật xoá của 1 item đã nạp (dùng chung xoá lẻ + xoá nhiều): kiểm quyền xoá, việc con trong dây chuyền AI, ghi DB, dọn R2.
 * Chưa revalidate — người gọi làm 1 lần (xoá nhiều không revalidate N lần). Trả số Bug đi kèm đã xoá.
 */
async function removeWorkItem(session: AuthzSession, { item, key, isEpic }: DeleteTarget): Promise<number> {
  const denied = await workItemDeniedReason(session, item, "delete");
  if (denied) throw new ActionError(denied);
  // Item con mất cha (Epic xoá → US rời dự án → người duyệt code đổi): việc con đang trong dây chuyền AI → chỉ người duyệt code hiện
  // tại của từng việc được xoá (như đổi item cha ở updateWorkItem); 1 việc không qua → không xoá.
  const kids = await db.workItem.findMany({ where: { parentId: item.id }, select: { id: true, reporterId: true, parentId: true } });
  for (const kid of kids) await assertApprovalOwnershipChange(session, kid, { parentId: null });

  // File trên R2 của item + của bug gắn với item (bug bị xoá theo bên dưới).
  const attachments = await db.attachment.findMany({
    where: { OR: [{ workItemId: item.id }, { bug: { workItemId: item.id } }] },
    select: { fileUrl: true },
  });
  const unlinkedLabel = `${key ? `${key} ` : ""}${item.title} (đã xoá)`.slice(0, ACTIVITY_VALUE_MAX);
  // OGS-217: việc + việc con bị xoá theo → xoá sự kiện đã đẩy sang Google (id đọc trước khi xoá).
  const subtaskIds = await db.subtask.findMany({ where: { workItemId: item.id }, select: { id: true } });

  const deletedBugs = await db.$transaction(async (tx) => {
    // Item con (story dưới epic…) giữ lại — gỡ liên kết TƯỜNG MINH + ghi lịch sử trên từng item con.
    const children = await tx.workItem.findMany({ where: { parentId: item.id }, select: { id: true } });
    if (children.length > 0) {
      // Epic của dự án bị xoá → việc con PO đề xuất rời dự án theo luật chung (thôi là đề xuất; việc chưa duyệt đang giao bot mà chưa ai
      // làm → bỏ trống người làm): không kẹt "chờ duyệt" mãi, cũng không bot nào tự chạy. Gọi TRƯỚC khi gỡ cha (còn đọc được Epic).
      await releaseFromProject(tx, { parentId: item.id }, session.user.id);
      // EXC-1791: việc con hết Epic cha = hết dự án → bỏ chỉ tiêu dự án đã gắn.
      await dropChildTargetsOutside(tx, item.id, null);
      await tx.workItem.updateMany({ where: { parentId: item.id }, data: { parentId: null } });
      await tx.taskActivity.createMany({
        data: children.map((c) => ({
          workItemId: c.id,
          userId: session.user.id,
          field: isEpic ? "epic" : "parent",
          oldValue: unlinkedLabel,
          newValue: null,
        })),
      });
    }
    // Subtask xoá theo (bình luận của subtask cascade; khối lịch của subtask SetNull).
    await tx.subtask.deleteMany({ where: { workItemId: item.id } });
    // Bug tự tạo cùng item loại Bug (lịch sử / bình luận / đính kèm / link tới bug cascade).
    const bugs = await tx.bug.deleteMany({ where: { workItemId: item.id } });
    // Còn lại: comment/attachment/activity/link/nhãn/custom field/SLA/time log cascade; khối lịch SetNull.
    const { ideaId } = await tx.workItem.delete({ where: { id: item.id }, select: { ideaId: true } });
    // Feedback đã Approved mà work item duy nhất của nó bị xoá → về Reviewing; không thì kẹt ở Approved và duyệt lại
    // không tạo được item mới (updateFeedback chỉ tạo khi chuyển từ trạng thái khác sang Approved).
    if (ideaId) {
      await tx.idea.updateMany({
        where: { id: ideaId, status: "APPROVED", workItems: { none: {} } },
        data: { status: "REVIEWING" },
      });
    }
    return bugs.count;
  });

  await removeAttachmentFiles(attachments.map((a) => a.fileUrl));
  schedulePush([{ kind: "work_item", id: item.id }, ...subtaskIds.map((sub) => ({ kind: "subtask" as const, id: sub.id }))]);
  return deletedBugs;
}

/** Làm mới các trang có thể còn hiện item vừa xoá. */
async function revalidateAfterDelete(items: readonly { spaceId: string | null; goalId: string | null }[], deletedBugs: number) {
  revalidatePath("/backlog");
  for (const spaceId of new Set(items.map((i) => i.spaceId))) if (spaceId) revalidatePath(`/spaces/${spaceId}`, "layout");
  if (deletedBugs > 0) {
    await invalidateCache("dashboard:");
    revalidatePath("/bugs");
    revalidatePath("/"); // dashboard
  }
  const goalIds = new Set(items.map((i) => i.goalId).filter((g): g is string => !!g));
  if (goalIds.size > 0) revalidatePath("/goals");
  for (const goalId of goalIds) revalidatePath(`/goals/${goalId}`);
}

/**
 * Xoá 1 work item (mọi loại). `expectedType: "epic"` → chỉ nhận Epic (dùng cho deleteEpic).
 * Trả mã để client báo "Đã xoá {KEY}".
 */
export async function deleteWorkItemWithRelations(
  id: string,
  expectedType?: "epic",
): Promise<{ id: string; key: string | null; spaceId: string | null }> {
  const session = await requireAuth();
  const target = await loadDeleteTarget(session, id);
  if (expectedType === "epic" && !target.isEpic) throw new ActionError("Epic không tồn tại");
  const deletedBugs = await removeWorkItem(session, target);
  await revalidateAfterDelete([target.item], deletedBugs);
  return { id: target.item.id, key: target.key, spaceId: target.item.spaceId };
}

// ---------- Xoá nhiều việc (Backlog / Timeline — EXC-1729) ----------

const aiLabels = { where: { name: { startsWith: AI_LABEL_PREFIX } }, select: { name: true } } as const;
const aiSubtasks = { where: { aiState: { not: null } }, select: { aiState: true } } as const;

/** Việc (hoặc subtask của nó) đang chạy dây chuyền AI. */
function runsInPipeline(row: { labels: { name: string }[]; subtasks: { aiState: string | null }[] }): boolean {
  return row.labels.some((l) => isActiveAiLabel(l.name)) || row.subtasks.some((s) => isActiveAiState(s.aiState));
}

/** Lỗi khi xoá 1 việc trong lô → lý do bỏ qua (lô vẫn chạy tiếp, việc đã xoá giữ nguyên). */
function skipReasonOf(err: unknown, id: string): BulkDeleteSkipReason {
  if (err instanceof ActionError) {
    if (err.message === WORK_ITEM_NOT_FOUND) return "not-found";
    if (err.message === OWNERSHIP_LOCKED) return "in-pipeline";
    if (err.message === workItemDeniedMessage("delete")) return "no-permission";
  }
  // Bị người khác xoá giữa lúc nạp và lúc xoá (Prisma P2025 "record not found").
  if ((err as { code?: unknown } | null)?.code === "P2025") return "not-found";
  console.error("[deleteWorkItemsBulk] xoá việc lỗi", id, err);
  return "failed";
}

/**
 * Xoá nhiều US / Task / Bug một lần. Mỗi việc theo ĐÚNG luật xoá lẻ (removeWorkItem); việc không xoá được thì bỏ qua kèm lý do
 * (spec G1): Epic (chỉ xoá lẻ — G2), thiếu quyền ("Xoá việc của người khác", hoặc "Xoá việc của mình" khi mình tạo / được giao /
 * phụ trách), đang chạy dây chuyền AI (chính nó hoặc việc con — kể cả người duyệt code, spec mục 8), đã bị xoá trước đó, lỗi giữa chừng.
 * Không xem được (không phải thành viên space / security level) → như đã bị xoá, không lộ việc có thật.
 * Vượt BULK_DELETE_MAX → ActionError, không xoá gì.
 */
export async function deleteWorkItemsBulk(ids: unknown): Promise<BulkDeleteResult> {
  const session = await requireAuth();
  if (Array.isArray(ids) && ids.length > BULK_DELETE_MAX) throw new ActionError(bulkDeleteLimitMessage());
  const requested = assertIdArray(ids, BULK_DELETE_MAX, "Danh sách việc");
  if (requested.length === 0) return { deletedIds: [], skipped: [] };

  const rows = await db.workItem.findMany({
    where: { AND: [{ id: { in: requested } }, readableWorkItemWhere(session)] },
    select: {
      id: true,
      spaceId: true,
      parentId: true,
      reporterId: true,
      assigneeId: true,
      ownerId: true,
      workItemType: { select: { name: true } },
      labels: aiLabels,
      subtasks: aiSubtasks,
      children: { select: { labels: aiLabels, subtasks: aiSubtasks } },
    },
  });

  // Quyền xoá theo space của từng việc (thường chỉ 1 space). Item không thuộc space → chỉ ADMIN (đã lọc ở readableWorkItemWhere).
  const permsBySpace = new Map<string | null, BulkDeletePermissions>();
  for (const spaceId of new Set(rows.map((r) => r.spaceId))) {
    const [canDeleteAny, canDeleteOwn] = spaceId
      ? await Promise.all([canAccessSpace(session, spaceId, "issue.delete"), canAccessSpace(session, spaceId, "issue.delete_own")])
      : [isSystemAdmin(session), isSystemAdmin(session)];
    permsBySpace.set(spaceId, { canDeleteAny, canDeleteOwn });
  }
  const spaceOf = new Map(rows.map((r) => [r.id, r.spaceId]));
  const noPerms: BulkDeletePermissions = { canDeleteAny: false, canDeleteOwn: false };
  // Việc thuộc dự án mình là PIC / người tạo / người tham gia (người thật) = "của mình" — như xoá lẻ (workItemDeniedReason).
  const inMyProject = await myProjectItemIds(session.user.id, rows);

  const { deletable, skipped } = partitionBulkDelete(
    requested,
    rows.map((r) => ({
      id: r.id,
      isEpic: r.workItemType?.name === EPIC_TYPE_NAME,
      isOwn: isOwnedBy(session.user.id, r.reporterId, r.assigneeId, r.ownerId) || inMyProject.has(r.id),
      inPipeline: runsInPipeline(r) || r.children.some(runsInPipeline),
    })),
    (id) => permsBySpace.get(spaceOf.get(id) ?? null) ?? noPerms,
  );

  // Lần lượt từng việc (giữ đúng luật xoá lẻ, mỗi việc 1 transaction): việc lỗi không kéo lùi việc đã xoá.
  const deletedIds: string[] = [];
  const deletedItems: { spaceId: string | null; goalId: string | null }[] = [];
  let deletedBugs = 0;
  for (const id of deletable) {
    try {
      const target = await loadDeleteTarget(session, id);
      if (target.isEpic) {
        skipped.push({ id, reason: "epic" });
        continue;
      }
      deletedBugs += await removeWorkItem(session, target);
      deletedIds.push(id);
      deletedItems.push(target.item);
    } catch (err) {
      skipped.push({ id, reason: skipReasonOf(err, id) });
    }
  }

  if (deletedIds.length > 0) await revalidateAfterDelete(deletedItems, deletedBugs);
  return { deletedIds, skipped };
}
