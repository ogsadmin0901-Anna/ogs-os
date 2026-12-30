"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireFinanceManage, requireFinPeriodReopenApprover } from "@/lib/finance/finance-access";
import { FIN_MSG } from "@/lib/finance/finance-model";
import { isMonthKey, takePeriodLockExclusive } from "@/lib/finance/period-lock";
import { finMessages } from "@/lib/finance/pnl-i18n";
import { periodChecklists } from "@/lib/finance/period-close-queries";
import {
  EMPTY_CHECKLIST,
  lockLogReason,
  normalizeDecisionNote,
  normalizeReopenReason,
  openItemsOf,
  REOPEN_PENDING,
  reopenDecisionProblem,
  reopenRequestProblem,
} from "@/lib/finance/period-close-model";

// Khóa kỳ Finance theo tháng (OGS-69 FIN-02) — chốt = thêm dòng fin_period_lock, mở lại = xoá dòng. Lấy khoá riêng (period-lock.ts) để
// đợi các lệnh ghi Finance đang chạy xong trước khi đổi trạng thái kỳ. Mỗi bước ghi 1 dòng nhật ký fin_period_lock_log (chỉ thêm) TRONG
// cùng giao dịch (OGS-85).
// OGS-406 (D3 = B): BỎ đường tự mở trực tiếp. Luồng: Finance (finance.manage) khóa — có checklist, còn mục tồn vẫn khóa được, nhật ký ghi
// số mục tồn → Finance xin mở lại kèm lý do (kỳ vẫn khóa) → CEO (task.approve_final, không phải người xin) duyệt (kỳ mở) / từ chối (bắt buộc
// lý do, kỳ giữ khóa). Mỗi kỳ tối đa 1 yêu cầu Chờ duyệt (kiểm + unique riêng phần ở DB). Yêu cầu đã xử lý → báo lỗi, không đổi gì.

async function actorName(userId: string): Promise<string> {
  return (await db.user.findUnique({ where: { id: userId }, select: { name: true } }))?.name ?? "";
}

/** Nhãn checklist ghi vào nhật ký (dữ liệu lưu DB → tiếng Việt cố định, như lý do người nhập). */
const LOG_LABELS = finMessages("vi").checklist;

function revalidate() {
  revalidatePath("/finance", "layout");
}

/** Khóa kỳ — không cần duyệt. Checklist chỉ cảnh báo; số mục còn tồn (và chi tiết) ghi vào nhật ký. Trả số mục tồn. */
export async function lockFinPeriod(month: unknown): Promise<{ openItems: number }> {
  const { session } = await requireFinanceManage();
  if (!isMonthKey(month)) throw new ActionError(FIN_MSG.monthInvalid);
  const name = await actorName(session.user.id);
  const checklist = (await periodChecklists([month])).get(month) ?? EMPTY_CHECKLIST;
  const openItems = openItemsOf(checklist);
  await db.$transaction(async (tx) => {
    await takePeriodLockExclusive(tx);
    if (await tx.finPeriodLock.findUnique({ where: { month }, select: { id: true } })) throw new ActionError(FIN_MSG.alreadyLocked);
    await tx.finPeriodLock.create({ data: { month, lockedById: session.user.id, createdById: session.user.id } });
    await tx.finPeriodLockLog.create({
      data: { month, action: "LOCK", reason: lockLogReason(checklist, LOG_LABELS), openItems, actorId: session.user.id, actorName: name },
    });
  });
  revalidate();
  return { openItems };
}

