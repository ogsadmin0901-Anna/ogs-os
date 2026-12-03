import "server-only";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { diffTargets } from "@/lib/projects/model";
import { isCheckInStatus } from "@/lib/projects/check-in";
import { PROJECT_TARGETS_MAX, type ProjectTargetInput } from "@/lib/projects/types";

// Ghi bộ chỉ tiêu của dự án — dùng chung cho server action saveProjectTargets (người, đã kiểm quyền sửa dự án) và
// PUT /api/agent/v1/projects/<id>/targets (Agent lên plan, đã kiểm checkTargetWrite). KHÔNG bao giờ ghi `actual` (số thực tế do người nhập).
// EXC-1828: `status` (trạng thái chỉ tiêu) không bắt buộc — không gửi / null = giữ trạng thái đang có (AC4: Agent không gửi trường này).

const TARGET_NAME_MAX = 80;
const TARGET_UNIT_MAX = 20;
const NUMBER_MAX = 1e13;

const idSchema = z.string().trim().min(1).max(40);

export const targetRowsSchema = z
  .array(
    z.strictObject({
      id: idSchema.optional(),
      name: z.string().trim().min(1, "Nhập tên chỉ tiêu").max(TARGET_NAME_MAX, `Tên chỉ tiêu tối đa ${TARGET_NAME_MAX} ký tự`),
      unit: z.string().trim().max(TARGET_UNIT_MAX, `Đơn vị tối đa ${TARGET_UNIT_MAX} ký tự`),
      target: z.number({ error: "Chỉ tiêu phải là số" }).positive("Chỉ tiêu phải lớn hơn 0").max(NUMBER_MAX, "Số quá lớn"),
      status: z.string().refine(isCheckInStatus, "Trạng thái chỉ tiêu không hợp lệ").nullish(),
    }),
  )
  .max(PROJECT_TARGETS_MAX, `Mỗi dự án tối đa ${PROJECT_TARGETS_MAX} chỉ tiêu`);

export const targetBaseIdsSchema = z.array(idSchema).max(PROJECT_TARGETS_MAX * 2).optional();

const isPrismaCode = (err: unknown, code: string): boolean => err instanceof Prisma.PrismaClientKnownRequestError && err.code === code;

/**
 * Thay cả bộ chỉ tiêu: có id = sửa (giữ số thực tế), không id = thêm, dòng cũ không gửi lên = xoá — chỉ xoá dòng có trong
 * `baseIds` (các dòng hộp sửa đã nạp lúc mở), nên chỉ tiêu người khác vừa thêm trong lúc đó không mất. Không truyền baseIds = xoá mọi
 * dòng không gửi lên. Ném ActionError (câu tiếng Việt) khi dữ liệu sai.
 */
export async function applyProjectTargets(input: {
  projectId: string;
  targets: ProjectTargetInput[];
  baseIds?: string[];
  updatedById: string;
}): Promise<void> {
  const { projectId, targets, baseIds, updatedById } = input;
  const ids = targets.flatMap((t) => (t.id ? [t.id] : []));
  if (new Set(ids).size !== ids.length) throw new ActionError("Mỗi chỉ tiêu chỉ gửi 1 lần");
  const names = targets.map((t) => t.name.toLocaleLowerCase("vi"));
  if (new Set(names).size !== names.length) throw new ActionError("Hai chỉ tiêu không được trùng tên");
  const existing = await db.spaceProjectTarget.findMany({ where: { projectId }, select: { id: true } });
  const changes = diffTargets(existing.map((t) => t.id), targets, baseIds);
  if (changes.unknownIds.length > 0) throw new ActionError("Có chỉ tiêu vừa bị xoá ở nơi khác — tải lại trang rồi sửa lại");
  const total = existing.length - changes.deleteIds.length + changes.creates.length;
  if (total > PROJECT_TARGETS_MAX) throw new ActionError(`Mỗi dự án tối đa ${PROJECT_TARGETS_MAX} chỉ tiêu — tải lại trang để thấy chỉ tiêu người khác vừa thêm`);
  try {
    await db.$transaction([
      db.spaceProjectTarget.deleteMany({ where: { projectId, id: { in: changes.deleteIds } } }),
      ...changes.updates.map(({ id, ...fields }) => db.spaceProjectTarget.update({ where: { id, projectId }, data: { ...fields, updatedById } })),
      db.spaceProjectTarget.createMany({ data: changes.creates.map((t) => ({ ...t, projectId, updatedById })) }),
    ]);
  } catch (err) {
    if (isPrismaCode(err, "P2025")) throw new ActionError("Có chỉ tiêu vừa bị xoá ở nơi khác — tải lại trang rồi sửa lại");
    throw err;
  }
}
