// Tab "AI-Powered Management" của Tổng quan CEO (OGS-192, /ceo?tab=ai) — luật THUẦN (không db): loại / mức / ngưỡng cảnh báo, bộ tính
// cảnh báo từ số liệu đã đọc, "Đã xem", số đếm, chữ của thẻ (câu mẫu cố định qua i18n — KHÔNG gọi AI). Test: ceo-alerts-model.test.ts.
//  - Cảnh báo KHÔNG lưu DB: tính lại mỗi lần mở tab. Chỉ lưu lần "Đã xem" (ceo_alert_views) và ngưỡng (ceo_alert_thresholds, 1 dòng).
//  - Gom theo Mockup V6.3 (Anna 23/12): mỗi loại cảnh báo 1 thẻ, mô tả liệt kê từng bản ghi; riêng trễ hạn 1 thẻ / người.
//  - Mức của 1 bản ghi theo tỷ số giá trị / ngưỡng: < 1,5 Thấp · 1,5 – < 2 Trung bình · ≥ 2 Cao. Mức của thẻ = mức cao nhất trong thẻ.
//  - "Đã xem": mỗi bản ghi trong thẻ ghi 1 dòng (loại, bản ghi gốc, mức lúc xem). Bản ghi coi là đã xem khi có dòng cùng (loại, loại bản
//    ghi, id) với mức lúc xem ≥ mức hiện tại. Thẻ ẩn khỏi danh sách mặc định khi MỌI bản ghi đã xem → mức tăng hoặc có bản ghi mới thì
//    thẻ hiện lại.
//  - Commerce (CIR, NMV giảm): OS chưa có số → "Chưa có nguồn" (null), không bao giờ hiện 0.
//  - OGS-243: nhóm theo 4 không gian của công ty — Tài chính (finance) · Khách hàng (commerce) · Nhân sự (people) · OS (project). Nhân sự
//    chưa có loại cảnh báo nào (chờ Anna duyệt — US riêng) → luôn "Chưa có nguồn". Khoá nhóm giữ nguyên (API /api/v1/ceo-alerts trả `group`).

import type { Translate } from "@/i18n/translate";
import { ActionError } from "@/lib/action-error";
import type { AppLocale } from "@/i18n/locale";
import { vnToday, VN_OFFSET_MS, type Ymd } from "@/lib/calendar-time";
import { daysOverdue } from "@/lib/finance/finance-formulas";
import { formatMoney } from "@/lib/locale-format";
import { monthBounds, monthInstantRange, monthOf, type YearMonth } from "@/lib/ceo/ceo-tasks-model";
import { allWorkHref, type AllWorkQuery } from "@/lib/all-work/all-work-model";
import { MY_WORK_APPROVALS_HREF } from "@/lib/my-work-sections-model";

// ---------- Loại / nhóm / mức ----------

export const CEO_ALERT_TYPES = ["APPROVAL_WAIT", "LATE_RATE", "INVOICE_OVERDUE", "BUDGET_BURN", "CIR", "NMV_DROP"] as const;
export type CeoAlertType = (typeof CEO_ALERT_TYPES)[number];
export const isCeoAlertType = (v: unknown): v is CeoAlertType => typeof v === "string" && (CEO_ALERT_TYPES as readonly string[]).includes(v);

/** Thứ tự tab lọc (OGS-243): Tất cả · Tài chính · Khách hàng · Nhân sự · OS. */
export const CEO_ALERT_GROUPS = ["finance", "commerce", "people", "project"] as const;
export type CeoAlertGroup = (typeof CEO_ALERT_GROUPS)[number];

/** Không gian của hộp Tạo việc ứng với nhóm cảnh báo (OGS-243: OS → OS, Tài chính → Tài chính, Khách hàng → Khách hàng, Nhân sự → Nhân sự). */
export const CEO_ALERT_GROUP_AREA: Readonly<Record<CeoAlertGroup, "FINANCE" | "CLIENTS" | "PEOPLE" | "INTERNAL">> = {
  finance: "FINANCE",
  commerce: "CLIENTS",
  people: "PEOPLE",
  project: "INTERNAL",
};

export const CEO_ALERT_GROUP_OF: Readonly<Record<CeoAlertType, CeoAlertGroup>> = {
  APPROVAL_WAIT: "project",
  LATE_RATE: "project",
  INVOICE_OVERDUE: "finance",
  BUDGET_BURN: "finance",
  CIR: "commerce",
  NMV_DROP: "commerce",
};

