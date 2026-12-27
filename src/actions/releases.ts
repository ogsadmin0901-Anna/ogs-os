"use server";

import { workViewWhere } from "@/lib/tasks/work-view-model";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { parseInput } from "@/lib/validations/goal";
import { dateOnlyPatch, isDateOrderValid } from "@/lib/date-only";
import {
  assertOptionalSameSpaceFk,
  assertReleaseAccess,
  assertSameSpaceFk,
  assertSpaceAccess,
  assertWorkItemAccess,
  canAccessSpace,
  isId,
  securityLevelWhere,
} from "@/lib/authz";
import { IN_DELIVERY, INTAKE_CONFLICT } from "@/lib/intake";
import { assertInDelivery } from "@/lib/intake-guard";

// Quyền (docs/AUTHZ.md, vai trò của space — docs/SPACE-ROLES.md): đọc = thành viên space; tạo / sửa / phát hành release =
// "release.manage" (Thành viên mặc định có); gán item vào release = "issue.edit" trên item; xoá / gộp release (gộp xoá
// release nguồn) = "release.delete" (mặc định Owner / Quản lý).

const DATE_ORDER_ERROR = "Ngày phát hành phải sau ngày bắt đầu";

const releaseFields = {
  name: z.string().trim().min(1, "Tên release bắt buộc").max(100, "Tên release tối đa 100 ký tự"),
  description: z.string().max(20_000, "Mô tả quá dài").nullish(),
  startDate: dateOnlyPatch,
  releaseDate: dateOnlyPatch,
};

const createReleaseSchema = z.object({ ...releaseFields, spaceId: z.string() });

/** strict: key lạ (spaceId, workItems…) bị từ chối. */
const updateReleaseSchema = z
  .object({
    name: releaseFields.name.optional(),
    description: releaseFields.description,
    status: z.enum(["PLANNING", "IN_PROGRESS", "RELEASED", "ARCHIVED"]).optional(),
    startDate: dateOnlyPatch,
    releaseDate: dateOnlyPatch,
  })
  .strict();

const RELEASE_ITEM_SELECT = {
  id: true, title: true, status: true, priority: true, points: true,
  taskNumber: true, taskCode: true, assignee: { select: { id: true, name: true } },
  workItemType: { select: { id: true, name: true, icon: true, color: true } },
  // Người tạo / phụ trách / owner → client biết việc có phải "của mình" (gỡ khỏi release cần quyền sửa việc đó).
  reporterId: true, assigneeId: true, ownerId: true,
  // Cờ rủi ro + mô tả (EXC-1786) — icon cạnh tên việc trên trang Release.
  atRisk: true, riskNote: true,
} as const;

