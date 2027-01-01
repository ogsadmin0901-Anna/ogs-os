import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { workDateOf, ymdOf } from "@/lib/attendance/attendance-model";
import { OT_MSG, OtError, otMsg, periodOfDate, roleApproveLevelOf } from "@/lib/attendance/ot-model";
import {
  CORRECTION_MSG,
  CORRECTION_PENDING,
  appliedNote,
  correctionActLevel,
  correctionStatusAfterApprove,
  isCorrectionStatus,
  parseCorrectionDecision,
  toEvidenceApi,
  validateCorrectionInput,
  vnClockOf,
  vnInstantOf,
  type ApprovalEventApi,
  type CorrectionApi,
  type CorrectionLevel,
} from "@/lib/attendance/attendance-correction-model";
import { vnDateLabel } from "@/lib/attendance/attendance-team-model";
import { directManagerOf, managerUserIdsOf, myReportsOf, userNamesOf } from "@/lib/attendance/attendance-people-server";
import { attachEvidence, EVIDENCE_SELECT } from "@/lib/attendance/attendance-evidence-server";
import { notifyPendingSteps, notifySubmitters } from "@/lib/attendance/attendance-notify";
import type { OtActor } from "@/lib/attendance/ot-server";

// Đề nghị chỉnh công (OGS-423) — phần máy chủ. Luật thuần: attendance-correction-model.ts. Mọi hàm nhận `actor` dựng từ phiên / token ở
// route (otActorOf) — KHÔNG nhận người dùng từ client.
//  - Gửi: chính mình, có hồ sơ + quản lý trực tiếp hợp lệ, ngày đã qua, kỳ chưa khoá, không trùng phiếu đang chờ cùng ngày, 1–5 file.
//  - Duyệt: cấp Manager = quản lý trực tiếp hợp lệ hiện tại của người gửi; cấp HR = vai Nhân sự / Tài chính & Nhân sự (như duyệt OT).
//    Nhân sự duyệt → ghi giờ đề nghị vào attendance_logs (tạo dòng nếu ngày đó chưa chấm). Mỗi lần chuyển trạng thái ghi 1 dòng lịch sử.

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

const bad = (message: string) => new OtError(400, "correction_invalid", message);