export const CEO_ALERT_SEVERITIES = ["LOW", "MEDIUM", "HIGH"] as const;
export type CeoAlertSeverity = (typeof CEO_ALERT_SEVERITIES)[number];
export const isCeoAlertSeverity = (v: unknown): v is CeoAlertSeverity =>
  typeof v === "string" && (CEO_ALERT_SEVERITIES as readonly string[]).includes(v);

/** Mốc mức (Anna giữ lựa chọn của PO — Q4): từ 1,5 lần ngưỡng là Trung bình, từ 2 lần là Cao. Hằng số trong code (spec mục 7). */
export const SEVERITY_MEDIUM_RATIO = 1.5;
export const SEVERITY_HIGH_RATIO = 2;

export const severityRank = (s: CeoAlertSeverity): number => CEO_ALERT_SEVERITIES.indexOf(s);

/** Mức theo tỷ số giá trị / ngưỡng. */
export function severityOfRatio(ratio: number): CeoAlertSeverity {
  if (ratio >= SEVERITY_HIGH_RATIO) return "HIGH";
  if (ratio >= SEVERITY_MEDIUM_RATIO) return "MEDIUM";
  return "LOW";
}

export function maxSeverity(list: readonly CeoAlertSeverity[]): CeoAlertSeverity {
  return list.reduce<CeoAlertSeverity>((m, s) => (severityRank(s) > severityRank(m) ? s : m), "LOW");
}

// ---------- Ngưỡng ----------

export interface CeoAlertThresholds {
  /** Số giờ một mục chờ CEO duyệt. */
  approvalWaitHours: number;
  /** Số ngày hóa đơn quá hạn thu. */
  invoiceOverdueDays: number;
  /** Ngưỡng CIR (%) — chưa có nguồn số, vẫn lưu để dùng khi có. */
  cirPercent: number;
  /** Tỷ lệ trễ hạn của 1 người (%). */
  lateRatePercent: number;
}

export const CEO_ALERT_THRESHOLD_KEYS = ["approvalWaitHours", "invoiceOverdueDays", "cirPercent", "lateRatePercent"] as const;
export type CeoAlertThresholdKey = (typeof CEO_ALERT_THRESHOLD_KEYS)[number];

/** Số mẫu Anna duyệt 21/12 (ngưỡng thật chốt sau chạy thử) — dùng khi bảng chưa có dòng. */
export const DEFAULT_CEO_ALERT_THRESHOLDS: Readonly<CeoAlertThresholds> = {
  approvalWaitHours: 24,
  invoiceOverdueDays: 15,
  cirPercent: 30,
  lateRatePercent: 30,
};

/** Trần an toàn của từng ô (1 năm giờ, 10 năm ngày, CIR 1000%, tỷ lệ trễ ≤ 100%). */
export const CEO_ALERT_THRESHOLD_MAX: Readonly<Record<CeoAlertThresholdKey, number>> = {
  approvalWaitHours: 8760,
  invoiceOverdueDays: 3650,
  cirPercent: 1000,
  lateRatePercent: 100,
};

/** Câu lỗi gốc (bản dịch: src/i18n/server-error-sources.ts). */
export const CEO_ALERT_MSG = {
  denied: "Bạn không có quyền xem Tổng quan CEO",
  thresholdInvalid: "Ngưỡng cảnh báo phải là số nguyên dương, tối đa {max}",
  alertGone: "Cảnh báo này không còn — tải lại trang",
  alertKeyInvalid: "Mã cảnh báo không hợp lệ",
} as const;

/** Lỗi nghiệp vụ có mã HTTP (API /api/v1/ceo-alerts/* trả đúng mã; server action hiện câu lỗi). */
export class CeoAlertError extends ActionError {
  constructor(
    message: string,
    readonly httpStatus: number,
  ) {
    super(message);
  }
}

export type ThresholdParse = { ok: true; value: CeoAlertThresholds } | { ok: false; field: CeoAlertThresholdKey; error: string };

