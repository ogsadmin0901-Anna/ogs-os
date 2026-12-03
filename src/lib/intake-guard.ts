import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { deliveryWriteBlocker, INTAKE_CONFLICT, type DeliveryPatch } from "@/lib/intake";

// Chặn ghi "giao hàng" (sprint / version / trạng thái) lên item chưa quyết định làm (intake khác ACCEPTED) — gọi từ
// src/actions/work-items.ts, sprints.ts, releases.ts SAU khi đã kiểm quyền. Luật thuần: deliveryWriteBlocker (@/lib/intake).
// Server-only, KHÔNG "use server" (export của file "use server" thành endpoint public).

/**
 * Các item `ids` (đã kiểm quyền) sắp nhận `patch`: item nào chưa ACCEPTED mà patch bị chặn → ActionError (câu của
 * deliveryWriteBlocker). Patch không đổi loại → chỉ cần xét 1 item chưa ACCEPTED bất kỳ.
 */
export async function assertInDelivery(ids: string[], patch: Omit<DeliveryPatch, "typeId">): Promise<void> {
  if (ids.length === 0) return;
  const pending = await db.workItem.findFirst({
    where: { id: { in: ids }, intake: { not: "ACCEPTED" } },
    select: { intake: true },
  });
  const blocker = pending ? deliveryWriteBlocker(pending, patch) : null;
  if (blocker) throw new ActionError(blocker);
}

/**
 * Câu UPDATE có điều kiện IN_DELIVERY không khớp dòng nào (item vừa bị "Đưa về Discovery" cùng lúc) → câu báo xung đột
 * thay vì lỗi Prisma P2025. Lỗi khác ném lại nguyên.
 */
export function rethrowIntakeConflict(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") throw new ActionError(INTAKE_CONFLICT);
  throw err;
}
