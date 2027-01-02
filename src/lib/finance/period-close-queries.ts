import "server-only";
import { db } from "@/lib/db";
import { canApproveFinPeriodReopen, requireFinanceView } from "@/lib/finance/finance-access";
import type { PeriodLogRow } from "@/lib/finance/finance-model";
import { recentMonths } from "@/lib/finance/period-lock";
import {
  checklistOf,
  countsByMonth,
  periodRowAbilities,
  periodStateOf,
  REOPEN_PENDING,
  UNMATCHED_TOLERANCE_VND,
  type PeriodChecklist,
  type PeriodCloseViewer,
  type PeriodRowAbilities,
  type PeriodState,
  type ReopenDecision,
  type ReopenPending,
} from "@/lib/finance/period-close-model";

// OGS-406 — đọc dữ liệu sub-tab Khóa kỳ (tab P&L) + checklist trước khóa kỳ. Server-only. Luật thuần: period-close-model.ts.
//  - periodChecklists(months): KHÔNG tự kiểm quyền — người gọi (loader / action) đã kiểm trước. Dùng chung cho bảng Khóa kỳ, ô "Cần kiểm
//    trước khóa kỳ" của Báo cáo và action khóa kỳ (ghi số mục tồn vào nhật ký) → 3 chỗ luôn cùng số.
//  - loadPeriodCloseView: finance.view. Nhật ký chỉ cho finance.manage hoặc CEO duyệt mở kỳ.

const day = (ymdText: string) => new Date(`${ymdText}T00:00:00.000Z`);

function nextMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

/** Checklist từng tháng ("YYYY-MM") — GD NH chưa khớp, hóa đơn thiếu ngày ghi nhận (chung mọi tháng), khoản chi chưa phân loại. */
export async function periodChecklists(months: readonly string[]): Promise<Map<string, PeriodChecklist>> {
  if (months.length === 0) return new Map();
  const sorted = [...months].sort();
  const range = { gte: day(`${sorted[0]}-01`), lt: day(`${nextMonth(sorted[sorted.length - 1])}-01`) };
  // Đếm tổng hợp ở DB theo tháng (góp ý Review: không đọc từng GD / khoản chi). Tháng theo cột @db.Date (lịch VN, như monthKeyOf).
  const [bankRows, unclassifiedRows, invoicesNoDate] = await Promise.all([
    // GD NH chưa khớp: |Số tiền − Σ số đã khớp| > 1₫ — cùng luật unmatchedOf của Tổng quan (UNMATCHED_TOLERANCE_VND). OGS-451: chiều Ra
    // đã khớp đúng Money Out + Phí + VAT phí (giao dịch thẻ) cũng là đã khớp.
    db.$queryRaw<{ month: string; n: bigint }[]>`
      SELECT to_char(t."date", 'YYYY-MM') AS month, COUNT(*) AS n
      FROM "fin_bank_txn" t
      LEFT JOIN (SELECT "bank_txn_id", SUM("amount") AS matched FROM "fin_bank_match" GROUP BY "bank_txn_id") m ON m."bank_txn_id" = t."id"
      WHERE t."date" >= ${range.gte} AND t."date" < ${range.lt}
        AND ABS(t."amount" - COALESCE(m.matched, 0)) > ${UNMATCHED_TOLERANCE_VND}
        AND NOT (
          t."direction" <> 'IN' AND t."amount" > 0 AND COALESCE(t."fee", 0) + COALESCE(t."fee_vat", 0) > 0
          AND ABS(t."amount" + COALESCE(t."fee", 0) + COALESCE(t."fee_vat", 0) - COALESCE(m.matched, 0)) <= ${UNMATCHED_TOLERANCE_VND}
        )
      GROUP BY 1`,
    // "Chưa phân loại" = khoản chi chưa có Category (như lọc "Chưa phân loại" của tab Chi phí — OGS-203).
    db.$queryRaw<{ month: string; n: bigint }[]>`
      SELECT to_char(e."date", 'YYYY-MM') AS month, COUNT(*) AS n
      FROM "fin_expense" e
      WHERE e."date" >= ${range.gte} AND e."date" < ${range.lt} AND e."category_id" IS NULL
      GROUP BY 1`,
    // Bị loại khỏi MỌI kỳ theo D1 (revenueDateWhere): trống cả Ngày ghi nhận lẫn Ngày hóa đơn — chỉ hóa đơn loại Doanh thu (vào P&L).
    db.finInvoice.count({ where: { revenueRecognitionDate: null, issueDate: null, revenueType: "REVENUE" } }),
  ]);
  const unmatched = countsByMonth(bankRows);
  const noCategory = countsByMonth(unclassifiedRows);
  return new Map(months.map((m) => [m, checklistOf(m, unmatched, noCategory, invoicesNoDate)]));
}