/** Đọc 4 ngưỡng gửi lên (số hoặc chuỗi số). Mọi ô bắt buộc, số nguyên dương ≤ trần của ô. */
export function parseCeoAlertThresholds(raw: unknown): ThresholdParse {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out = {} as CeoAlertThresholds;
  for (const key of CEO_ALERT_THRESHOLD_KEYS) {
    const v = obj[key];
    const n = typeof v === "number" ? v : typeof v === "string" && /^\s*\d+\s*$/.test(v) ? Number(v) : NaN;
    const max = CEO_ALERT_THRESHOLD_MAX[key];
    if (!Number.isInteger(n) || n <= 0 || n > max) {
      return { ok: false, field: key, error: CEO_ALERT_MSG.thresholdInvalid.replace("{max}", String(max)) };
    }
    out[key] = n;
  }
  return { ok: true, value: out };
}

/** Dòng ngưỡng trong DB → ngưỡng dùng; chưa có dòng → số mặc định. */
export function thresholdsOf(row: Partial<CeoAlertThresholds> | null | undefined): CeoAlertThresholds {
  if (!row) return { ...DEFAULT_CEO_ALERT_THRESHOLDS };
  const out = { ...DEFAULT_CEO_ALERT_THRESHOLDS };
  for (const key of CEO_ALERT_THRESHOLD_KEYS) {
    const v = row[key];
    if (typeof v === "number" && Number.isInteger(v) && v > 0) out[key] = v;
  }
  return out;
}

// ---------- Số liệu đầu vào (server đọc DB rồi đưa vào) ----------

/** Loại mục chờ CEO duyệt (cùng loại của nút "Chờ tôi duyệt" — OGS-179). */
export type ApprovalWaitKind = "task" | "quote" | "annex" | "plan" | "budget";

export interface ApprovalWaitFact {
  kind: ApprovalWaitKind;
  /** Id gốc (không kèm tiền tố loại). */
  id: string;
  title: string;
  code: string | null;
  /** Lúc chuyển sang chờ CEO duyệt; null = không rõ (không tính). */
  submittedAt: Date | null;
  href: string | null;
  /** Người trình (gợi ý Người làm khi tạo việc từ cảnh báo — OGS-243); null = không rõ. */
  ownerId?: string | null;
}

export interface LatePersonFact {
  userId: string;
  name: string;
  /** Việc có hạn trong tháng (giờ VN) — cùng tập của tab Tasks Performance (OGS-191). */
  total: number;
  late: number;
  /** Việc còn mở (chưa Hoàn thành / Huỷ) người này đang giữ. */
  openCount: number;
}

export interface OverdueInvoiceFact {
  id: string;
  code: string;
  customerName: string | null;
  /** Hạn thanh toán; null = không có hạn (không tính). */
  dueYmd: Ymd | null;
  /** Còn phải thu (gồm VAT − đã về OGS). */
  outstanding: number;
  /** Người tạo hóa đơn (gợi ý Người làm — OGS-243). */
  ownerId?: string | null;
}

export interface BudgetBurnFact {
  id: string;
  /** Tên hiển thị (mã + tên dự án). */
  title: string;
  customerName: string | null;
  /** Kỳ "YYYY-MM". */
  period: YearMonth;
  amountLimit: number;
  /** Đã dùng = đã cam kết + đã chi. */
  spent: number;
  href: string | null;
  /** Người trình ngân sách (gợi ý Người làm — OGS-243). */
  ownerId?: string | null;
}

export interface CeoAlertFacts {
  /** null = người xem không có hàng chờ duyệt (chưa có nguồn). */
  approvals: readonly ApprovalWaitFact[] | null;
  latePeople: readonly LatePersonFact[] | null;
  invoices: readonly OverdueInvoiceFact[] | null;
  budgets: readonly BudgetBurnFact[] | null;
}

// ---------- Bản ghi + thẻ ----------

export type CeoAlertSourceType = ApprovalWaitKind | "invoice" | "user_month";

export interface CeoAlertRecord {
  sourceType: CeoAlertSourceType;
  sourceId: string;
  severity: CeoAlertSeverity;
}

interface ApprovalItemDetail {
  kind: ApprovalWaitKind;
  title: string;
  code: string | null;
  hours: number;
  href: string | null;
}
interface InvoiceDetail {
  id: string;
  code: string;
  customerName: string | null;
  days: number;
  outstanding: number;
}
interface BudgetDetail {
  title: string;
  customerName: string | null;
  spent: number;
  limit: number;
  usedPct: number;
  elapsedPct: number;
  daysLeft: number;
  overBy: number;
  href: string | null;
}

