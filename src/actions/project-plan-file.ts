"use server";

import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { r2, R2_BUCKET } from "@/lib/r2";
import { parseInput } from "@/lib/validations/goal";
import { uploadedFileKey } from "@/lib/upload-route";
import { assertCanEditProject } from "@/lib/projects/project-access";
import { revalidateProjects } from "@/lib/agent/projects";
import { importSafely, syncProjectMemory } from "@/lib/corp-memory/import";

const idSchema = z.string().trim().min(1).max(40);

// Xoá File plan của dự án (tải lên ở /api/upload-project-plan-file). Quyền sửa dự án. Plan đã lên giữ nguyên.
export async function deleteProjectPlanFile(input: { projectId: string }): Promise<void> {
  const session = await requireAuth();
  const data = parseInput(z.strictObject({ projectId: idSchema }), input);
  const project = await assertCanEditProject(session, data.projectId);
  await db.spaceProjectPlanFile.deleteMany({ where: { projectId: project.id } });
  const key = uploadedFileKey("project", project.id, project.planFile?.fileUrl);
  if (key) await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key })).catch(() => {});
  revalidateProjects(project.spaceId);
  // Bộ nhớ công ty: File plan.md ghi "đã xoá" (không xoá file trong bộ nhớ).
  await importSafely("file plan", () => syncProjectMemory(project.id, ["plan"]));
}
