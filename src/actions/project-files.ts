"use server";

// Tab "File dự án" (EXC-2061): danh sách link Google Sheet của dự án + thêm / đổi tên / xoá. Chỉ lưu link — không gọi Google API,
// agent không đọc. Quyền (spec mục 8): xem = ai xem được dự án (loadProjectAccess, giữ luật Riêng tư); thêm / đổi tên / xoá = ai sửa
// được dự án (canEdit, cùng luật các tab khác). Luật tên / link: src/lib/projects/project-file-model.ts.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { parseInput } from "@/lib/validations/goal";
import { loadProjectAccess } from "@/lib/projects/project-access";
import { PLAN_LINK_MAX_LENGTH } from "@/lib/projects/plan-link";
import {
  FILE_LIMIT,
  FILE_NOT_FOUND,
  PROJECT_FILE_MAX,
  assertCanManageProjectFiles,
  checkProjectFileInput,
  fileNameError,
  type ProjectFileItem,
  type ProjectFilesInfo,
} from "@/lib/projects/project-file-model";

const idSchema = z.string().trim().min(1).max(40);
// Giới hạn thô chống chuỗi khổng lồ; câu lỗi cho người dùng do checkProjectFileInput đưa ra.
const nameSchema = z.string().max(1000);
const createSchema = z.strictObject({ projectId: idSchema, name: nameSchema, url: z.string().max(PLAN_LINK_MAX_LENGTH * 2) });
const renameSchema = z.strictObject({ id: idSchema, name: nameSchema });

const fileSelect = { id: true, name: true, url: true, createdAt: true } as const;
const toItem = (r: { id: string; name: string; url: string; createdAt: Date }): ProjectFileItem => ({
  id: r.id,
  name: r.name,
  url: r.url,
  createdAt: r.createdAt.toISOString(),
});

function changed(spaceId: string, projectId: string): void {
  revalidatePath(`/spaces/${spaceId}/projects/${projectId}`);
}

/** Dự án người gọi sửa được — không xem được → NOT_FOUND / Riêng tư; xem được mà không sửa được → FILE_NO_EDIT. */
async function loadEditableProject(session: AuthSession, projectId: string) {
  const ctx = await loadProjectAccess(session, projectId);
  assertCanManageProjectFiles(ctx.canEdit);
  return ctx.project;
}

/** File (theo id) + dự án của nó mà người gọi sửa được. */
async function loadEditableFile(session: AuthSession, id: string) {
  const file = await db.spaceProjectFile.findUnique({ where: { id }, select: { id: true, projectId: true } });
  if (!file) throw new ActionError(FILE_NOT_FOUND);
  const project = await loadEditableProject(session, file.projectId);
  return { file, project };
}

/** Danh sách file của dự án (mới tạo lên trên) + cờ sửa. */
export async function listProjectFiles(projectId: string): Promise<ProjectFilesInfo> {
  const session = await requireAuth();
  const id = parseInput(idSchema, projectId);
  const { project, canEdit } = await loadProjectAccess(session, id);
  const rows = await db.spaceProjectFile.findMany({
    where: { projectId: project.id },
    select: fileSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: PROJECT_FILE_MAX,
  });
  return { canEdit, files: rows.map(toItem) };
}

/** Thêm file: tên (1–120 ký tự) + link Google Sheet (lưu bản đã chuẩn hoá, giữ gid). */
export async function createProjectFile(input: { projectId: string; name: string; url: string }): Promise<ProjectFileItem> {
  const session = await requireAuth();
  const data = parseInput(createSchema, input);
  const project = await loadEditableProject(session, data.projectId);
  const checked = checkProjectFileInput(data);
  if (!checked.ok) throw new ActionError(checked.message);
  if ((await db.spaceProjectFile.count({ where: { projectId: project.id } })) >= PROJECT_FILE_MAX) throw new ActionError(FILE_LIMIT);
  const row = await db.spaceProjectFile.create({
    data: { projectId: project.id, name: checked.name, url: checked.url, createdById: session.user.id },
    select: fileSelect,
  });
  changed(project.spaceId, project.id);
  return toItem(row);
}

/** Đổi tên file (link giữ nguyên — spec G5: muốn đổi link thì xoá rồi thêm lại). */
export async function renameProjectFile(input: { id: string; name: string }): Promise<ProjectFileItem> {
  const session = await requireAuth();
  const data = parseInput(renameSchema, input);
  const { file, project } = await loadEditableFile(session, data.id);
  const nameError = fileNameError(data.name);
  if (nameError) throw new ActionError(nameError);
  const row = await db.spaceProjectFile.update({ where: { id: file.id }, data: { name: data.name.trim() }, select: fileSelect });
  changed(project.spaceId, project.id);
  return toItem(row);
}

/** Xoá mục file khỏi dự án (xoá hẳn dòng link — G4); file trên Google giữ nguyên. Đã bị xoá trước đó → coi như xong. */
export async function deleteProjectFile(id: string): Promise<void> {
  const session = await requireAuth();
  const fileId = parseInput(idSchema, id);
  const file = await db.spaceProjectFile.findUnique({ where: { id: fileId }, select: { projectId: true } });
  if (!file) return;
  const project = await loadEditableProject(session, file.projectId);
  await db.spaceProjectFile.deleteMany({ where: { id: fileId, projectId: project.id } });
  changed(project.spaceId, project.id);
}