export type CeoAlertDetail =
  | { type: "APPROVAL_WAIT"; threshold: number; items: ApprovalItemDetail[] }
  | { type: "LATE_RATE"; threshold: number; month: YearMonth; userId: string; name: string; ratePct: number; late: number; total: number; openCount: number; highest: boolean }
  | { type: "INVOICE_OVERDUE"; threshold: number; items: InvoiceDetail[] }
  | { type: "BUDGET_BURN"; items: BudgetDetail[] };

export interface CeoAlert {
  /** Khoá thẻ, ổn định giữa các lần tính: loại (thẻ gom) hoặc "LATE_RATE:<userId>". */
  key: string;
  type: CeoAlertType;
  group: CeoAlertGroup;
  severity: CeoAlertSeverity;
  records: CeoAlertRecord[];
  /** Mở bản ghi gốc: 1 bản ghi → mở thẳng; nhiều → danh sách đã lọc. */
  href: string;
  detail: CeoAlertDetail;
  /**
   * Người làm gợi ý khi tạo việc từ thẻ (OGS-243): thẻ theo người → chính người đó; thẻ gom nhiều bản ghi → người tạo / người trình bản ghi
   * đứng đầu thẻ (bản ghi nặng nhất) có người; không có → null (để trống).
   */
  assigneeHint: string | null;
}

/** Người đầu tiên (theo thứ tự trong thẻ) có id. */
const firstOwner = (owners: readonly (string | null | undefined)[]): string | null => owners.find((o): o is string => !!o) ?? null;

/**
 * Danh sách chờ duyệt của cảnh báo «Chờ duyệt» (nhiều mục). OGS-380: hộp «Chờ CEO duyệt» đã bỏ → mở «Chờ tôi duyệt» (Hộp xử lý của trang
 * Công việc, lọc Chờ duyệt) — đúng việc của nút «Chờ tôi duyệt».
 */
export const CEO_APPROVALS_LIST_HREF = MY_WORK_APPROVALS_HREF;
/** Thẻ Ngân sách của tab Dòng tiền & Công nợ (danh sách ngân sách của tháng — OGS-190). */
export const CEO_BUDGETS_LIST_HREF = "/ceo?tab=cash&card=budget";
/** Mở 1 hóa đơn. */
export const invoiceAlertHref = (id: string): string => `/finance/invoices/${encodeURIComponent(id)}`;
/** Danh sách hóa đơn Quá hạn (tab Hóa đơn của /finance, From mở rộng để gồm hóa đơn cũ). */
export function overdueInvoicesHref(today: Ymd): string {
  const sp = new URLSearchParams({ tab: "revenue", sub: "invoices", status: "OVERDUE", from: "2000-01-01", to: today });
  return `/finance?${sp.toString()}`;
}
/** Danh sách việc của 1 người (màn Tất cả việc, mọi trạng thái trừ Huỷ). */
export function personTasksHref(userId: string): string {
  const status: AllWorkQuery["status"] = ["TODO", "IN_PROGRESS", "IN_REVIEW", "BLOCKED", "DONE"];
  return allWorkHref({ assignee: [userId], status });
}

const HOUR_MS = 60 * 60 * 1000;
const typeOrder = (t: CeoAlertType) => CEO_ALERT_TYPES.indexOf(t);
const groupOrder = (g: CeoAlertGroup) => CEO_ALERT_GROUPS.indexOf(g);

function approvalAlert(facts: readonly ApprovalWaitFact[], threshold: number, now: Date): CeoAlert | null {
  const items = facts
    .filter((f): f is ApprovalWaitFact & { submittedAt: Date } => !!f.submittedAt)
    .map((f) => ({ f, hours: (now.getTime() - f.submittedAt.getTime()) / HOUR_MS }))
    .filter((x) => x.hours > threshold)
    .sort((a, b) => b.hours - a.hours || a.f.title.localeCompare(b.f.title));
  if (items.length === 0) return null;
  const records = items.map(({ f, hours }) => ({ sourceType: f.kind, sourceId: f.id, severity: severityOfRatio(hours / threshold) }));
  return {
    key: "APPROVAL_WAIT",
    type: "APPROVAL_WAIT",
    group: "project",
    severity: maxSeverity(records.map((r) => r.severity)),
    records,
    href: items.length === 1 ? (items[0].f.href ?? CEO_APPROVALS_LIST_HREF) : CEO_APPROVALS_LIST_HREF,
    assigneeHint: firstOwner(items.map((x) => x.f.ownerId)),
    detail: {
      type: "APPROVAL_WAIT",
      threshold,
      items: items.map(({ f, hours }) => ({ kind: f.kind, title: f.title, code: f.code, hours: Math.floor(hours), href: f.href })),
    },
  };
}