export interface PeriodCloseRow {
  month: string;
  state: PeriodState;
  lockedAt: string | null;
  lockedByName: string | null;
  checklist: PeriodChecklist;
  pending: ReopenPending | null;
  /** Lần duyệt / từ chối gần nhất (cột Người duyệt khi không có yêu cầu chờ). */
  lastDecision: ReopenDecision | null;
  can: PeriodRowAbilities;
}

export interface PeriodCloseView {
  rows: PeriodCloseRow[];
  /** null = người xem không phải finance.manage / CEO duyệt → không thấy nhật ký. */
  logs: PeriodLogRow[] | null;
  viewer: Omit<PeriodCloseViewer, "userId">;
}

/** Sub-tab Khóa kỳ: 12 tháng gần nhất (mới nhất trước) + checklist + yêu cầu mở lại + nhật ký. */
export async function loadPeriodCloseView(now: Date = new Date()): Promise<PeriodCloseView> {
  const { session, viewer } = await requireFinanceView();
  const userId = session.user.id;
  const months = recentMonths(now, 12);
  const [canApprove, locks, requests, checklists] = await Promise.all([
    canApproveFinPeriodReopen(userId),
    db.finPeriodLock.findMany({ where: { month: { in: months } }, select: { month: true, lockedAt: true, lockedBy: { select: { name: true } } } }),
    db.finPeriodReopenRequest.findMany({
      where: { month: { in: months } },
      select: {
        id: true,
        month: true,
        reason: true,
        status: true,
        requesterId: true,
        requesterName: true,
        requester: { select: { name: true } },
        requestedAt: true,
        approverName: true,
        approver: { select: { name: true } },
        decidedAt: true,
        decisionNote: true,
      },
      orderBy: { requestedAt: "desc" },
    }),
    periodChecklists(months),
  ]);
  const me: PeriodCloseViewer = { userId, canManage: viewer.canManage, canApprove };
  const lockOf = new Map(locks.map((l) => [l.month, l]));
  const rows = months.map((month): PeriodCloseRow => {
    const lock = lockOf.get(month);
    const mine = requests.filter((r) => r.month === month);
    const p = mine.find((r) => r.status === REOPEN_PENDING);
    const d = mine.find((r) => r.status !== REOPEN_PENDING);
    const pending: ReopenPending | null = p
      ? { id: p.id, requesterId: p.requesterId, requesterName: p.requester?.name ?? (p.requesterName || "—"), reason: p.reason, requestedAt: p.requestedAt.toISOString() }
      : null;
    const lastDecision: ReopenDecision | null = d
      ? {
          status: d.status === "DA_DUYET" ? "DA_DUYET" : "TU_CHOI",
          approverName: d.approver?.name ?? d.approverName ?? null,
          decidedAt: d.decidedAt ? d.decidedAt.toISOString() : null,
          note: d.decisionNote,
        }
      : null;
    // Yêu cầu chờ chỉ có nghĩa khi kỳ còn khóa (luôn đúng vì kỳ chỉ mở qua duyệt; phòng dữ liệu lệch).
    const state = periodStateOf(!!lock, !!pending);
    return {
      month,
      state,
      lockedAt: lock ? lock.lockedAt.toISOString() : null,
      lockedByName: lock?.lockedBy?.name ?? null,
      checklist: checklists.get(month)!,
      pending: state === "PENDING" ? pending : null,
      lastDecision,
      can: periodRowAbilities(state, state === "PENDING" ? pending : null, me),
    };
  });
  const logs = viewer.canManage || canApprove ? await readPeriodLogs() : null;
  return { rows, logs, viewer: { canManage: viewer.canManage, canApprove } };
}

/** Nhật ký khóa / mở kỳ (mới nhất trước) — người gọi đã kiểm quyền. */
async function readPeriodLogs(limit = 200): Promise<PeriodLogRow[]> {
  const rows = await db.finPeriodLockLog.findMany({
    select: { id: true, month: true, action: true, reason: true, openItems: true, actorName: true, actor: { select: { name: true } }, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return rows.map((r) => ({
    id: r.id,
    month: r.month,
    action: r.action,
    reason: r.reason,
    openItems: r.openItems,
    actorName: r.actor?.name ?? (r.actorName || "—"),
    createdAt: r.createdAt.toISOString(),
  }));
}
