"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertId, assertSameSpaceFk, assertSpaceAccess, assertWorkItemAccess, canAccessSpace, isId } from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";
import { isAiLabelName } from "@/lib/agent/pipeline";

// Nhãn của space (docs/AUTHZ.md): xem = thành viên; tạo = quyền create; xoá nhãn = quyền delete;
// gắn / gỡ nhãn trên item = quyền SỬA item, và nhãn phải thuộc đúng space của item.

const LABEL_NOT_FOUND = "Nhãn không tồn tại hoặc đã bị xoá";
/** Nhãn "ai:*" là trạng thái dây chuyền AI — chỉ đổi qua các bước của dây chuyền (vd Duyệt code), không tạo / gắn tay. */
const AI_LABEL_RESERVED = 'Nhãn bắt đầu bằng "ai:" là trạng thái của AI — không tạo hay gắn tay được';
/** Gỡ / xoá nhãn "ai:*" = đổi trạng thái dây chuyền (và tắt luật khoá người báo cáo / item cha) — chỉ qua dây chuyền AI / Duyệt code / Góp ý. */
const AI_LABEL_LOCKED = 'Nhãn bắt đầu bằng "ai:" là trạng thái của AI — không gỡ hay xoá tay được (đổi qua Duyệt code / Góp ý)';

const createLabelSchema = z.strictObject({
  name: z.string().trim().min(1, "Tên nhãn bắt buộc").max(50, "Tên nhãn tối đa 50 ký tự"),
  // Màu đi thẳng vào style của chip → chỉ nhận mã hex.
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{3,8}$/, "Màu nhãn không hợp lệ")
    .optional(),
  spaceId: z.string(),
});

export async function getLabels(spaceId: string) {
  const session = await requireAuth();
  if (!(await canAccessSpace(session, spaceId, "read"))) return [];
  return db.label.findMany({ where: { spaceId }, orderBy: { name: "asc" } });
}

export async function createLabel(data: { name: string; color?: string; spaceId: string }) {
  const session = await requireAuth();
  const input = parseInput(createLabelSchema, data);
  if (isAiLabelName(input.name)) throw new ActionError(AI_LABEL_RESERVED);
  const spaceId = await assertSpaceAccess(session, input.spaceId, "create");
  try {
    const label = await db.label.create({ data: { name: input.name, color: input.color, spaceId } });
    revalidatePath("/spaces");
    return label;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new ActionError(`Nhãn "${input.name}" đã có trong space này`);
    }
    throw err;
  }
}

export async function deleteLabel(id: string) {
  const session = await requireAuth();
  const labelId = assertId(id, "Mã nhãn");
  const label = await db.label.findUnique({ where: { id: labelId }, select: { id: true, spaceId: true, name: true } });
  if (!label || !(await canAccessSpace(session, label.spaceId, "read"))) throw new ActionError(LABEL_NOT_FOUND);
  if (isAiLabelName(label.name)) throw new ActionError(AI_LABEL_LOCKED);
  await assertSpaceAccess(session, label.spaceId, "delete");
  await db.label.delete({ where: { id: label.id } });
  revalidatePath("/spaces");
}

export async function addLabelToStory(workItemId: string, labelId: string) {
  const session = await requireAuth();
  const item = await assertWorkItemAccess(session, workItemId, "edit");
  const id = await assertSameSpaceFk(item.spaceId, "label", labelId);
  const label = await db.label.findUnique({ where: { id }, select: { name: true } });
  if (!label) throw new ActionError(LABEL_NOT_FOUND);
  if (isAiLabelName(label.name)) throw new ActionError(AI_LABEL_RESERVED);
  await db.workItem.update({ where: { id: item.id }, data: { labels: { connect: { id } } } });
  revalidatePath("/spaces");
}

export async function removeLabelFromStory(workItemId: string, labelId: string) {
  const session = await requireAuth();
  const item = await assertWorkItemAccess(session, workItemId, "edit");
  // Gỡ nhãn không có trên item thì Prisma bỏ qua; chỉ cần id hợp lệ (không đụng nhãn của space khác).
  if (!isId(labelId)) throw new ActionError("Mã nhãn không hợp lệ");
  const label = await db.label.findUnique({ where: { id: labelId }, select: { name: true } });
  if (label && isAiLabelName(label.name)) throw new ActionError(AI_LABEL_LOCKED);
  await db.workItem.update({ where: { id: item.id }, data: { labels: { disconnect: { id: labelId } } } });
  revalidatePath("/spaces");
}