/** Thẻ trễ hạn: 1 thẻ / người có ≥ 1 việc có hạn trong tháng và tỷ lệ trễ ≥ ngưỡng. */
function lateAlerts(people: readonly LatePersonFact[], threshold: number, month: YearMonth): CeoAlert[] {
  const rated = people.filter((p) => p.total > 0).map((p) => ({ p, rate: (p.late / p.total) * 100 }));
  const top = rated.reduce((m, x) => Math.max(m, x.rate), 0);
  return rated
    .filter((x) => x.rate >= threshold && x.p.late > 0)
    .sort((a, b) => b.rate - a.rate || a.p.name.localeCompare(b.p.name, "vi"))
    .map(({ p, rate }) => {
      const severity = severityOfRatio(rate / threshold);
      return {
        key: `LATE_RATE:${p.userId}`,
        type: "LATE_RATE" as const,
        group: "project" as const,
        severity,
        records: [{ sourceType: "user_month" as const, sourceId: `${p.userId}:${month}`, severity }],
        href: personTasksHref(p.userId),
        assigneeHint: p.userId,
        detail: {
          type: "LATE_RATE" as const,
          threshold,
          month,
          userId: p.userId,
          name: p.name,
          ratePct: Math.round(rate),
          late: p.late,
          total: p.total,
          openCount: p.openCount,
          highest: rate === top,
        },
      };
    });
}

const dbDay = (ymd: Ymd): Date => new Date(`${ymd}T00:00:00.000Z`);

function invoiceAlert(facts: readonly OverdueInvoiceFact[], threshold: number, today: Ymd): CeoAlert | null {
  const items = facts
    .filter((f): f is OverdueInvoiceFact & { dueYmd: Ymd } => !!f.dueYmd)
    .map((f) => ({ f, days: daysOverdue(dbDay(f.dueYmd), dbDay(today), f.outstanding) }))
    .filter((x) => x.days > threshold)
    .sort((a, b) => b.days - a.days || b.f.outstanding - a.f.outstanding || a.f.code.localeCompare(b.f.code));
  if (items.length === 0) return null;
  const records = items.map(({ f, days }) => ({ sourceType: "invoice" as const, sourceId: f.id, severity: severityOfRatio(days / threshold) }));
  return {
    key: "INVOICE_OVERDUE",
    type: "INVOICE_OVERDUE",
    group: "finance",
    severity: maxSeverity(records.map((r) => r.severity)),
    records,
    href: items.length === 1 ? invoiceAlertHref(items[0].f.id) : overdueInvoicesHref(today),
    assigneeHint: firstOwner(items.map((x) => x.f.ownerId)),
    detail: {
      type: "INVOICE_OVERDUE",
      threshold,
      items: items.map(({ f, days }) => ({ id: f.id, code: f.code, customerName: f.customerName, days, outstanding: f.outstanding })),
    },
  };
}

/** Phần thời gian đã qua của kỳ tháng (0–1) tại `now`. */
export function elapsedFractionOf(period: YearMonth, now: Date): number {
  const { start, end } = monthInstantRange(period);
  const span = end.getTime() - start.getTime();
  return Math.min(1, Math.max(0, (now.getTime() - start.getTime()) / span));
}

/**
 * Ngân sách chi nhanh hơn kế hoạch (giả định spec mục 12): % đã dùng > % thời gian đã qua của kỳ. Tỷ số mức = % đã dùng / % thời gian.
 * Chỉ ngân sách của kỳ đang chạy (kỳ = tháng hiện tại giờ VN). Dự báo vượt = đã dùng / phần thời gian − hạn mức.
 */
