"use server";

// OGS-429 — màn sửa mẫu E-commerce ở /ceo/process-templates: Lưu (tạo phiên bản mới từ bản nháp) và "Dùng bản mới từ phát hành" (tạo phiên
// bản mới từ nội dung bản code "chờ áp"). Chỉ CEO / Admin — kiểm ở máy chủ qua src/lib/authz.ts, kể cả khi gọi thẳng. Không sửa / xoá
// phiên bản cũ, không đụng việc đã sinh (phần sửa áp từ kỳ sau; chống trùng theo stepKey + kỳ). Luật thuần: template-edit-model.ts.

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { assertProcessTemplateEditor, isId } from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";
import { ensureProcessTemplatesSeeded } from "@/lib/process-templates/apply-server";
import { createTemplateVersion } from "@/lib/process-templates/template-version-server";
import {
  TEMPLATE_EDIT_MSG,
  buildVersionSteps,
  checkNote,
  isEditableTemplateName,
  releaseApplyNote,
  releaseNoticeOf,
  type TemplateStepData,
} from "@/lib/process-templates/template-edit-model";

const PAGE_PATH = "/ceo/process-templates";

const STEP_DATA_SELECT = {
  stepKey: true,
  title: true,
  groupName: true,
  order: true,
  offsetDays: true,
  picRole: true,
  description: true,
  cycle: true,
  dueCode: true,
  dueOffset: true,
  dueTime: true,
  platform: true,
  opsGroup: true,
  parentStepKey: true,
  enabled: true,
} as const;

// Kiểm cấu trúc (chống dữ liệu lạ); kiểm nội dung + câu báo lỗi tiếng Việt ở buildVersionSteps.
const fields = {
  stepKey: z.string().max(80),
  title: z.string().max(1000),
  dueCode: z.string().max(10),
  dueOffset: z.number(),
  dueTime: z.string().max(10),
  platform: z.string().max(10),
  opsGroup: z.string().max(10),
  description: z.string().max(20_000).nullable(),
  enabled: z.boolean(),
};
const saveSchema = z.strictObject({
  templateName: z.string().max(160),
  baseVersionId: z.string().max(64),
  note: z.string().max(5000),
  parents: z
    .array(
      z.strictObject({
        ...fields,
        cycle: z.string().max(10),
        groupName: z.string().max(120),
        children: z.array(z.strictObject(fields)).max(300),
      }),
    )
    .max(300),
});

const applySchema = z.strictObject({
  templateName: z.string().max(160),
  releaseVersionId: z.string().max(64),
});

/** Mẫu sửa được theo tên (nạp mẫu nếu chưa có) + đầu các phiên bản. */
async function editableTemplate(name: string) {
  if (!isEditableTemplateName(name)) throw new ActionError(TEMPLATE_EDIT_MSG.templateNotEditable);
  await ensureProcessTemplatesSeeded();
  const template = await db.processTemplate.findUnique({
    where: { name },
    select: { id: true, versions: { orderBy: { version: "desc" }, select: { id: true, version: true, pending: true, appliedFromId: true, note: true } } },
  });
  if (!template) throw new ActionError(TEMPLATE_EDIT_MSG.templateMissing);
  return template;
}

async function versionSteps(versionId: string): Promise<TemplateStepData[]> {
  return db.processTemplateStep.findMany({ where: { versionId }, orderBy: { order: "asc" }, select: STEP_DATA_SELECT });
}

/** stepKey mới — ngẫu nhiên, buildVersionSteps lặp tới khi chưa từng dùng trong mẫu. */
const randomStepKey = () => `s-${randomBytes(5).toString("hex")}`;

/**
 * Lưu bản nháp thành phiên bản mới (số lớn nhất + 1, nguồn màn hình, người sửa, ghi chú bắt buộc). `baseVersionId` = phiên bản đang sửa
 * (bản đang dùng lúc mở màn sửa) — bước đã có giữ stepKey, việc cha đã có giữ chu kỳ.
 */
export async function saveProcessTemplateVersion(input: unknown): Promise<{ version: number }> {
  const session = await requireAuth();
  await assertProcessTemplateEditor(session, TEMPLATE_EDIT_MSG.denied);
  const data = parseInput(saveSchema, input);
  const note = checkNote(data.note);
  if (!note.ok) throw new ActionError(note.error);
  const template = await editableTemplate(data.templateName);
  const base = isId(data.baseVersionId) ? template.versions.find((v) => v.id === data.baseVersionId && !v.pending) : undefined;
  if (!base) throw new ActionError(TEMPLATE_EDIT_MSG.baseMissing);
  const [baseSteps, used] = await Promise.all([
    versionSteps(base.id),
    db.processTemplateStep.findMany({ where: { version: { templateId: template.id } }, distinct: ["stepKey"], select: { stepKey: true } }),
  ]);
  const built = buildVersionSteps({ parents: data.parents, base: baseSteps, usedKeys: new Set(used.map((u) => u.stepKey)), newKey: randomStepKey });
  if (!built.ok) throw new ActionError(built.error);
  const created = await createTemplateVersion(db, { templateId: template.id, steps: built.steps, note: note.note, editedById: session.user.id });
  if (!created) throw new ActionError(TEMPLATE_EDIT_MSG.baseMissing);
  revalidatePath(PAGE_PATH);
  return { version: created.version };
}

/**
 * "Dùng bản mới từ phát hành": tạo phiên bản mới (số lớn nhất + 1) từ nội dung bản code "chờ áp" mới nhất — giữ stepKey của bản code, ghi
 * người bấm. Bản chờ áp giữ nguyên trong lịch sử. Bấm 2 lần → lần sau báo không còn bản để dùng.
 */
export async function applyReleaseTemplateVersion(input: unknown): Promise<{ version: number }> {
  const session = await requireAuth();
  await assertProcessTemplateEditor(session, TEMPLATE_EDIT_MSG.denied);
  const data = parseInput(applySchema, input);
  const template = await editableTemplate(data.templateName);
  const release = releaseNoticeOf(template.versions);
  if (!release || release.id !== data.releaseVersionId) throw new ActionError(TEMPLATE_EDIT_MSG.releaseMissing);
  const steps = await versionSteps(release.id);
  const created = await createTemplateVersion(db, {
    templateId: template.id,
    steps,
    note: releaseApplyNote(release),
    editedById: session.user.id,
    appliedFromId: release.id,
  });
  if (!created) throw new ActionError(TEMPLATE_EDIT_MSG.releaseMissing);
  revalidatePath(PAGE_PATH);
  return { version: created.version };
}
