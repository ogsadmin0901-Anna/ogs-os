"use server";

import { revalidatePath } from "next/cache";
import { LinkType, type Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import {
  assertId,
  assertWorkItemAccess,
  canAccessSpace,
  listReadableSpaceIds,
  loadVisibleWorkItem,
  readableWorkItemWhere,
  workItemDeniedMessage,
  workItemDeniedReason,
  type WorkItemOwnership,
} from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";

// Liên kết work item → work item / bug / test case (được phép khác space). Quyền (docs/AUTHZ.md):
//  - Tạo: quyền SỬA item nguồn; đích phải xem được (work item: thành viên space + security level;
//    bug / test case: thuộc space mình đọc được, hoặc không thuộc space nào = QMS dùng chung).
//  - Xoá: quyền SỬA item ở một trong hai đầu (nguồn, hoặc work item đích) — "của mình" theo chủ của từng đầu.
//  - Tìm item để liên kết: chỉ trong phạm vi xem được như trên.
// Danh sách link của 1 item đọc qua getWorkItem (work-items.ts).

const LINK_NOT_FOUND = "Liên kết không tồn tại hoặc đã bị xoá";
const SEARCH_MIN = 2;
const SEARCH_MAX = 100;

const optionalTargetId = z.string().optional();
const createLinkSchema = z.strictObject({
  sourceId: z.string(),
  linkType: z.enum(LinkType, { error: "Loại liên kết không hợp lệ" }),
  targetWorkItemId: optionalTargetId,
  targetBugId: optionalTargetId,
  targetTestCaseId: optionalTargetId,
});

/**
 * Điều kiện (gộp bằng AND) cho bug / test case xem được: không thuộc space nào (QMS dùng chung) hoặc thuộc space
 * người gọi đọc được. ADMIN ("ALL") → không thêm điều kiện.
 */
function qmsSpaceFilters(readable: string[] | "ALL") {
  return readable === "ALL" ? [] : [{ OR: [{ spaceId: null }, { spaceId: { in: readable } }] }];
}

/** Bug / test case (theo spaceId của nó) có xem được không. */
async function canSeeQmsRecord(session: AuthSession, spaceId: string | null): Promise<boolean> {
  return spaceId === null || canAccessSpace(session, spaceId, "read");
}

/** Đích của link: đúng 1 trong 3 loại, tồn tại và người gọi xem được. Trả data FK để ghi. */
async function resolveTarget(
  session: AuthSession,
  sourceId: string,
  input: z.infer<typeof createLinkSchema>,
): Promise<Pick<Prisma.WorkItemLinkUncheckedCreateInput, "targetWorkItemId" | "targetBugId" | "targetTestCaseId">> {
  const given = [input.targetWorkItemId, input.targetBugId, input.targetTestCaseId].filter((v) => v !== undefined && v !== "");
  if (given.length !== 1) throw new ActionError("Chọn đúng 1 mục để liên kết");

  if (input.targetWorkItemId) {
    const target = await loadVisibleWorkItem(session, input.targetWorkItemId);
    if (target.id === sourceId) throw new ActionError("Không thể liên kết một mục với chính nó");
    return { targetWorkItemId: target.id };
  }
  if (input.targetBugId) {
    const bugId = assertId(input.targetBugId, "Mã bug");
    const bug = await db.bug.findUnique({ where: { id: bugId }, select: { spaceId: true } });
    if (!bug || !(await canSeeQmsRecord(session, bug.spaceId))) throw new ActionError("Bug không tồn tại hoặc đã bị xoá");
    return { targetBugId: bugId };
  }
  const testCaseId = assertId(input.targetTestCaseId, "Mã test case");
  const testCase = await db.testCase.findUnique({ where: { id: testCaseId }, select: { spaceId: true } });
  if (!testCase || !(await canSeeQmsRecord(session, testCase.spaceId))) {
    throw new ActionError("Test case không tồn tại hoặc đã bị xoá");
  }
  return { targetTestCaseId: testCaseId };
}

export async function createWorkItemLink(data: {
  sourceId: string;
  linkType: string;
  targetWorkItemId?: string;
  targetBugId?: string;
  targetTestCaseId?: string;
}) {
  const session = await requireAuth();
  const input = parseInput(createLinkSchema, data);
  const source = await assertWorkItemAccess(session, input.sourceId, "edit");
  const target = await resolveTarget(session, source.id, input);

  const link = await db.workItemLink.create({
    data: { sourceId: source.id, linkType: input.linkType, ...target },
  });

  revalidatePath("/spaces");
  return link;
}

/** Item xem được → space + chủ (kiểm "sửa việc của mình"); null nếu không có / không xem được (không throw). */
async function findVisibleItem(session: AuthSession, id: string | null) {
  if (!id) return null;
  return db.workItem.findFirst({
    where: { AND: [{ id }, readableWorkItemWhere(session)] },
    select: { spaceId: true, reporterId: true, assigneeId: true, ownerId: true },
  });
}

export async function deleteWorkItemLink(id: string) {
  const session = await requireAuth();
  const linkId = assertId(id, "Mã liên kết");
  const link = await db.workItemLink.findUnique({
    where: { id: linkId },
    select: { id: true, sourceId: true, targetWorkItemId: true },
  });
  if (!link) throw new ActionError(LINK_NOT_FOUND);

  const [source, target] = await Promise.all([
    findVisibleItem(session, link.sourceId),
    findVisibleItem(session, link.targetWorkItemId),
  ]);
  if (!source && !target) throw new ActionError(LINK_NOT_FOUND);
  const canEdit = async (item: WorkItemOwnership | null) =>
    item !== null && (await workItemDeniedReason(session, item, "edit")) === null;
  if (!(await canEdit(source)) && !(await canEdit(target))) throw new ActionError(workItemDeniedMessage("edit"));

  await db.workItemLink.delete({ where: { id: link.id } });
  revalidatePath("/spaces");
}

// Tìm item để liên kết, trong mọi space người gọi đọc được (+ bug / test case dùng chung).
export async function searchLinkableItems(query: string, excludeStoryId?: string) {
  const session = await requireAuth();
  if (typeof query !== "string") throw new ActionError("Từ khoá tìm kiếm không hợp lệ");
  const q = query.trim().slice(0, SEARCH_MAX);
  if (q.length < SEARCH_MIN) return { workItems: [], bugs: [], testCases: [] };
  const excludeId = excludeStoryId === undefined || excludeStoryId === null || excludeStoryId === ""
    ? undefined
    : assertId(excludeStoryId, "Mã work item");

  const qms = qmsSpaceFilters(await listReadableSpaceIds(session));
  const titleMatch = { title: { contains: q, mode: "insensitive" as const } };

  const [workItems, bugs, testCases] = await Promise.all([
    db.workItem.findMany({
      where: {
        AND: [
          readableWorkItemWhere(session),
          titleMatch,
          ...(excludeId ? [{ id: { not: excludeId } }] : []),
        ],
      },
      select: {
        id: true, title: true, status: true, taskNumber: true, taskCode: true,
        workItemType: { select: { name: true, color: true } },
        space: { select: { id: true, name: true, key: true } },
      },
      take: 10,
      orderBy: { updatedAt: "desc" },
    }),
    db.bug.findMany({
      where: { AND: [...qms, titleMatch] },
      select: {
        id: true, title: true, status: true, severity: true,
        space: { select: { id: true, name: true } },
      },
      take: 5,
      orderBy: { updatedAt: "desc" },
    }),
    db.testCase.findMany({
      where: { AND: [...qms, titleMatch] },
      select: {
        id: true, title: true, status: true,
        space: { select: { id: true, name: true } },
      },
      take: 5,
      orderBy: { updatedAt: "desc" },
    }),
  ]);

  return { workItems, bugs, testCases };
}