function budgetAlert(facts: readonly BudgetBurnFact[], now: Date): CeoAlert | null {
  const today = vnToday(now);
  const items = facts
    .filter((f) => f.period === monthOf(today) && f.amountLimit > 0 && f.spent > 0)
    .map((f) => {
      const elapsed = elapsedFractionOf(f.period, now);
      const used = f.spent / f.amountLimit;
      const ratio = elapsed > 0 ? used / elapsed : Number.POSITIVE_INFINITY;
      return { f, elapsed, used, ratio };
    })
    .filter((x) => x.used > x.elapsed)
    .sort((a, b) => b.ratio - a.ratio || a.f.title.localeCompare(b.f.title));
  if (items.length === 0) return null;
  const records = items.map(({ f, ratio }) => ({ sourceType: "budget" as const, sourceId: f.id, severity: severityOfRatio(ratio) }));
  const lastDay = monthBounds(monthOf(today)).to;
  const daysLeft = Math.max(0, Math.round((dbDay(lastDay).getTime() - dbDay(today).getTime()) / (24 * HOUR_MS)));
  return {
    key: "BUDGET_BURN",
    type: "BUDGET_BURN",
    group: "finance",
    severity: maxSeverity(records.map((r) => r.severity)),
    records,
    href: items.length === 1 ? (items[0].f.href ?? CEO_BUDGETS_LIST_HREF) : CEO_BUDGETS_LIST_HREF,
    assigneeHint: firstOwner(items.map((x) => x.f.ownerId)),
    detail: {
      type: "BUDGET_BURN",
      items: items.map(({ f, elapsed, used }) => ({
        title: f.title,
        customerName: f.customerName,
        spent: f.spent,
        limit: f.amountLimit,
        usedPct: Math.round(used * 100),
        elapsedPct: Math.round(elapsed * 100),
        daysLeft,
        // "khoảng" → làm tròn tới nghìn đồng (số không nhảy theo từng giây).
        overBy: elapsed > 0 ? Math.max(0, Math.round((f.spent / elapsed - f.amountLimit) / 1000) * 1000) : f.spent,
        href: f.href,
      })),
    },
  };
}

/** Bộ tính cảnh báo: số liệu + ngưỡng + giờ tính → các thẻ, xếp Cao trước, rồi theo nhóm / loại. Nguồn null → không có thẻ của nguồn đó. */
export function buildCeoAlerts(facts: CeoAlertFacts, thresholds: CeoAlertThresholds, now: Date): CeoAlert[] {
  const today = vnToday(now);
  const out: CeoAlert[] = [];
  const approval = facts.approvals ? approvalAlert(facts.approvals, thresholds.approvalWaitHours, now) : null;
  if (approval) out.push(approval);
  if (facts.latePeople) out.push(...lateAlerts(facts.latePeople, thresholds.lateRatePercent, monthOf(today)));
  const invoice = facts.invoices ? invoiceAlert(facts.invoices, thresholds.invoiceOverdueDays, today) : null;
  if (invoice) out.push(invoice);
  const budget = facts.budgets ? budgetAlert(facts.budgets, now) : null;
  if (budget) out.push(budget);
  return out.sort(
    (a, b) =>
      severityRank(b.severity) - severityRank(a.severity) ||
      groupOrder(a.group) - groupOrder(b.group) ||
      typeOrder(a.type) - typeOrder(b.type) ||
      a.key.localeCompare(b.key),
  );
}

// ---------- Nguồn từng nhóm ----------

/**
 * true = có nguồn số; false = "Chưa có nguồn". Khách hàng (commerce) chưa có NMV / CIR thực tế → luôn false (spec mục 7). Nhân sự (people)
 * chưa có loại cảnh báo nào (OGS-243 — chờ Anna duyệt) → luôn false.
 */
export type CeoAlertSources = Readonly<Record<CeoAlertGroup, boolean>>;

export function sourcesOf(facts: CeoAlertFacts): CeoAlertSources {
  return {
    finance: facts.invoices !== null || facts.budgets !== null,
    commerce: false,
    people: false,
    project: facts.approvals !== null || facts.latePeople !== null,
  };
}

// ---------- Đã xem ----------

export interface CeoAlertViewRow {
  alertType: string;
  sourceType: string;
  sourceId: string;
  severityAtView: string;
}

const viewKey = (type: string, sourceType: string, sourceId: string) => `${type}|${sourceType}|${sourceId}`;

