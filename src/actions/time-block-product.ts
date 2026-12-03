"use server";

import { z } from "zod";
import { db } from "@/lib/db";
import { parseInput } from "@/lib/validations/goal";
import { calendarIdSchema } from "@/lib/validations/time-block";
import { ActionError } from "@/lib/action-error";
import {
  accessibleSpaceIds,
  assertUsableItem,
  requireCalendarAccess,
  viewableUserIds,
} from "@/lib/time-block-access";
import { BLOCK_SELECT, PRODUCT_REF, canSeeBlock, shapeBlock } from "@/lib/time-block-queries";
import { canSeeEventOf, taskProduct, type BlockProductRef } from "@/lib/time-block-product";
import type { TimeBlockItem } from "@/lib/time-block-types";

// Calendar ↔ sản phẩm (owner 2026-10-28): (1) sản phẩm của 1 việc → form sự kiện hiện "theo công việc"; (2) 1 sự kiện theo
// id → tab "Theo sản phẩm" bấm chip giờ mở đúng popup sự kiện của Lịch. Server action = endpoint POST public → tự validate
// (zod) + kiểm quyền như Calendar (src/lib/time-block-access.ts).

const NOT_FOUND = "Không tìm thấy sự kiện (hoặc bạn không có quyền xem)";

const taskRefSchema = z.object(
  { kind: z.enum(["item", "subtask"], "Loại công việc không hợp lệ"), id: calendarIdSchema },
  "Thiếu công việc",
);

const ITEM_PRODUCT_SELECT = {
  id: true,
  spaceId: true,
  securityLevelId: true,
  product: PRODUCT_REF,
  parent: { select: { product: PRODUCT_REF } },
} as const;

/**
 * Sản phẩm của 1 việc (việc, không thì việc cha) — sự kiện gắn việc lấy sản phẩm theo việc (src/lib/time-block-product.ts).
 * Việc phải dùng được trên lịch (space truy cập được + security level); không thì báo như không tồn tại.
 */
export async function getCalendarTaskProduct(input: { kind: "item" | "subtask"; id: string }): Promise<BlockProductRef | null> {
  const ref = parseInput(taskRefSchema, input);
  const access = await requireCalendarAccess();
  const item =
    ref.kind === "item"
      ? await db.workItem.findUnique({ where: { id: ref.id }, select: ITEM_PRODUCT_SELECT })
      : (await db.subtask.findUnique({ where: { id: ref.id }, select: { workItem: { select: ITEM_PRODUCT_SELECT } } }))?.workItem;
  const usable = await assertUsableItem(access, item, "Không tìm thấy công việc này (hoặc bạn không có quyền xem)");
  return taskProduct(usable);
}

/**
 * 1 sự kiện theo id cho popup (tab "Theo sản phẩm"). Xem được khi: (a) mình là chủ / người tham gia, hoặc xem được lịch
 * của chủ / 1 người tham gia (như đọc lịch người khác); hoặc (b) sự kiện gắn việc mình xem được, ở space mình vào được
 * (như tab Theo sản phẩm). Nội dung bị ẩn ("Bận") → coi như không tìm thấy — tab đó không bao giờ hiện khối bị ẩn.
 */
export async function getTimeBlockForPopup(id: string): Promise<TimeBlockItem> {
  const blockId = parseInput(calendarIdSchema, id);
  const access = await requireCalendarAccess();
  const row = await db.timeBlock.findUnique({ where: { id: blockId }, select: BLOCK_SELECT });
  if (!row) throw new ActionError(NOT_FOUND);
  const attendeeIds = row.attendees.map((attendee) => attendee.user.id);
  const [viewable, spaces, contentVisible] = await Promise.all([
    viewableUserIds(access, [row.userId, ...attendeeIds]),
    accessibleSpaceIds(access),
    canSeeBlock(row, access.actorId),
  ]);
  const inSpace = spaces === null || row.spaceId === null || spaces.has(row.spaceId);
  const linked = row.workItemId !== null || row.subtaskId !== null;
  const allowed = canSeeEventOf({ userId: row.userId, attendeeIds }, access.actorId, viewable) || (linked && inSpace && contentVisible);
  if (!allowed || !contentVisible || !inSpace) throw new ActionError(NOT_FOUND);
  return shapeBlock(row, access);
}
