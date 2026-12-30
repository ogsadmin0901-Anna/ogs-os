import { unmatchedOf, type DashBankTxn } from "@/lib/finance/finance-dashboard-model";
import { normalizeUnlockReason } from "@/lib/finance/period-lock";
import { monthBounds } from "@/lib/finance/finance-filter-model";

// OGS-406 (FIN Studio V4 · Tab 7 P&L, sub-tab Khóa kỳ) — luật THUẦN của checklist trước khóa kỳ và luồng xin / duyệt mở lại kỳ (D3 = B).
// Đọc DB: period-close-queries.ts. Ghi: actions/finance-periods.ts. Test: period-close-model.test.ts.
//
// Trạng thái kỳ (spec mục 5): Đang mở → (Finance khóa) Đã khóa → (Finance xin mở + lý do) Chờ duyệt mở → CEO duyệt: Đang mở · CEO từ chối:
// Đã khóa. "Chờ duyệt mở" là trạng thái của YÊU CẦU — trong lúc chờ kỳ vẫn khóa (chứng từ trong kỳ vẫn bị chặn sửa).
// Checklist (Q3 PO 30/12): 3 dòng riêng — GD NH trong kỳ chưa khớp · Hóa đơn thiếu ngày ghi nhận (bị loại khỏi MỌI kỳ theo D1: trống cả
// Ngày ghi nhận lẫn Ngày hóa đơn — không thuộc tháng nào nên đếm chung) · Khoản chi trong kỳ chưa phân loại (chưa có Category). Còn mục tồn
// vẫn khóa được (chỉ cảnh báo), nhật ký LOCK ghi số mục còn tồn. Cột "Chứng từ chưa khớp" của bảng = chỉ số GD NH chưa khớp.

export const REOPEN_STATUSES = ["CHO_DUYET", "DA_DUYET", "TU_CHOI"] as const;
export type ReopenStatus = (typeof REOPEN_STATUSES)[number];
export const REOPEN_PENDING: ReopenStatus = "CHO_DUYET";

export const PERIOD_LOG_ACTIONS_V4 = ["LOCK", "UNLOCK", "REQUEST", "APPROVE", "REJECT"] as const;
export type PeriodLogActionV4 = (typeof PERIOD_LOG_ACTIONS_V4)[number];

// ---------- Checklist ----------

export const CHECKLIST_KEYS = ["unmatchedBank", "invoicesNoDate", "unclassifiedExpenses"] as const;
export type ChecklistKey = (typeof CHECKLIST_KEYS)[number];
export type PeriodChecklist = Record<ChecklistKey, number>;

export const EMPTY_CHECKLIST: PeriodChecklist = { unmatchedBank: 0, invoicesNoDate: 0, unclassifiedExpenses: 0 };

/** Số mục còn tồn = tổng bản ghi của 3 dòng checklist. */
export function openItemsOf(c: PeriodChecklist): number {
  return c.unmatchedBank + c.invoicesNoDate + c.unclassifiedExpenses;
}

/** Giao dịch NH theo tháng → số GD chưa khớp mỗi tháng (cùng luật "chưa khớp" với Tổng quan — unmatchedOf, lệch > 1₫). */
export function unmatchedByMonth(txns: readonly (DashBankTxn & { month: string })[]): Map<string, number> {
  const groups = new Map<string, DashBankTxn[]>();
  for (const t of txns) {
    const list = groups.get(t.month) ?? [];
    list.push(t);
    groups.set(t.month, list);
  }
  return new Map([...groups].map(([m, list]) => [m, unmatchedOf(list).count]));
}

/** Đếm theo tháng (vd khoản chi chưa phân loại): danh sách tháng của từng bản ghi → số bản ghi mỗi tháng. */
export function countByMonth(months: readonly string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of months) out.set(m, (out.get(m) ?? 0) + 1);
  return out;
}

/** Checklist của 1 tháng từ các bảng đếm. Hóa đơn thiếu ngày ghi nhận không thuộc tháng nào → cùng 1 số cho mọi tháng. */
export function checklistOf(month: string, unmatched: ReadonlyMap<string, number>, unclassified: ReadonlyMap<string, number>, invoicesNoDate: number): PeriodChecklist {
  return { unmatchedBank: unmatched.get(month) ?? 0, invoicesNoDate, unclassifiedExpenses: unclassified.get(month) ?? 0 };
}

/** Checklist của nhiều tháng (quý / năm của báo cáo) = cộng GD NH + khoản chi từng tháng; hóa đơn thiếu ngày tính 1 lần. */
export function sumChecklists(list: readonly PeriodChecklist[]): PeriodChecklist {
  if (list.length === 0) return { ...EMPTY_CHECKLIST };
  return {
    unmatchedBank: list.reduce((s, c) => s + c.unmatchedBank, 0),
    invoicesNoDate: list[0].invoicesNoDate,
    unclassifiedExpenses: list.reduce((s, c) => s + c.unclassifiedExpenses, 0),
  };
}