/** Mức cao nhất từng xem cho mỗi (loại, loại bản ghi, id). Dòng sai loại / mức bị bỏ. */
function seenLevels(views: readonly CeoAlertViewRow[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const v of views) {
    if (!isCeoAlertType(v.alertType) || !isCeoAlertSeverity(v.severityAtView)) continue;
    const k = viewKey(v.alertType, v.sourceType, v.sourceId);
    map.set(k, Math.max(map.get(k) ?? -1, severityRank(v.severityAtView)));
  }
  return map;
}

/** Thẻ đã xem: mọi bản ghi trong thẻ đã có lần xem với mức ≥ mức hiện tại. */
export function isAlertSeen(alert: Pick<CeoAlert, "type" | "records">, views: readonly CeoAlertViewRow[]): boolean {
  const levels = seenLevels(views);
  return (
    alert.records.length > 0 &&
    alert.records.every((r) => (levels.get(viewKey(alert.type, r.sourceType, r.sourceId)) ?? -1) >= severityRank(r.severity))
  );
}

/** Dòng cần ghi khi bấm Đã xem 1 thẻ (mỗi bản ghi 1 dòng, mức lúc xem = mức hiện tại của bản ghi). */
export function viewRowsFor(alert: Pick<CeoAlert, "type" | "records">): CeoAlertViewRow[] {
  return alert.records.map((r) => ({ alertType: alert.type, sourceType: r.sourceType, sourceId: r.sourceId, severityAtView: r.severity }));
}

const ALERT_KEY_RE = /^(APPROVAL_WAIT|INVOICE_OVERDUE|BUDGET_BURN|CIR|NMV_DROP|LATE_RATE:[A-Za-z0-9_-]{1,40})$/;
export const isCeoAlertKey = (v: unknown): v is string => typeof v === "string" && ALERT_KEY_RE.test(v);

// ---------- Số đếm (tab lọc + 4 thẻ số) ----------

export interface CeoAlertCounts {
  all: number;
  high: number;
  /** null = nhóm chưa có nguồn ("Chưa có nguồn", không hiện 0). */
  byGroup: Record<CeoAlertGroup, number | null>;
}

/** Đếm trên các thẻ đang hiện (đã lọc Đã xem nếu không bật "Hiện cả cảnh báo đã xem"). */
export function countAlerts(alerts: readonly Pick<CeoAlert, "group" | "severity">[], sources: CeoAlertSources): CeoAlertCounts {
  const byGroup = Object.fromEntries(
    CEO_ALERT_GROUPS.map((g) => [g, sources[g] ? alerts.filter((a) => a.group === g).length : null]),
  ) as Record<CeoAlertGroup, number | null>;
  return { all: alerts.length, high: alerts.filter((a) => a.severity === "HIGH").length, byGroup };
}

// ---------- Chữ của thẻ (câu mẫu cố định — i18n vi / en) ----------

/** Số dòng bản ghi tối đa trong mô tả 1 thẻ (còn lại → "và n mục khác"). */
export const CEO_ALERT_LINES_MAX = 5;

export interface CeoAlertText {
  title: string;
  lines: string[];
  /** Dòng "AI đề xuất" — câu mẫu điền số, không gọi AI. */
  suggestion: string;
}

export interface CeoAlertTextOptions {
  t: Translate;
  locale: AppLocale;
  /** Có finance.view: hiện số tiền; không thì ẩn số tiền, vẫn hiện số ngày / %. */
  showMoney: boolean;
}

function capped(lines: string[], t: Translate): string[] {
  if (lines.length <= CEO_ALERT_LINES_MAX) return lines;
  return [...lines.slice(0, CEO_ALERT_LINES_MAX), t("text.more", { count: lines.length - CEO_ALERT_LINES_MAX })];
}

const monthLabel = (month: YearMonth) => `${month.slice(5, 7)}/${month.slice(0, 4)}`;

