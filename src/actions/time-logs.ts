"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertCanEditWorkItem, assertId, assertWorkItemAccess, isId, readableWorkItemWhere } from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";

// Time log của work item (docs/AUTHZ.md): xem = xem được item; ghi giờ = quyền SỬA item (userId luôn là người gọi);
// xoá = người ghi (khi còn xem được item); time log của người khác = quyền "issue.delete" ("Xoá việc của người khác")
// của space, kể cả trên việc của mình (ADMIN luôn được).

const TIME_LOG_NOT_FOUND = "Time log không tồn tại hoặc đã bị xoá";
const TIME_LOG_DELETE_DENIED =
  "Chỉ người ghi hoặc người có quyền “Xoá việc của người khác” trong space được xoá time log này";
const MAX_HOURS_PER_LOG = 24;
const DAY_MS = 24 * 60 * 60 * 1000;
/** loggedAt hợp lệ: không cũ hơn 1 năm, không quá 1 ngày trong tương lai (lệch múi giờ). */
const LOGGED_AT_MAX_PAST_MS = 366 * DAY_MS;
const LOGGED_AT_MAX_FUTURE_MS = DAY_MS;

const logTimeSchema = z.strictObject({
  workItemId: z.string(),
  hours: z
    .number()
    .positive("Số giờ phải lớn hơn 0")
    .max(MAX_HOURS_PER_LOG, `Tối đa ${MAX_HOURS_PER_LOG} giờ mỗi lần ghi`),
  description: z.string().trim().max(500, "Mô tả tối đa 500 ký tự").optional(),
  loggedAt: z.string().max(40).optional(),
});

/** loggedAt từ client (chuỗi ngày ISO) → Date trong khoảng hợp lệ; không gửi → bây giờ. */
function parseLoggedAt(raw: string | undefined): Date {
  const now = Date.now();
  if (!raw) return new Date(now);
  const at = new Date(raw);
  const t = at.getTime();
  if (Number.isNaN(t) || t < now - LOGGED_AT_MAX_PAST_MS || t > now + LOGGED_AT_MAX_FUTURE_MS) {
    throw new ActionError("Ngày ghi giờ không hợp lệ");
  }
  return at;
}

/** Id của item nếu người gọi xem được, ngược lại null (đọc: trả rỗng thay vì báo lỗi). */
async function visibleWorkItemId(session: AuthSession, workItemId: unknown): Promise<string | null> {
  if (!isId(workItemId)) return null;
  const item = await db.workItem.findFirst({
    where: { AND: [{ id: workItemId }, readableWorkItemWhere(session)] },
    select: { id: true },
  });
  return item?.id ?? null;
}

export async function getTimeLogs(workItemId: string) {
  const session = await requireAuth();
  const id = await visibleWorkItemId(session, workItemId);
  if (!id) return [];
  return db.timeLog.findMany({
    where: { workItemId: id },
    include: { user: { select: { id: true, name: true } } },
    orderBy: { loggedAt: "desc" },
  });
}

export async function logTime(data: { workItemId: string; hours: number; description?: string; loggedAt?: string }) {
  const session = await requireAuth();
  const input = parseInput(logTimeSchema, data);
  const item = await assertWorkItemAccess(session, input.workItemId, "edit");
  const log = await db.timeLog.create({
    data: {
      workItemId: item.id,
      hours: input.hours,
      description: input.description || null,
      loggedAt: parseLoggedAt(input.loggedAt),
      userId: session.user.id,
    },
  });
  revalidatePath("/spaces");
  return log;
}

export async function deleteTimeLog(id: string) {
  const session = await requireAuth();
  const logId = assertId(id, "Mã time log");
  const log = await db.timeLog.findUnique({ where: { id: logId }, select: { id: true, userId: true, workItemId: true } });
  if (!log) throw new ActionError(TIME_LOG_NOT_FOUND);
  const item = await assertWorkItemAccess(session, log.workItemId, "read");
  if (log.userId !== session.user.id) {
    // Time log của NGƯỜI KHÁC: chỉ quyền "của người khác" — kể cả trên việc của mình ({ spaceId } không kèm cột chủ).
    await assertCanEditWorkItem(session, { spaceId: item.spaceId }, "issue.delete").catch((err: unknown) => {
      if (err instanceof ActionError) throw new ActionError(TIME_LOG_DELETE_DENIED);
      throw err;
    });
  }
  await db.timeLog.delete({ where: { id: log.id } });
  revalidatePath("/spaces");
}

export async function getTotalTimeLogged(workItemId: string) {
  const session = await requireAuth();
  const id = await visibleWorkItemId(session, workItemId);
  if (!id) return 0;
  const result = await db.timeLog.aggregate({ where: { workItemId: id }, _sum: { hours: true } });
  return result._sum.hours ?? 0;
}
