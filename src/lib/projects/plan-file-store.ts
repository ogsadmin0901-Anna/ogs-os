import "server-only";
import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { db } from "@/lib/db";
import { r2, R2_BUCKET } from "@/lib/r2";
import { uploadedFileKey } from "@/lib/upload-route";
import type { AuthSession } from "@/lib/require-auth";
import type { xlsxToText } from "@/lib/projects/plan-file";
import { replanOnNewFile } from "@/lib/projects/plan-file-rules";
import { toPlanStatus } from "@/lib/projects/plan";
import { isPlanReviewer } from "@/lib/projects/plan-review";
import { assertCanEditProject } from "@/lib/projects/project-access";
import { revalidateProjects } from "@/lib/agent/projects";
import { importSafely, syncProjectMemory } from "@/lib/corp-memory/import";

const REPLAN_NOTE = "File plan mới — lên plan lại theo file";

export interface StoredPlanFile {
  fileName: string;
  fileUrl: string;
  fileSize: number;
  /** Link Google Sheets đã lấy file (null = tải lên từ máy). */
  sourceUrl: string | null;
}

// Ghi File plan (đã lưu R2) vào DB cho dự án: dùng chung cho tải file (/api/upload-project-plan-file) và lấy từ link Google Sheets
// (/api/import-project-plan-link). `replan` = người đồng ý "Lên plan lại": plan đang lên / chờ duyệt / đã duyệt → can-sua kèm ghi chú,
// chỉ người duyệt plan được làm. Đang lên plan: Agent PO thấy plan rời "dang-len-plan" thì bỏ bản nháp, nhận lại với file mới. Xoá file cũ trên R2. Trả replanDenied = muốn lên plan lại mà không được (plan giữ nguyên).
export async function storePlanFile(
  session: AuthSession,
  projectId: string,
  file: StoredPlanFile,
  parsed: ReturnType<typeof xlsxToText>,
  replan: boolean,
): Promise<{ replanDenied: boolean }> {
  const project = await assertCanEditProject(session, projectId);
  const oldKey = uploadedFileKey("project", projectId, project.planFile?.fileUrl);
  const data = {
    ...file,
    sheets: parsed.sheets,
    text: parsed.text,
    truncated: parsed.truncated,
    uploadedById: session.user.id,
    uploadedAt: new Date(),
  };
  const status = toPlanStatus(project.planStatus);
  const wantsReplan = replan && status !== null && replanOnNewFile(status) === "ask";
  // Chỉ người duyệt plan được cho lên plan lại (người sửa dự án thường thì chỉ lưu file).
  const resetPlan = wantsReplan && (await isPlanReviewer(session, project));
  await db.$transaction([
    db.spaceProjectPlanFile.upsert({ where: { projectId }, create: { projectId, ...data }, update: data }),
    ...(resetPlan ? [db.spaceProject.updateMany({ where: { id: projectId, planStatus: { in: ["dang-len-plan", "cho-duyet", "da-duyet"] } }, data: { planStatus: "can-sua", planNote: REPLAN_NOTE, planApprovedById: null, planApprovedAt: null } })] : []),
  ]);
  revalidateProjects(project.spaceId);
  // Bộ nhớ công ty: File plan.md của dự án (link + lần cập nhật; lỗi chỉ ghi log).
  await importSafely("file plan", () => syncProjectMemory(projectId, ["plan"]));
  // File cũ không còn ai trỏ tới — xoá (lỗi xoá không làm hỏng lần lưu).
  if (oldKey) await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: oldKey })).catch(() => {});
  return { replanDenied: wantsReplan && !resetPlan };
}