export async function getReleases(spaceId: string) {
  const session = await requireAuth();
  const id = await assertSpaceAccess(session, spaceId, "read");
  return db.release.findMany({
    where: { spaceId: id },
    include: {
      workItems: {
        // Item có security level chỉ thành viên level thấy (như getWorkItems).
        where: { AND: [securityLevelWhere(session.user.id), workViewWhere(session.user.workScope)] },
        select: RELEASE_ITEM_SELECT,
        orderBy: { backlogOrder: "asc" },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

/** null khi release không tồn tại hoặc người gọi không xem được space của nó (trang → notFound). */
export async function getRelease(id: string) {
  const session = await requireAuth();
  if (!isId(id)) return null;
  const owner = await db.release.findUnique({ where: { id }, select: { spaceId: true } });
  if (!owner || !(await canAccessSpace(session, owner.spaceId))) return null;
  return db.release.findUnique({
    where: { id },
    include: {
      workItems: {
        where: { AND: [securityLevelWhere(session.user.id), workViewWhere(session.user.workScope)] },
        select: RELEASE_ITEM_SELECT,
        orderBy: { backlogOrder: "asc" },
      },
      space: { select: { id: true, key: true } },
    },
  });
}

function releasesChanged(spaceId: string) {
  revalidatePath(`/spaces/${spaceId}/releases`);
  revalidatePath(`/spaces/${spaceId}`);
}

export async function createRelease(data: {
  name: string; description?: string; startDate?: string; releaseDate?: string; spaceId: string;
}) {
  const session = await requireAuth();
  const input = parseInput(createReleaseSchema, data);
  const spaceId = await assertSpaceAccess(session, input.spaceId, "release.manage");
  if (!isDateOrderValid(input.startDate, input.releaseDate)) throw new ActionError(DATE_ORDER_ERROR);

  const release = await db.release.create({
    data: {
      name: input.name,
      description: input.description ?? null,
      startDate: input.startDate ?? null,
      releaseDate: input.releaseDate ?? null,
      spaceId,
    },
  });
  releasesChanged(spaceId);
  return release;
}

export async function updateRelease(id: string, data: {
  name?: string; description?: string | null; status?: string;
  startDate?: string | null; releaseDate?: string | null;
}) {
  const session = await requireAuth();
  const input = parseInput(updateReleaseSchema, data);
  const release = await assertReleaseAccess(session, id, "release.manage");
  if (!isDateOrderValid(input.startDate, input.releaseDate)) throw new ActionError(DATE_ORDER_ERROR);

  const updated = await db.release.update({
    where: { id: release.id },
    data: {
      ...(input.name !== undefined && { name: input.name }),
      ...(input.description !== undefined && { description: input.description }),
      ...(input.status !== undefined && { status: input.status }),
      ...(input.startDate !== undefined && { startDate: input.startDate }),
      ...(input.releaseDate !== undefined && { releaseDate: input.releaseDate }),
    },
  });
  releasesChanged(release.spaceId);
  return updated;
}

export async function deleteRelease(id: string) {
  const session = await requireAuth();
  const release = await assertReleaseAccess(session, id, "release.delete");
  // Item không bị xoá — chỉ gỡ khỏi release (FK cũng SetNull).
  await db.$transaction([
    db.workItem.updateMany({ where: { releaseId: release.id }, data: { releaseId: null } }),
    db.release.delete({ where: { id: release.id } }),
  ]);
  releasesChanged(release.spaceId);
}

export async function releaseVersion(id: string) {
  const session = await requireAuth();
  const release = await assertReleaseAccess(session, id, "release.manage");
  const updated = await db.release.update({
    where: { id: release.id },
    data: { status: "RELEASED", releaseDate: new Date() },
  });
  releasesChanged(release.spaceId);
  return updated;
}

/** Gộp release nguồn vào release đích (cùng space) rồi xoá nguồn → cần quyền xoá. */
export async function mergeRelease(sourceId: string, targetId: string) {
  const session = await requireAuth();
  const source = await assertReleaseAccess(session, sourceId, "release.delete");
  const target = await assertSameSpaceFk(source.spaceId, "release", targetId, { label: "Release đích" });
  if (target === source.id) throw new ActionError("Release đích phải khác release nguồn");

  await db.$transaction([
    // Item chưa quyết định làm (chỉ có khi dữ liệu cũ / ghi đua) không sang release đích: FK SetNull khi xoá nguồn.
    db.workItem.updateMany({ where: { releaseId: source.id, ...IN_DELIVERY }, data: { releaseId: target } }),
    db.workItem.updateMany({ where: { affectsVersionId: source.id }, data: { affectsVersionId: target } }),
    db.release.delete({ where: { id: source.id } }),
  ]);
  releasesChanged(source.spaceId);
}

/** Gán item vào release (null = gỡ). Release phải cùng space với item. */
export async function assignToRelease(workItemId: string, releaseId: string | null) {
  const session = await requireAuth();
  const item = await assertWorkItemAccess(session, workItemId, "edit");
  const target = await assertOptionalSameSpaceFk(item.spaceId, "release", releaseId);
  if (target === undefined) throw new ActionError("Release không hợp lệ");
  // Discovery: chỉ việc đã quyết định làm gắn version được; WHERE IN_DELIVERY chặn lần đua với "Đưa về Discovery".
  if (target) await assertInDelivery([item.id], { releaseId: target });
  const { count } = await db.workItem.updateMany({
    where: { id: item.id, ...(target ? IN_DELIVERY : {}) },
    data: { releaseId: target },
  });
  if (count === 0 && target) throw new ActionError(INTAKE_CONFLICT);
  if (item.spaceId) releasesChanged(item.spaceId);
}
