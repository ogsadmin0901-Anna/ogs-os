"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError, isActionError } from "@/lib/action-error";
import { assertId } from "@/lib/authz";
import { isSystemAdmin } from "@/lib/permissions";
import { hasProjectsSpaceType } from "@/lib/space-types";
import { isId } from "@/lib/ids";
import { rollbackBatch } from "@/lib/import/engine";
import { PrismaImportStore } from "@/lib/import/prisma-store";
import { confirmProjects, previewProjects, ProjectImportError, type ProjectPreviewResult } from "@/lib/import/project-import";
import { PrismaProjectImportStore } from "@/lib/import/project-import-db";
import { PROJECT_IMPORT_MAX_BYTES } from "@/lib/import/project-import-model";
import { PROJECT_IMPORT_KIND, projectImportHref, type Issue, type ProjectBatchView } from "@/lib/import/project-import-view";
import { loadProjectBatches } from "@/lib/import/project-import-queries";

// Cài đặt space → Nhập dự án (OGS-112): nhập dự án từ SALES Sheet tab "Customer & Deal Reference", giữ Project_ID làm mã chính thức.
// Quyền: CHỈ Admin hệ thống (isSystemAdmin) — kiểm ĐẦU TIÊN ở MỌI action (xem trước, nhập, hoàn tác, danh sách lô), trước khi đọc file / DB.
// Space đích = space có mục Dự án (SCRUM, hoặc CRM "Clients" — OGS-131). Space CRM (tra khách + dịch vụ) do Admin chọn, máy chủ kiểm lại là space CRM.
// Bấm Nhập: máy chủ đọc lại file, kiểm lại toàn bộ, so với kết quả xem trước, ghi trong 1 transaction. Hoàn tác: luật OGS-70.

const NOT_ADMIN = "Chỉ Admin được dùng mục Nhập dự án";

async function requireAdminProjectSpace(spaceId: unknown) {
  const session = await requireAuth();
  if (!isSystemAdmin(session)) throw new ActionError(NOT_ADMIN);
  const id = assertId(spaceId, "Space");
  const space = await db.space.findUnique({ where: { id }, select: { id: true, type: true } });
  if (!space || !hasProjectsSpaceType(space.type)) throw new ActionError("Space này không có mục Dự án");
  return { session, spaceId: space.id };
}

type Upload = { ok: true; fileName: string; buf: Uint8Array; crmSpaceId: string } | { ok: false; error: Issue };

async function readUpload(formData: FormData): Promise<Upload> {
  const crmSpaceId = formData.get("crmSpaceId");
  if (typeof crmSpaceId !== "string" || !isId(crmSpaceId)) return { ok: false, error: { key: "step1.needCrm" } };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: { key: "step1.needFile" } };
  if (file.size > PROJECT_IMPORT_MAX_BYTES) return { ok: false, error: { key: "file.tooBig", vars: { max: 2 } } };
  return { ok: true, fileName: file.name.slice(0, 255), buf: new Uint8Array(await file.arrayBuffer()), crmSpaceId };
}

/** Bước xem trước — chỉ đọc, không ghi gì. formData: file + crmSpaceId. */
export async function previewProjectImport(spaceId: string, formData: FormData): Promise<ProjectPreviewResult> {
  const ctx = await requireAdminProjectSpace(spaceId);
  const up = await readUpload(formData);
  if (!up.ok) return up;
  try {
    return await previewProjects(new PrismaProjectImportStore(db), { spaceId: ctx.spaceId, crmSpaceId: up.crmSpaceId, fileName: up.fileName, buf: up.buf });
  } catch (err) {
    if (err instanceof ProjectImportError) return { ok: false, error: err.issue };
    throw err;
  }
}

export type ProjectConfirmResult =
  | { ok: true; code: string; created: number; reconcile: { expected: number; matched: number }; counterAfter: number }
  | { ok: false; error: Issue };