/** Finance xin mở lại kỳ đã khóa — bắt buộc lý do. Kỳ vẫn khóa tới khi CEO duyệt. Đang có yêu cầu chờ → lỗi, không tạo trùng. */
export async function requestReopenFinPeriod(month: unknown, reason: unknown): Promise<void> {
  const { session } = await requireFinanceManage();
  if (!isMonthKey(month)) throw new ActionError(FIN_MSG.monthInvalid);
  const why = normalizeReopenReason(reason);
  if (!why) throw new ActionError(FIN_MSG.reopenReasonRequired);
  const name = await actorName(session.user.id);
  try {
    await db.$transaction(async (tx) => {
      await takePeriodLockExclusive(tx);
      const [lock, pending] = await Promise.all([
        tx.finPeriodLock.findUnique({ where: { month }, select: { id: true } }),
        tx.finPeriodReopenRequest.findFirst({ where: { month, status: REOPEN_PENDING }, select: { id: true } }),
      ]);
      const problem = reopenRequestProblem(!!lock, !!pending);
      if (problem === "notLocked") throw new ActionError(FIN_MSG.notLocked);
      if (problem === "pending") throw new ActionError(FIN_MSG.reopenPending);
      await tx.finPeriodReopenRequest.create({ data: { month, reason: why, requesterId: session.user.id, requesterName: name } });
      await tx.finPeriodLockLog.create({ data: { month, action: "REQUEST", reason: why, actorId: session.user.id, actorName: name } });
    });
  } catch (err) {
    // Hai người gửi cùng lúc: unique riêng phần "fin_period_reopen_request_pending_uq" chặn bản thứ 2.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new ActionError(FIN_MSG.reopenPending);
    throw err;
  }
  revalidate();
}

/** CEO duyệt yêu cầu mở lại → kỳ mở (xoá dòng khóa). Ghi chú duyệt không bắt buộc. */
export async function approveReopenFinPeriod(requestId: unknown, note: unknown): Promise<{ month: string }> {
  return decide(requestId, note, "DA_DUYET");
}

/** CEO từ chối yêu cầu mở lại → kỳ giữ khóa. Bắt buộc lý do từ chối (ghi chú duyệt). */
export async function rejectReopenFinPeriod(requestId: unknown, note: unknown): Promise<{ month: string }> {
  return decide(requestId, note, "TU_CHOI");
}

async function decide(requestId: unknown, note: unknown, status: "DA_DUYET" | "TU_CHOI"): Promise<{ month: string }> {
  const { session } = await requireFinPeriodReopenApprover();
  if (typeof requestId !== "string" || !requestId || requestId.length > 30) throw new ActionError(FIN_MSG.reopenNotFound);
  const reject = status === "TU_CHOI";
  const text = normalizeDecisionNote(note, reject);
  if (text === undefined) {
    throw new ActionError(reject && (note === null || note === undefined || (typeof note === "string" && !note.trim())) ? FIN_MSG.reopenRejectNoteRequired : FIN_MSG.reopenNoteTooLong);
  }
  const me = session.user.id;
  const name = await actorName(me);
  const month = await db.$transaction(async (tx) => {
    await takePeriodLockExclusive(tx);
    const req = await tx.finPeriodReopenRequest.findUnique({ where: { id: requestId }, select: { id: true, month: true, status: true, requesterId: true } });
    if (!req) throw new ActionError(FIN_MSG.reopenNotFound);
    const problem = reopenDecisionProblem(req, me);
    if (problem === "processed") throw new ActionError(FIN_MSG.reopenProcessed);
    if (problem === "self") throw new ActionError(FIN_MSG.reopenSelfApprove);
    // Chỉ đổi khi còn Chờ duyệt (2 CEO bấm cùng lúc → người sau nhận "đã được xử lý").
    const res = await tx.finPeriodReopenRequest.updateMany({
      where: { id: req.id, status: REOPEN_PENDING },
      data: { status, approverId: me, approverName: name, decidedAt: new Date(), decisionNote: text },
    });
    if (res.count === 0) throw new ActionError(FIN_MSG.reopenProcessed);
    if (!reject) await tx.finPeriodLock.deleteMany({ where: { month: req.month } });
    await tx.finPeriodLockLog.create({ data: { month: req.month, action: reject ? "REJECT" : "APPROVE", reason: text, actorId: me, actorName: name } });
    return req.month;
  });
  revalidate();
  return { month };
}
