"use server";

import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { WORK_ITEM_NOT_FOUND } from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";
import { canViewAllWorkItems } from "@/lib/all-work/all-work-access";
import { myWorkSeenItemWhere } from "@/lib/my-work";
import { MY_WORK_ORDER_MAX_KEYS, MY_WORK_SORTS, parseOrderKey, planRanks, type MyWorkSort } from "@/lib/my-work-order-model";

// OGS-334 — "Sắp xếp: Theo hạn / Tự xếp" của bảng Công việc V3 (/calendar?view=tasks):
//  - Mỗi người chỉ đọc / ghi thứ tự + lựa chọn của CHÍNH mình: người dùng lấy từ phiên đăng nhập, không nhận userId từ client.
//  - Chỉ lưu thứ tự cho việc người đó đang thấy được ở màn Công việc (cùng luật xem với danh sách — myWorkSeenItemWhere); có việc ngoài
//    quyền → cùng câu "không tồn tại" (không lộ việc có thật), không ghi gì.
//  - Kéo không đổi PIC, Ngày làm hay trạng thái — chỉ ghi bảng user_work_item_order. Luật số thứ tự: src/lib/my-work-order-model.ts.

// i18n-ignore — câu gốc server ném (bảng dịch: src/i18n/server-error-sources.ts)
const MSG = {
  sort: "Cách sắp xếp không hợp lệ",
  keys: "Danh sách việc không hợp lệ",
} as const;

const sortSchema = z.object({ sort: z.enum(MY_WORK_SORTS as [MyWorkSort, ...MyWorkSort[]], { message: MSG.sort }) });

/** Lưu lựa chọn Sắp xếp (Theo hạn / Tự xếp) của người đang đăng nhập. */
export async function setMyWorkSort(input: { sort: string }): Promise<{ sort: MyWorkSort }> {
  const session = await requireAuth();
  const { sort } = parseInput(sortSchema, input);
  await db.user.update({ where: { id: session.user.id }, data: { myWorkSort: sort } });
  return { sort };
}

const keySchema = z.string().min(1).max(60);
const orderSchema = z
  .object({
    /** Dòng đang hiện của 1 khối theo thứ tự mới — từ đầu khối tới dòng cuối cùng cần có số (rankPrefix). */
    keys: z.array(keySchema, { message: MSG.keys }).min(1, MSG.keys).max(MY_WORK_ORDER_MAX_KEYS, MSG.keys),
    /** Dòng vừa kéo. */
    moved: keySchema,
  })
  .refine((v) => v.keys.includes(v.moved) && new Set(v.keys).size === v.keys.length && v.keys.every((k) => parseOrderKey(k) !== null), {
    message: MSG.keys,
  });

/**
 * Lưu thứ tự sau 1 lần kéo trong 1 khối. Trả số thứ tự (sau khi lưu) của mọi dòng trong `keys` đã có số — màn hình ghép vào thứ tự đang hiện.
 */
export async function saveMyWorkOrder(input: { keys: string[]; moved: string }): Promise<{ ranks: Record<string, number> }> {
  const session = await requireAuth();
  const { keys, moved } = parseInput(orderSchema, input);
  const userId = session.user.id;
  const refs = keys.map((k) => parseOrderKey(k)!);
  const itemIds = refs.filter((r) => r.kind === "item").map((r) => r.id);
  const subtaskIds = refs.filter((r) => r.kind === "subtask").map((r) => r.id);

  const seen = myWorkSeenItemWhere(session, await canViewAllWorkItems(session));
  const [items, subtasks] = await Promise.all([
    itemIds.length > 0 ? db.workItem.count({ where: { AND: [{ id: { in: itemIds } }, seen] } }) : 0,
    subtaskIds.length > 0 ? db.subtask.count({ where: { id: { in: subtaskIds }, workItem: seen } }) : 0,
  ]);
  if (items !== itemIds.length || subtasks !== subtaskIds.length) throw new ActionError(WORK_ITEM_NOT_FOUND);

  return db.$transaction(async (tx) => {
    const [rows, max] = await Promise.all([
      tx.userWorkItemOrder.findMany({
        where: { userId, OR: [{ workItemId: { in: itemIds } }, { subtaskId: { in: subtaskIds } }] },
        select: { id: true, workItemId: true, subtaskId: true, order: true },
      }),
      tx.userWorkItemOrder.aggregate({ where: { userId }, _max: { order: true } }),
    ]);
    const idOf = new Map<string, string>();
    const ranks = new Map<string, number>();
    for (const row of rows) {
      const key = row.workItemId ? `item:${row.workItemId}` : `subtask:${row.subtaskId}`;
      idOf.set(key, row.id);
      ranks.set(key, row.order);
    }
    const updates = planRanks({ keys, moved, ranks, globalMax: Math.max(0, max._max.order ?? 0) });
    for (const [key, order] of updates) {
      const rowId = idOf.get(key);
      if (rowId) {
        await tx.userWorkItemOrder.update({ where: { id: rowId }, data: { order } });
        continue;
      }
      const ref = parseOrderKey(key)!;
      await tx.userWorkItemOrder.create({ data: { userId, order, ...(ref.kind === "item" ? { workItemId: ref.id } : { subtaskId: ref.id }) } });
    }
    const out: Record<string, number> = {};
    for (const [key, order] of new Map([...ranks, ...updates])) out[key] = order;
    return { ranks: out };
  });
}
