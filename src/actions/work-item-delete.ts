"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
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
import { OWNERSHIP_LOCKED } from "@/lib/agent/code-review";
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
import { myProjectItemIds } from "@/lib/projects/project-item-access";
import { schedulePush } from "@/lib/google/os-push";
import { TRASH_HREF, trashAuditEntry } from "@/lib/trash/trash-model";

/**
 * Xoá work item kiểu Jira (Epic / Story / Task / Bug…) — 1 đường duy nhất cho mọi màn hình.
 *
 * OGS-374: XOÁ MỀM cho MỌI người đang có quyền xoá (ai được xoá giữ như cũ): ghi deletedAt + deletedById, KHÔNG xoá dòng. Mã TASK, lịch
 * sử, bình luận, file (kể cả file trên R2), subtask, Bug đi kèm, link, giờ làm… giữ nguyên trong DB và ẩn theo việc ở MỌI chỗ đọc qua `db`
 * (src/lib/soft-delete-model.ts). CEO V6.3 khôi phục ở trang Đã xoá (actions/trash.ts) → hiện lại đủ.
 *  - Subtask + Bug đi kèm ẩn theo, khôi phục theo (không tự có cờ riêng).
 *  - Work item con (parentId = item này, vd Story dưới Epic) KHÔNG ẩn, GIỮ liên kết; chỗ hiện Epic / việc cha bỏ qua cha đã xoá.
 *  - Sự kiện Google Calendar của việc + subtask được gỡ (schedulePush thấy việc đã xoá = nguồn không còn); khôi phục thì đẩy lại.
 *  - Mỗi lần xoá ghi 1 dòng audit_log "work_item.delete" (mã, tên, người xoá).
 *
 * Quyền (server-side, KHÔNG dựa vào UI) — @/lib/authz, docs/AUTHZ.md:
 *  1. Xem được item (loadVisibleWorkItem): security level + thành viên space (global ADMIN qua; item không thuộc space →
 *     chỉ ADMIN; OGS-374: CEO V6.3 ở mọi space). Không xem được → CÙNG câu "không tồn tại" như item đã xoá (không lộ key/title/số đếm).
 *  2. Xoá (workItemDeniedReason "delete"): global ADMIN, CEO V6.3 (OGS-374), Owner, "Xoá việc của người khác" (issue.delete), hoặc "Xoá
 *     việc của mình" (issue.delete_own) khi người gọi là reporter / assignee / owner của item, hoặc item thuộc dự án người gọi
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
  /** Subtask sẽ ẩn theo (OGS-374 — khôi phục theo). */
  subtaskCount: number;
  /** Work item con (Story dưới Epic…) — vẫn hiện, giữ liên kết. */
  childCount: number;
  canDelete: boolean;
  /** Lý do không xoá được (hiện cạnh mục "Xoá" bị khoá). */
  deniedReason: string | null;
}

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
    key: keyOf(item),
    typeName,
    isEpic: typeName === EPIC_TYPE_NAME,
    subtaskCount: extra?._count.subtasks ?? 0,
    childCount,
  };
}

/** OGS-331: mã người dùng thấy (hộp xoá) — TASK-####, chưa có → null (hiện tên, không khoá KEY-n). */
function keyOf(item: AccessibleWorkItem): string | null {
  return item.taskCode ?? null;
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
    canDelete: deniedReason === null,
    deniedReason,
  };
}

type DeleteTarget = Awaited<ReturnType<typeof loadDeleteTarget>>;

/**
 * Luật xoá của 1 item đã nạp (dùng chung xoá lẻ + xoá nhiều): kiểm quyền xoá rồi XOÁ MỀM (OGS-374) + 1 dòng audit_log trong 1 transaction.
 * Không xoá file R2, subtask, Bug, bình luận — chúng ẩn theo việc. Chưa revalidate — người gọi làm 1 lần (xoá nhiều không revalidate N lần).
 * Trả số Bug đi kèm vừa ẩn theo (để làm mới /bugs, dashboard).
 */
async function removeWorkItem(session: AuthzSession, { item, key }: DeleteTarget): Promise<number> {
  const denied = await workItemDeniedReason(session, item, "delete");
  if (denied) throw new ActionError(denied);
  // OGS-217: sự kiện Google của việc + subtask gỡ sau khi lưu (id đọc trước — sau khi xoá mềm `db` không còn thấy subtask).
  const [subtaskIds, bugCount, actor] = await Promise.all([
    db.subtask.findMany({ where: { workItemId: item.id }, select: { id: true } }),
    db.bug.count({ where: { workItemId: item.id } }),
    db.user.findUnique({ where: { id: session.user.id }, select: { name: true } }),
  ]);
  await db.$transaction(async (tx) => {
    // Chỉ đổi khi còn đang dùng: 2 người cùng xoá → người sau nhận "không tồn tại / đã bị xoá", không ghi audit_log trùng.
    const res = await tx.workItem.updateMany({ where: { id: item.id, deletedAt: null }, data: { deletedAt: new Date(), deletedById: session.user.id } });
    if (res.count === 0) throw new ActionError(WORK_ITEM_NOT_FOUND);
    await tx.auditLog.create({
      data: json(
        trashAuditEntry({
          action: "work_item.delete",
          actorId: session.user.id,
          actorName: actor?.name ?? null,
          id: item.id,
          code: key,
          title: item.title,
          spaceId: item.spaceId,
        }),
      ),
    });
  });
  schedulePush([{ kind: "work_item", id: item.id }, ...subtaskIds.map((sub) => ({ kind: "subtask" as const, id: sub.id }))]);
  return bugCount;
}

/** audit_log nhận Json — trashAuditEntry trả object thường. */
function json<T extends { before: object; after: object }>(entry: T): Omit<T, "before" | "after"> & { before: Prisma.InputJsonValue; after: Prisma.InputJsonValue } {
  return { ...entry, before: entry.before as Prisma.InputJsonValue, after: entry.after as Prisma.InputJsonValue };
}

/** Làm mới các trang có thể còn hiện item vừa xoá. */
async function revalidateAfterDelete(items: readonly { spaceId: string | null; goalId: string | null }[], deletedBugs: number) {
  revalidatePath("/backlog");
  revalidatePath(TRASH_HREF);
  for (const spaceId of new Set(items.map((i) => i.spaceId))) if (spaceId) revalidatePath(`/spaces/${spaceId}`, "layout");
  // Số liệu dashboard (cache Redis) không còn tính việc vừa xoá.
  await invalidateCache("dashboard:");
  if (deletedBugs > 0) {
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