async function lockKey(tx: Tx, key: string) {
  await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${key}))`;
}

/** Kỳ của ngày công đã khoá (bản chốt chấm công) → không chỉnh nữa. */
async function assertPeriodOpen(client: Pick<typeof db, "attendancePeriod">, workDate: Date) {
  const period = periodOfDate(workDate);
  const found = await client.attendancePeriod.findFirst({ where: { period }, select: { id: true } });
  if (found) throw new OtError(409, "correction_period_locked", otMsg(CORRECTION_MSG.periodLocked, { period }));
}

const SELECT = {
  id: true,
  userId: true,
  workDate: true,
  proposedCheckIn: true,
  proposedCheckOut: true,
  originalCheckIn: true,
  originalCheckOut: true,
  reason: true,
  status: true,
  rejectReason: true,
  createdAt: true,
  user: { select: { name: true } },
  evidence: { select: EVIDENCE_SELECT, orderBy: { createdAt: "asc" } },
  events: { select: { action: true, level: true, actorId: true, note: true, createdAt: true }, orderBy: { createdAt: "asc" } },
} as const satisfies Prisma.AttendanceCorrectionSelect;

type Row = Prisma.AttendanceCorrectionGetPayload<{ select: typeof SELECT }>;

async function toApis(rows: readonly Row[]): Promise<CorrectionApi[]> {
  const names = await userNamesOf(rows.flatMap((r) => r.events.map((e) => e.actorId)));
  return rows.map((r) => ({
    id: r.id,
    work_date: ymdOf(r.workDate),
    user_name: r.user?.name ?? null,
    proposed_check_in: vnClockOf(r.proposedCheckIn) ?? "",
    proposed_check_out: vnClockOf(r.proposedCheckOut) ?? "",
    original_check_in: vnClockOf(r.originalCheckIn),
    original_check_out: vnClockOf(r.originalCheckOut),
    reason: r.reason,
    status: isCorrectionStatus(r.status) ? r.status : "pending_mgr",
    reject_reason: r.rejectReason,
    created_at: r.createdAt.toISOString(),
    evidence: r.evidence.map(toEvidenceApi),
    history: r.events.map(
      (e): ApprovalEventApi => ({ action: e.action, level: e.level, actor_name: names.get(e.actorId) ?? null, note: e.note, at: e.createdAt.toISOString() }),
    ),
  }));
}

// ---------- Gửi ----------

/** Gửi đề nghị chỉnh công của CHÍNH người gọi (AC4, AC5). Thiếu lý do / file / quản lý hợp lệ → chặn, không ghi gì. */
export async function submitCorrection(actor: OtActor, body: unknown, now: Date): Promise<CorrectionApi> {
  const parsed = validateCorrectionInput(body, ymdOf(workDateOf(now)));
  if (!parsed.ok) throw bad(parsed.message);
  const v = parsed.value;
  const mgr = await directManagerOf(actor.userId);
  if (!mgr.employeeId) throw new OtError(409, "correction_no_profile", CORRECTION_MSG.noProfile);
  if (!mgr.managerUserId) throw new OtError(409, "ot_no_manager", OT_MSG.noManager);
  const checkIn = vnInstantOf(v.ymd, v.checkInMin);
  const checkOut = vnInstantOf(v.ymd, v.checkOutMin);
  const id = await db.$transaction(async (tx) => {
    await lockKey(tx, `att-corr:${actor.userId}:${v.ymd}`);
    await assertPeriodOpen(tx, v.workDate);
    const dup = await tx.attendanceCorrection.findFirst({
      where: { userId: actor.userId, workDate: v.workDate, status: { in: [...CORRECTION_PENDING] } },
      select: { id: true },
    });
    if (dup) throw new OtError(409, "correction_duplicate", otMsg(CORRECTION_MSG.duplicatePending, { date: vnDateLabel(v.ymd) }));
    const log = await tx.attendanceLog.findUnique({
      where: { userId_workDate: { userId: actor.userId, workDate: v.workDate } },
      select: { checkInAt: true, checkOutAt: true },
    });
    const row = await tx.attendanceCorrection.create({
      data: {
        userId: actor.userId,
        workDate: v.workDate,
        proposedCheckIn: checkIn,
        proposedCheckOut: checkOut,
        originalCheckIn: log?.checkInAt ?? null,
        originalCheckOut: log?.checkOutAt ?? null,
        reason: v.reason,
        status: "pending_mgr",
      },
      select: { id: true },
    });
    await attachEvidence(tx, actor.userId, v.evidenceKeys, { correctionId: row.id });
    await tx.attendanceCorrectionEvent.create({
      data: { correctionId: row.id, actorId: actor.userId, action: "submitted", level: null, fromStatus: null, toStatus: "pending_mgr", note: v.reason },
    });
    return row.id;
  });
  await notifyPendingSteps([{ kind: "correction", level: "mgr", submitterId: actor.userId, managerUserId: mgr.managerUserId, title: vnDateLabel(v.ymd) }], actor.userId);
  const [api] = await toApis([await db.attendanceCorrection.findUniqueOrThrow({ where: { id }, select: SELECT })]);
  return api;
}

/** Đề nghị của chính người gọi, mới nhất trước (tối đa 200). */
export async function listMyCorrections(actor: OtActor): Promise<CorrectionApi[]> {
  const rows = await db.attendanceCorrection.findMany({ where: { userId: actor.userId }, orderBy: [{ workDate: "desc" }, { createdAt: "desc" }], select: SELECT, take: 200 });
  return toApis(rows);
}

// ---------- Duyệt ----------

/**
 * Đề nghị đang chờ ĐÚNG người gọi: Chờ Manager của người mình là quản lý trực tiếp hợp lệ + Chờ HR nếu có cấp Nhân sự theo vai. Không có
 * đề nghị của chính mình. Người không có cấp nào → danh sách rỗng kèm levels [] (màn Duyệt OT ẩn khối).
 */
export async function listPendingCorrections(actor: OtActor): Promise<{ levels: CorrectionLevel[]; items: CorrectionApi[] }> {
  const isHr = roleApproveLevelOf(actor) === "hr";
  const reports = await myReportsOf(actor.userId);
  const levels: CorrectionLevel[] = [...(reports.employeeIds.length ? (["mgr"] as const) : []), ...(isHr ? (["hr"] as const) : [])];
  const or: Prisma.AttendanceCorrectionWhereInput[] = [];
  if (reports.userIds.length) or.push({ status: "pending_mgr", userId: { in: reports.userIds } });
  if (isHr) or.push({ status: "pending_hr" });
  if (or.length === 0) return { levels, items: [] };
  const rows = await db.attendanceCorrection.findMany({
    where: { OR: or, userId: { not: actor.userId } },
    orderBy: [{ workDate: "asc" }, { createdAt: "asc" }],
    select: SELECT,
    take: 300,
  });
  return { levels, items: await toApis(rows) };
}

/**
 * Duyệt / từ chối 1 đề nghị (AC5). Từ chối phải có lý do. Cấp Manager duyệt → Chờ HR (báo Nhân sự); Nhân sự duyệt → Đã duyệt + ghi giờ đề
 * nghị vào attendance_logs (giờ trước khi cập nhật ghi vào lịch sử; giờ gốc lúc gửi vẫn ở phiếu). Người gửi không tự duyệt.
 */
export async function decideCorrection(actor: OtActor, id: string, body: unknown): Promise<CorrectionApi> {
  const parsed = parseCorrectionDecision(body);
  if (!parsed.ok) throw bad(parsed.message);
  const { decision, reason } = parsed.value;
  if (typeof id !== "string" || !id || id.length > 40) throw new OtError(404, "correction_not_found", CORRECTION_MSG.notFound);
  const isHr = roleApproveLevelOf(actor) === "hr";
  const pre = await db.attendanceCorrection.findUnique({ where: { id }, select: { userId: true, workDate: true } });
  if (!pre) throw new OtError(404, "correction_not_found", CORRECTION_MSG.notFound);
  const managerUserId = (await managerUserIdsOf([pre.userId])).get(pre.userId) ?? null;
  const result = await db.$transaction(async (tx) => {
    await lockKey(tx, `att-corr:${pre.userId}:${ymdOf(pre.workDate)}`);
    const row = await tx.attendanceCorrection.findUnique({
      where: { id },
      select: { status: true, userId: true, workDate: true, proposedCheckIn: true, proposedCheckOut: true },
    });
    if (!row) throw new OtError(404, "correction_not_found", CORRECTION_MSG.notFound);
    if (row.userId === actor.userId) throw new OtError(403, "correction_own", CORRECTION_MSG.own);
    const level = correctionActLevel({ status: row.status, userId: row.userId, managerUserId }, { userId: actor.userId, isHr });
    if (!level) {
      if (!(CORRECTION_PENDING as readonly string[]).includes(row.status)) throw new OtError(409, "correction_changed", CORRECTION_MSG.changed);
      throw new OtError(403, "correction_wrong_level", CORRECTION_MSG.wrongLevel);
    }
    const next = decision === "approved" ? correctionStatusAfterApprove(level) : "rejected";
    const stamp = new Date();
    const { count } = await tx.attendanceCorrection.updateMany({
      where: { id, status: row.status },
      data: {
        status: next,
        ...(level === "mgr" ? { mgrApproverId: actor.userId, mgrDecidedAt: stamp } : { hrApproverId: actor.userId, hrDecidedAt: stamp }),
        ...(decision === "rejected" ? { rejectReason: reason } : {}),
      },
    });
    if (count !== 1) throw new OtError(409, "correction_changed", CORRECTION_MSG.changed);
    let note = reason;
    if (next === "approved") {
      await assertPeriodOpen(tx, row.workDate);
      const key = { userId_workDate: { userId: row.userId, workDate: row.workDate } };
      const before = await tx.attendanceLog.findUnique({ where: key, select: { checkInAt: true, checkOutAt: true } });
      await tx.attendanceLog.upsert({
        where: key,
        create: { userId: row.userId, workDate: row.workDate, checkInAt: row.proposedCheckIn, checkOutAt: row.proposedCheckOut },
        update: { checkInAt: row.proposedCheckIn, checkOutAt: row.proposedCheckOut },
      });
      note = appliedNote({ in: before?.checkInAt ?? null, out: before?.checkOutAt ?? null }, { in: row.proposedCheckIn, out: row.proposedCheckOut });
    }
    await tx.attendanceCorrectionEvent.create({
      data: { correctionId: id, actorId: actor.userId, action: decision, level, fromStatus: row.status, toStatus: next, note },
    });
    return { next, userId: row.userId, ymd: ymdOf(row.workDate) };
  });
  const title = vnDateLabel(result.ymd);
  if (result.next === "pending_hr") {
    await notifyPendingSteps([{ kind: "correction", level: "hr", submitterId: result.userId, managerUserId, title }], actor.userId);
  } else {
    await notifySubmitters([{ kind: "correction", submitterId: result.userId, title, outcome: result.next === "approved" ? "approved" : "rejected", reason }], actor.userId);
  }
  const [api] = await toApis([await db.attendanceCorrection.findUniqueOrThrow({ where: { id }, select: SELECT })]);
  return api;
}

/** Có ít nhất 1 cấp duyệt chỉnh công (quản lý trực tiếp của ai đó / Nhân sự) — để trang biết có hiện khối không. */
export async function canApproveCorrections(actor: OtActor): Promise<boolean> {
  if (roleApproveLevelOf(actor) === "hr") return true;
  return (await myReportsOf(actor.userId)).employeeIds.length > 0;
}
