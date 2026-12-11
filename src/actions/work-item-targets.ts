"use server";

// Ô Dự án + Chỉ tiêu phục vụ trong khung chi tiết Epic / Story / Task (EXC-1791). Đổi dự án của Epic ở actions/projects.ts
// (setEpicProject); Story / Task không có cột dự án — dự án = dự án của Epic cha, đổi bằng ô Epic (updateWorkItem parentId).
// Chỉ tiêu Story / Task (work_item_target) KHÔNG tính vào độ phủ plan và API Agent PO (spec G2).

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { parseInput } from "@/lib/validations/goal";
import { assertWorkItemAccess, getSpaceAccess, type AccessibleWorkItem, type AuthzSession } from "@/lib/authz";
import { hasProjectsSpaceType } from "@/lib/space-types";
import { PROJECT_TARGETS_MAX } from "@/lib/projects/types";
import { replaceEpicTargets } from "@/lib/agent/projects";
import { unknownProjectTargetIds } from "@/lib/projects/work-item-targets";
import { canViewProjectId, readableProjectWhere } from "@/lib/projects/project-access";
import { PROJECT_PRIVATE_MESSAGE } from "@/lib/projects/project-visibility";
import {
  DISABLED_PROJECT_FIELDS,
  PRIVATE_PROJECT_LABEL,
  projectFieldKind,
  uniqueIds,
  type ProjectFieldKind,
  type WorkItemProjectFieldsData,
} from "@/lib/projects/work-item-targets-model";

const idSchema = z.string().trim().min(1).max(40);

async function typeNameOf(typeId: string | null): Promise<string | null> {
  if (!typeId) return null;
  return (await db.workItemType.findUnique({ where: { id: typeId }, select: { name: true } }))?.name ?? null;
}

/** Dự án hiện tại của việc: Epic = dự án của chính nó, Story / Task = dự án của Epic cha. */
async function currentProjectId(item: AccessibleWorkItem, kind: ProjectFieldKind): Promise<string | null> {
  const epicId = kind === "epic" ? item.id : item.parentId;
  if (!epicId) return null;
  return (await db.spaceProjectEpic.findUnique({ where: { workItemId: epicId }, select: { projectId: true } }))?.projectId ?? null;
}

async function canEditItem(session: AuthzSession, id: string): Promise<boolean> {
  try {
    await assertWorkItemAccess(session, id, "edit");
    return true;
  } catch (err) {
    if (err instanceof ActionError) return false;
    throw err;
  }
}

/**
 * Dữ liệu cho 2 ô của khung chi tiết: dự án cùng space (kèm chỉ tiêu + Epic của từng dự án), dự án + chỉ tiêu đang gắn, cờ sửa.
 * Space không có mục Dự án (không phải Scrum) / loại việc không dùng (Bug, Deal…) → enabled = false, giao diện ẩn ô.
 * Danh sách dự án = dự án cùng space người xem thấy được (luật Riêng tư EXC-1788). Việc đang thuộc dự án Riêng tư người xem không thấy →
 * hiện "Dự án riêng tư", không lộ tên / chỉ tiêu, 2 ô chỉ đọc.
 */