/** Tiêu đề, mô tả có số, dòng "AI đề xuất" của 1 thẻ. Khoá chữ: messages components.ceo.aiAlerts.text.*. */
export function alertText(alert: CeoAlert, { t, locale, showMoney }: CeoAlertTextOptions): CeoAlertText {
  const money = (n: number) => formatMoney(n, locale);
  const d = alert.detail;
  switch (d.type) {
    case "APPROVAL_WAIT": {
      const lines = d.items.map((i) =>
        t("text.approvalLine", { kind: t(`kind.${i.kind}`), title: i.code ? `${i.title} (${i.code})` : i.title, hours: i.hours }),
      );
      return {
        title: t("text.approvalTitle", { count: d.items.length, hours: d.threshold }),
        lines: capped(lines, t),
        suggestion: t("suggest.APPROVAL_WAIT", { count: d.items.length, hours: d.items[0].hours }),
      };
    }
    case "LATE_RATE":
      return {
        title: t("text.lateTitle", { name: d.name, pct: d.ratePct }),
        lines: [
          d.highest
            ? t("text.lateLineTop", { pct: d.ratePct, open: d.openCount })
            : t("text.lateLine", { pct: d.ratePct, open: d.openCount }),
          t("text.lateBasis", { late: d.late, total: d.total, month: monthLabel(d.month) }),
        ],
        suggestion: t("suggest.LATE_RATE", { name: d.name, open: d.openCount }),
      };
    case "INVOICE_OVERDUE": {
      const lines = d.items.map((i) => {
        const who = i.customerName ? `${i.customerName} · ${i.code}` : i.code;
        return showMoney
          ? t("text.invoiceLineMoney", { who, amount: money(i.outstanding), days: i.days })
          : t("text.invoiceLine", { who, days: i.days });
      });
      const total = d.items.reduce((s, i) => s + i.outstanding, 0);
      return {
        title: t("text.invoiceTitle", { count: d.items.length, days: d.threshold }),
        lines: capped(lines, t),
        suggestion: showMoney
          ? t("suggest.INVOICE_OVERDUE_MONEY", { days: d.items[0].days, total: money(total) })
          : t("suggest.INVOICE_OVERDUE", { days: d.items[0].days }),
      };
    }
    case "BUDGET_BURN": {
      const lines = d.items.map((i) => {
        const who = i.customerName ? `${i.title} · ${i.customerName}` : i.title;
        return showMoney
          ? t("text.budgetLineMoney", { who, spent: money(i.spent), limit: money(i.limit), days: i.daysLeft, over: money(i.overBy) })
          : t("text.budgetLine", { who, used: i.usedPct, elapsed: i.elapsedPct, days: i.daysLeft });
      });
      return {
        title: t("text.budgetTitle", { count: d.items.length }),
        lines: capped(lines, t),
        suggestion: t("suggest.BUDGET_BURN", { title: d.items[0].title }),
      };
    }
  }
}

// ---------- Tạo việc từ cảnh báo ----------

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface CeoAlertTaskDraft {
  title: string;
  /** HTML cho ô Mô tả (RichTextEditor). */
  description: string;
  /** Không gian chọn sẵn ở hộp Tạo việc (theo nhóm cảnh báo — OGS-243). */
  area: (typeof CEO_ALERT_GROUP_AREA)[CeoAlertGroup];
  /** Người làm gợi ý (null = để trống); hộp chỉ dùng khi người này có trong danh sách người làm của space. */
  assigneeId: string | null;
}

/**
 * Nội dung điền sẵn của form Tạo việc: tiêu đề = tiêu đề thẻ; mô tả = các dòng (bản KHÔNG có số tiền — việc có thể giao cho người không
 * có quyền Finance) + dòng đề xuất + link chữ "Mở bản ghi gốc" (OGS-243 — không hiện đường dẫn thô). Không gian theo nhóm cảnh báo, Người làm
 * gợi ý theo thẻ (CEO đổi được).
 */
export function alertTaskDraft(
  text: CeoAlertText,
  alert: Pick<CeoAlert, "href" | "group" | "assigneeHint">,
  t: Translate,
): CeoAlertTaskDraft {
  const lines = text.lines.map((l) => `<li>${escapeHtml(l)}</li>`).join("");
  return {
    title: text.title.slice(0, 250),
    description: [
      `<ul>${lines}</ul>`,
      `<p><strong>${escapeHtml(t("aiDeXuat"))}</strong> ${escapeHtml(text.suggestion)}</p>`,
      `<p><a href="${escapeHtml(alert.href)}">${escapeHtml(t("actions.open"))}</a></p>`,
    ].join(""),
    area: CEO_ALERT_GROUP_AREA[alert.group],
    assigneeId: alert.assigneeHint,
  };
}

// ---------- Giờ cập nhật ----------

/** "HH:mm" giờ VN của lần tính. */
export function vnClock(at: Date): string {
  const d = new Date(at.getTime() + VN_OFFSET_MS);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}