/** Bước bấm Nhập — formData: file + crmSpaceId + fileHash + planHash (của lúc xem trước). Kết quả khác → không ghi gì. */
export async function confirmProjectImport(spaceId: string, formData: FormData): Promise<ProjectConfirmResult> {
  const ctx = await requireAdminProjectSpace(spaceId);
  const up = await readUpload(formData);
  if (!up.ok) return up;
  const fileHash = formData.get("fileHash");
  const planHash = formData.get("planHash");
  if (typeof fileHash !== "string" || typeof planHash !== "string") return { ok: false, error: { key: "step2.changed" } };
  const user = await db.user.findUnique({ where: { id: ctx.session.user.id }, select: { name: true, username: true } });
  try {
    const r = await confirmProjects(new PrismaProjectImportStore(db), {
      spaceId: ctx.spaceId,
      crmSpaceId: up.crmSpaceId,
      fileName: up.fileName,
      buf: up.buf,
      expectedFileHash: fileHash,
      expectedPlanHash: planHash,
      confirmedById: ctx.session.user.id,
      confirmedByName: user?.name || user?.username || ctx.session.user.id,
      now: new Date(),
    });
    revalidatePath(projectImportHref(ctx.spaceId));
    revalidatePath(`/spaces/${ctx.spaceId}/projects`);
    return { ok: true, ...r };
  } catch (err) {
    if (err instanceof ProjectImportError) return { ok: false, error: err.issue };
    throw err;
  }
}

export interface ProjectUndoBlocker {
  code: string;
  entityType: string;
  kind: "edited" | "referenced";
  detail: string;
}

export type ProjectUndoResult =
  | { ok: true; code: string; deleted: number }
  | { ok: false; error: Issue; blockers: ProjectUndoBlocker[] };

/** Hoàn tác cả lô (luật OGS-70): xoá dự án + liên kết khách của lô; khách giữ nguyên; bộ đếm PRJ không lùi. Có dự án vướng → không xoá gì. */
export async function undoProjectImport(spaceId: string, code: string): Promise<ProjectUndoResult> {
  const ctx = await requireAdminProjectSpace(spaceId);
  if (typeof code !== "string" || code.length > 30) return { ok: false, error: { key: "history.notFound", vars: { code: String(code).slice(0, 30) } }, blockers: [] };
  const batch = await db.importBatch.findFirst({ where: { code, kind: PROJECT_IMPORT_KIND, spaceId: ctx.spaceId }, select: { status: true } });
  if (!batch) return { ok: false, error: { key: "history.notFound", vars: { code } }, blockers: [] };
  if (batch.status === "ROLLED_BACK") return { ok: false, error: { key: "history.alreadyUndone", vars: { code } }, blockers: [] };
  let r;
  try {
    r = await rollbackBatch(new PrismaImportStore(db), code, new Date(), ctx.session.user.id);
  } catch (err) {
    if (!isActionError(err) && err instanceof Error && err.message === "Lô đã hoàn tác") {
      return { ok: false, error: { key: "history.alreadyUndone", vars: { code } }, blockers: [] };
    }
    throw err;
  }
  if (!r.ok) {
    const blockers = r.blockers.map((b): ProjectUndoBlocker => {
      const edited = /bị sửa/.test(b.reason);
      return { code: b.sourceKey, entityType: b.entityType, kind: edited ? "edited" : "referenced", detail: edited ? "" : b.reason.replace(/^.*trỏ tới:\s*/, "") };
    });
    return { ok: false, error: { key: blockers.length ? "history.undoBlocked" : "common.error", vars: { code, count: new Set(blockers.map((b) => b.code)).size } }, blockers };
  }
  revalidatePath(projectImportHref(ctx.spaceId));
  revalidatePath(`/spaces/${ctx.spaceId}/projects`);
  return { ok: true, code, deleted: r.deleted.PROJECT ?? 0 };
}

/** Lịch sử lô Nhập dự án của space (mới nhất trước). */
export async function listProjectImportBatches(spaceId: string): Promise<ProjectBatchView[]> {
  const ctx = await requireAdminProjectSpace(spaceId);
  return loadProjectBatches(ctx.spaceId);
}