export async function getWorkItemProjectFields(workItemId: string): Promise<WorkItemProjectFieldsData> {
  const session = await requireAuth();
  const item = await assertWorkItemAccess(session, workItemId, "read");
  const kind = projectFieldKind(await typeNameOf(item.typeId));
  if (!kind || !item.spaceId) return DISABLED_PROJECT_FIELDS;
  const access = await getSpaceAccess(session, item.spaceId);
  if (!hasProjectsSpaceType(access.spaceType)) return DISABLED_PROJECT_FIELDS;
  const [readable, projectId, canEditWork] = await Promise.all([readableProjectWhere(session), currentProjectId(item, kind), canEditItem(session, item.id)]);
  const rows = await db.spaceProject.findMany({
    where: { AND: [readable, { spaceId: item.spaceId }] },
    select: {
      id: true,
      name: true,
      targets: { select: { id: true, name: true, unit: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
      epics: { select: { workItemId: true } },
    },
    orderBy: { name: "asc" },
  });
  const projects = rows.map((p) => ({ id: p.id, name: p.name, targets: p.targets, epicIds: p.epics.map((e) => e.workItemId) }));
  // Dự án Riêng tư người xem không thấy: giữ chỗ để ô hiện "Dự án riêng tư" (không lộ tên / chỉ tiêu) và khoá 2 ô.
  const hiddenProject = !!projectId && !projects.some((p) => p.id === projectId);
  if (hiddenProject) {
    const epicId = kind === "epic" ? item.id : item.parentId;
    projects.push({ id: projectId, name: PRIVATE_PROJECT_LABEL, targets: [], epicIds: epicId ? [epicId] : [] });
  }
  const canEdit = canEditWork && !hiddenProject;
  const ownTargets = projectId ? new Set(projects.find((p) => p.id === projectId)?.targets.map((t) => t.id) ?? []) : new Set<string>();
  const linked =
    !projectId
      ? []
      : kind === "epic"
        ? (await db.spaceProjectEpicTarget.findMany({ where: { epicId: item.id }, select: { targetId: true } })).map((r) => r.targetId)
        : (await db.workItemTarget.findMany({ where: { workItemId: item.id }, select: { targetId: true } })).map((r) => r.targetId);
  // Dòng cũ của dự án khác (nếu còn sót) không hiện — luật "chỉ tiêu thuộc dự án hiện tại của việc".
  return { enabled: true, kind, canEdit, projects, projectId, targetIds: linked.filter((id) => ownTargets.has(id)) };
}

const targetsSchema = z.strictObject({
  workItemId: idSchema,
  targetIds: z.array(idSchema).max(PROJECT_TARGETS_MAX, `Mỗi việc gắn tối đa ${PROJECT_TARGETS_MAX} chỉ tiêu`),
});

/**
 * Lưu cả bộ chỉ tiêu phục vụ của 1 Epic / Story / Task (thay toàn bộ). Quyền = sửa được việc đó. Chỉ tiêu phải thuộc dự án hiện tại của
 * việc — gọi thẳng với chỉ tiêu dự án khác bị chặn. Epic ghi space_project_epic_target (cùng chỗ Agent PO ghi), Story / Task ghi
 * work_item_target.
 */
export async function setWorkItemTargets(input: { workItemId: string; targetIds: string[] }): Promise<void> {
  const session = await requireAuth();
  const data = parseInput(targetsSchema, input);
  const item = await assertWorkItemAccess(session, data.workItemId, "edit");
  const kind = projectFieldKind(await typeNameOf(item.typeId));
  if (!kind) throw new ActionError("Loại việc này không gắn chỉ tiêu dự án — chỉ Epic, Story và Task");
  const projectId = await currentProjectId(item, kind);
  if (!projectId) {
    throw new ActionError(kind === "epic" ? "Chọn dự án cho Epic trước rồi mới gắn chỉ tiêu" : "Chọn Epic của dự án trước rồi mới gắn chỉ tiêu");
  }
  if (!(await canViewProjectId(session, projectId))) throw new ActionError(PROJECT_PRIVATE_MESSAGE);
  const targetIds = uniqueIds(data.targetIds);
  if ((await unknownProjectTargetIds(projectId, targetIds)).length > 0) {
    throw new ActionError("Có chỉ tiêu không thuộc dự án của việc này hoặc vừa bị xoá — tải lại trang rồi chọn lại");
  }
  if (kind === "epic") {
    await replaceEpicTargets(item.id, targetIds);
  } else {
    await db.$transaction([
      db.workItemTarget.deleteMany({ where: { workItemId: item.id } }),
      db.workItemTarget.createMany({ data: targetIds.map((targetId) => ({ workItemId: item.id, targetId })), skipDuplicates: true }),
    ]);
  }
  if (item.spaceId) {
    // Epic: độ phủ chỉ tiêu trên trang dự án đổi theo.
    revalidatePath(`/spaces/${item.spaceId}/projects`, "layout");
    revalidatePath(`/spaces/${item.spaceId}/work-items/${item.id}`);
  }
}