/** Lý do của dòng nhật ký LOCK: chi tiết từng mục còn tồn ("GD NH chưa khớp: 2 · …"); không còn mục nào → null. */
export function lockLogReason(c: PeriodChecklist, labels: Record<ChecklistKey, string>): string | null {
  if (openItemsOf(c) === 0) return null;
  return CHECKLIST_KEYS.filter((k) => c[k] > 0)
    .map((k) => `${labels[k]}: ${c[k]}`)
    .join(" · ");
}

// ---------- Trạng thái kỳ + nút ----------

export type PeriodState = "OPEN" | "LOCKED" | "PENDING";

export function periodStateOf(locked: boolean, hasPending: boolean): PeriodState {
  if (!locked) return "OPEN";
  return hasPending ? "PENDING" : "LOCKED";
}

export interface ReopenPending {
  id: string;
  requesterId: string | null;
  requesterName: string;
  reason: string;
  /** ISO. */
  requestedAt: string;
}

export interface ReopenDecision {
  status: Exclude<ReopenStatus, "CHO_DUYET">;
  approverName: string | null;
  /** ISO. */
  decidedAt: string | null;
  note: string | null;
}

export interface PeriodCloseViewer {
  userId: string;
  canManage: boolean;
  /** CEO duyệt mở kỳ (cùng cách xác định CEO như duyệt khoản chi OGS-403: task.approve_final + xem được Finance). */
  canApprove: boolean;
}

export interface PeriodRowAbilities {
  /** Nút "Rà checklist" (kỳ đang mở) — ai xem được Finance cũng xem; nút Khóa trong hộp chỉ khi lock = true. */
  checklist: boolean;
  lock: boolean;
  /** Kỳ đã khóa, chưa có yêu cầu chờ: finance.manage xin mở lại. */
  requestReopen: boolean;
  /** Có yêu cầu chờ: CEO (không phải người xin) duyệt / từ chối. */
  decide: boolean;
  /** Người xin đang chờ CEO (hiện "Đã gửi yêu cầu"). */
  waiting: boolean;
}

export function periodRowAbilities(state: PeriodState, pending: ReopenPending | null, viewer: PeriodCloseViewer): PeriodRowAbilities {
  const mine = !!pending && pending.requesterId === viewer.userId;
  return {
    checklist: state === "OPEN",
    lock: state === "OPEN" && viewer.canManage,
    requestReopen: state === "LOCKED" && viewer.canManage,
    decide: state === "PENDING" && viewer.canApprove && !mine,
    waiting: state === "PENDING" && mine,
  };
}

// ---------- Kiểm ở máy chủ (action gọi TRONG giao dịch, sau khi đã kiểm quyền) ----------

export type ReopenRequestProblem = "notLocked" | "pending" | null;

/** Gửi yêu cầu mở lại: kỳ phải đang khóa và chưa có yêu cầu chờ duyệt (không tạo trùng). */
export function reopenRequestProblem(locked: boolean, hasPending: boolean): ReopenRequestProblem {
  if (!locked) return "notLocked";
  return hasPending ? "pending" : null;
}

export type ReopenDecisionProblem = "processed" | "self" | null;

/** Duyệt / từ chối: yêu cầu phải còn Chờ duyệt (đã xử lý → báo lỗi, không đổi gì); người xin không tự duyệt. */
export function reopenDecisionProblem(req: { status: string; requesterId: string | null }, approverId: string): ReopenDecisionProblem {
  if (req.status !== REOPEN_PENDING) return "processed";
  return req.requesterId === approverId ? "self" : null;
}

/** Lý do xin mở lại: như lý do mở khóa cũ (bắt buộc, bỏ khoảng trắng 2 đầu, ≤ 1000 ký tự). */
export const normalizeReopenReason = normalizeUnlockReason;

/**
 * Ghi chú duyệt: bỏ khoảng trắng 2 đầu, ≤ 1000 ký tự. `required` (từ chối) → trống là lỗi (undefined). Duyệt: trống → null.
 * Trả undefined = không hợp lệ.
 */
export function normalizeDecisionNote(value: unknown, required: boolean): string | null | undefined {
  if (value === null || value === undefined || value === "") return required ? undefined : null;
  if (typeof value !== "string") return undefined;
  const v = value.trim();
  if (!v) return required ? undefined : null;
  return v.length <= 1000 ? v : undefined;
}

// ---------- Link "Xem" của từng dòng checklist ----------

/** Nơi xử lý từng mục: GD NH (tab Giao dịch NH, cột Matching Status) · Hóa đơn (tab Hóa đơn — hóa đơn trống ngày vẫn hiện) · Khoản chi. */
export function checklistHrefs(months: readonly string[]): Record<ChecklistKey, string> {
  const sorted = [...months].sort();
  const from = monthBounds(sorted[0]).from;
  const to = monthBounds(sorted[sorted.length - 1]).to;
  const range = `from=${from}&to=${to}`;
  return {
    unmatchedBank: `/finance?tab=bank&${range}`,
    invoicesNoDate: "/finance?tab=revenue&sub=invoices",
    unclassifiedExpenses: `/finance?tab=expense&sub=expenses&${range}`,
  };
}
