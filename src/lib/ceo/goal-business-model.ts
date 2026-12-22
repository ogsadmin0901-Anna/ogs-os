// Tab "Mục tiêu kinh doanh" của Tổng quan CEO (OGS-78, spec 03.2) — luật THUẦN (không db): kết quả theo nguồn, chênh lệch, % đạt,
// Đạt / Chưa đạt, 6 tab của /ceo, sắp Việc cần quyết, kiểm dữ liệu nhập ở form Goals, định dạng số.
// Dùng chung loader máy chủ (goal-business-queries.ts), server action (actions/goal-business.ts, actions/goals.ts), giao diện và test.
// Test: goal-business-model.test.ts.

import { z } from "zod";
import { isYmd, vnYmd, type Ymd } from "@/lib/calendar-time";
import { countsAsRevenue } from "@/lib/finance/finance-catalog";
import { formatVnd } from "@/lib/finance/finance-format";
import { vnTimeString } from "@/lib/vn-time";
import type { BizLocale, BizMessages } from "@/lib/ceo/goal-business-i18n";

// ---------- Danh mục ----------

export const BIZ_UNITS = ["VND", "PERCENT", "NUMBER"] as const;
export type BizUnit = (typeof BIZ_UNITS)[number];
export const BIZ_DIRECTIONS = ["HIGHER_BETTER", "LOWER_BETTER"] as const;
export type BizDirection = (typeof BIZ_DIRECTIONS)[number];
/** OGS-188: thêm Tỷ lệ chi phí nhân sự / Tỷ lệ lợi nhuận (chưa có công thức, như Tỷ lệ chi phí bán hàng). */
export const BIZ_SOURCES = [
  "NONE",
  "FINANCE_REVENUE",
  "NMV_DIRECT",
  "NMV_PMAX",
  "SELLING_COST_RATIO",
  "STAFF_COST_RATIO",
  "PROFIT_RATIO",
] as const;
export type BizSource = (typeof BIZ_SOURCES)[number];
export const DECISION_STATUSES = ["OPEN", "DECIDED", "CANCELLED"] as const;
export type DecisionStatus = (typeof DECISION_STATUSES)[number];

/**
 * 6 tab của trang /ceo theo Mockup V6.3 (OGS-188), đúng thứ tự: Mục tiêu kinh doanh (mặc định) · Điều hành · Client Overview ·
 * Tasks Performance · AI-Powered Management · Chấm công & OT. ?tab= lạ / thiếu → goals.
 */
export const CEO_TABS = ["goals", "ops", "clients", "tasks", "ai", "attendance"] as const;
export type CeoTab = (typeof CEO_TABS)[number];
/** Tab chưa làm (hiện "Đang xây dựng") — làm ở V6.3 CEO 02–05. */
export const CEO_TABS_UNDER_CONSTRUCTION: ReadonlySet<CeoTab> = new Set(["clients", "tasks", "ai", "attendance"]);
/** Tham số lọc của tab Điều hành (kỳ / Team / Khách) — link cũ trước OGS-188 chỉ có các tham số này, không có `tab`. */
const CEO_OPS_FILTER_KEYS = ["from", "to", "team", "customer"] as const;
/**
 * Đọc tab từ URL. `params` = toàn bộ query (tuỳ chọn): thiếu `tab` mà có tham số lọc của Điều hành (from / to / team / customer)
 * → "ops", để bookmark / link cũ `/ceo?from=…&to=…&team=…` vẫn mở đúng tab Điều hành (AC8). /ceo trống và ?tab= lạ → goals.
 */
export const parseCeoTab = (value: unknown, params?: Readonly<Record<string, unknown>>): CeoTab => {
  const v = Array.isArray(value) ? value[0] : value;
  if ((CEO_TABS as readonly unknown[]).includes(v)) return v as CeoTab;
  const hasTab = v !== undefined && v !== null && v !== "";
  if (!hasTab && params && CEO_OPS_FILTER_KEYS.some((k) => hasParam(params[k]))) return "ops";
  return "goals";
};
const hasParam = (raw: unknown): boolean => {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return typeof v === "string" && v.trim() !== "";
};
/** Link tab: goals = "/ceo" (mặc định — /ceo?tab=goals cũ vẫn chạy), còn lại "/ceo?tab=<key>". */
export const ceoTabHref = (tab: CeoTab): string => (tab === "goals" ? "/ceo" : `/ceo?tab=${tab}`);

/** Mức cần đạt tối đa (|x| ≤ 10^15, khớp Finance MAX_MONEY). */
export const BIZ_TARGET_MAX = 1_000_000_000_000_000;
/** Số dự án tối đa 1 lần lưu. */
export const BIZ_PROJECTS_MAX = 50;

// ---------- Kết quả theo nguồn ----------

/** Kết quả của 1 mục tiêu: có số, hoặc "Chưa có" kèm lý do (không bao giờ là 0 giả). */
export type BizOutcome = { kind: "value"; value: number } | { kind: "missing"; reason: "none" | "nmv" | "formula" };

/**
 * Kết quả theo nguồn (spec mục 6). `revenue` = tổng hóa đơn trước VAT trong kỳ đo (đã tính ở máy chủ), null khi không tính được
 * (thiếu kỳ đo). Kỳ không có hóa đơn → revenue = 0 → kết quả 0 (khác "Chưa có").
 */
export function outcomeOf(source: BizSource, revenue: number | null): BizOutcome {
  switch (source) {
    case "FINANCE_REVENUE":
      return revenue === null ? { kind: "missing", reason: "none" } : { kind: "value", value: revenue };
    case "NMV_DIRECT":
    case "NMV_PMAX":
      return { kind: "missing", reason: "nmv" };
    case "SELLING_COST_RATIO":
    case "STAFF_COST_RATIO":
    case "PROFIT_RATIO":
      return { kind: "missing", reason: "formula" };
    default:
      return { kind: "missing", reason: "none" };
  }
}

/** Làm tròn 1 chữ số thập phân. */
export function round1(x: number): number {
  return Math.round((x + Math.sign(x) * Number.EPSILON) * 10) / 10;
}

export interface Attainment {
  /** Kết quả − mức cần đạt. */
  diff: number;
  /** % đạt (1 chữ số lẻ); null = hiện "—" (mức cần đạt = 0 khi càng cao càng tốt). */
  pct: number | null;
  achieved: boolean;
}

/**
 * Chênh lệch, % đạt, Đạt (spec mục 6). Chỉ gọi khi CÓ kết quả và mức cần đạt.
 *  - Càng cao càng tốt: % = kết quả / mức × 100 (mức = 0 → "—"); Đạt khi kết quả ≥ mức.
 *  - Càng thấp càng tốt: % = mức / kết quả × 100 (kết quả = 0 → 100%); Đạt khi kết quả ≤ mức.
 */
export function attainmentOf(result: number, target: number, direction: BizDirection): Attainment {
  const diff = result - target;
  if (direction === "LOWER_BETTER") {
    return { diff, pct: result === 0 ? 100 : round1((target / result) * 100), achieved: result <= target };
  }
  return { diff, pct: target === 0 ? null : round1((result / target) * 100), achieved: result >= target };
}

/** Kết quả + mức → chỉ số đạt; thiếu một trong hai → null (không hiện chênh lệch / %, không tính là đạt). */
export function attainmentFor(outcome: BizOutcome, target: number | null, direction: BizDirection): Attainment | null {
  if (outcome.kind !== "value" || target === null) return null;
  return attainmentOf(outcome.value, target, direction);
}

// ---------- Doanh thu từ Finance ----------

export interface RevenueInvoice {
  /** Ngày hóa đơn "YYYY-MM-DD" (cột @db.Date — đã là ngày lịch VN); null = chưa có ngày → không tính. */
  issueDate: Ymd | null;
  amountExVat: number;
  /** OGS-182: Loại doanh thu — chỉ "REVENUE" được cộng; Đặt cọc / Thu hộ (TK 3388) không tính vào KPI. */
  revenueType: string;
}

/**
 * Tổng tiền hóa đơn loại Doanh thu, trước VAT, có ngày hóa đơn trong [start, end] (gồm 2 đầu). Đặt cọc / Thu hộ không cộng (OGS-182).
 * Hóa đơn hiện không có trạng thái hủy.
 */
export function sumRevenue(invoices: readonly RevenueInvoice[], start: Ymd, end: Ymd): number {
  let total = 0;
  for (const inv of invoices) {
    if (!countsAsRevenue(inv.revenueType)) continue;
    if (inv.issueDate && inv.issueDate >= start && inv.issueDate <= end) total += inv.amountExVat;
  }
  return total;
}

/** Khoảng ngày bao mọi kỳ đo (để đọc hóa đơn 1 lần); không có kỳ nào → null. */
export function coveringRange(periods: readonly { periodStart: Ymd | null; periodEnd: Ymd | null }[]): { from: Ymd; to: Ymd } | null {
  let from: Ymd | null = null;
  let to: Ymd | null = null;
  for (const p of periods) {
    if (!p.periodStart || !p.periodEnd) continue;
    if (from === null || p.periodStart < from) from = p.periodStart;
    if (to === null || p.periodEnd > to) to = p.periodEnd;
  }
  return from && to ? { from, to } : null;
}

// Thẻ năm 2027 của tab (OGS-188): src/lib/ceo/ceo-goal-cards-model.ts (pickYearGoal thay pickCardGoal "kỳ chứa hôm nay").

// ---------- Việc cần quyết ----------

export interface DecisionSortable {
  dueDate: Ymd | null;
  createdAt: Date;
}

/** Sắp theo hạn (sớm trước, không hạn xếp cuối), cùng hạn → tạo trước đứng trước. Không đổi mảng gốc. */
export function sortDecisions<T extends DecisionSortable>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => {
    if (a.dueDate !== b.dueDate) {
      if (a.dueDate === null) return 1;
      if (b.dueDate === null) return -1;
      return a.dueDate < b.dueDate ? -1 : 1;
    }
    return a.createdAt.getTime() - b.createdAt.getTime();
  });
}

/** Quá hạn: hạn trước hôm nay (giờ VN). */
export const isOverdue = (due: Ymd | null, today: Ymd): boolean => due !== null && due < today;

// ---------- Quyền xem số tiền ----------

/** Số của mục tiêu VND chỉ hiện khi có finance.view (spec mục 8) — áp cả kết quả, mức cần đạt, chênh lệch. */
export const amountHidden = (unit: BizUnit | null, canViewMoney: boolean): boolean => unit === "VND" && !canViewMoney;

// ---------- Kiểm dữ liệu nhập (form Goals) ----------

const ymdField = z.string().refine(isYmd);

/** Dữ liệu từ form. `targetValue` undefined = giữ mức đang lưu (vd người không có finance.view sửa mục tiêu VND). */
export const bizInputSchema = z.strictObject({
  isBusiness: z.boolean(),
  unit: z.enum(BIZ_UNITS).nullable(),
  direction: z.enum(BIZ_DIRECTIONS),
  targetValue: z.number().nullable().optional(),
  /** OGS-188: "Ước tính năm trước". undefined = giữ số đang lưu; null = để trống. */
  priorYearEstimate: z.number().nullable().optional(),
  periodStart: ymdField.nullable(),
  periodEnd: ymdField.nullable(),
  source: z.enum(BIZ_SOURCES),
  projectIds: z.array(z.string().min(1).max(30)).optional(),
});
export type BizInput = z.infer<typeof bizInputSchema>;

export type BizErrorCode = keyof BizMessages["errors"];

/** Giá trị đang lưu của goal (null = tạo mới). */
export interface BizExisting {
  unit: BizUnit | null;
  targetValue: number | null;
}

/** Nguồn tỷ lệ chi phí / lợi nhuận (đơn vị gợi ý: %). */
export const isRatioSource = (source: BizSource): boolean =>
  source === "SELLING_COST_RATIO" || source === "STAFF_COST_RATIO" || source === "PROFIT_RATIO";

export interface BizWrite {
  isBusiness: boolean;
  unit?: BizUnit;
  direction?: BizDirection;
  /** undefined = không đổi. */
  targetValue?: number;
  /** OGS-188: undefined = không đổi; null = xoá (để trống). */
  priorYearEstimate?: number | null;
  periodStart?: Ymd;
  periodEnd?: Ymd;
  source?: BizSource;
  /** undefined = không đổi liên kết dự án. Bỏ trùng. */
  projectIds?: string[];
}

/**
 * Kiểm + chuẩn hoá dữ liệu lưu (spec mục 6, 8). Tắt cờ → chỉ lưu cờ (giữ các trường cũ, ẩn khỏi tab). Bật cờ → bắt buộc đơn vị,
 * mức cần đạt ≥ 0, kỳ đo start ≤ end; nguồn Finance chỉ đi với VND. Mục tiêu VND: người không có finance.view không đặt được mức
 * (giữ mức cũ khi không đổi đơn vị). Đổi đơn vị mà không nhập mức mới → bắt nhập lại.
 */
export function resolveBizWrite(
  existing: BizExisting | null,
  raw: unknown,
  canViewMoney: boolean,
): { ok: true; data: BizWrite } | { ok: false; error: BizErrorCode } {
  const parsed = bizInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const input = parsed.data;
  if (!input.isBusiness) return { ok: true, data: { isBusiness: false } };

  const projectIds = input.projectIds ? [...new Set(input.projectIds)] : undefined;
  if (projectIds && projectIds.length > BIZ_PROJECTS_MAX) return { ok: false, error: "projectsTooMany" };
  if (!input.unit) return { ok: false, error: "unitRequired" };
  if (!input.periodStart || !input.periodEnd) return { ok: false, error: "periodRequired" };
  if (input.periodStart > input.periodEnd) return { ok: false, error: "periodOrder" };
  if (input.source === "FINANCE_REVENUE" && input.unit !== "VND") return { ok: false, error: "sourceUnit" };

  let targetValue: number | undefined;
  if (input.targetValue === undefined || input.targetValue === null) {
    const keep = existing && existing.targetValue !== null && existing.unit === input.unit;
    if (!keep) return { ok: false, error: input.unit === "VND" && !canViewMoney ? "moneyForbidden" : "targetRequired" };
  } else {
    if (input.unit === "VND" && !canViewMoney) return { ok: false, error: "moneyForbidden" };
    if (!Number.isFinite(input.targetValue)) return { ok: false, error: "invalid" };
    if (input.targetValue < 0) return { ok: false, error: "targetNegative" };
    if (input.targetValue > BIZ_TARGET_MAX) return { ok: false, error: "targetTooBig" };
    targetValue = Math.round(input.targetValue * 100) / 100;
  }

  // "Ước tính năm trước" (OGS-188): cùng đơn vị, cùng luật quyền tiền với mức cần đạt; được để trống. Không gửi (bị ẩn) mà đổi đơn vị
  // → xoá (số cũ khác đơn vị không còn nghĩa).
  // Mục tiêu VND mà người sửa không có finance.view: gửi null = giữ số cũ (như mức cần đạt) — không xoá được số tiền mình không thấy.
  // Tiền lưu số nguyên VND (làm tròn đến đồng); % / số lưu 2 chữ số lẻ.
  const moneyLocked = input.unit === "VND" && !canViewMoney;
  let priorYearEstimate: number | null | undefined;
  if (input.priorYearEstimate === undefined || (input.priorYearEstimate === null && moneyLocked)) {
    priorYearEstimate = existing && existing.unit !== input.unit ? null : undefined;
  } else if (input.priorYearEstimate === null) {
    priorYearEstimate = null;
  } else {
    if (moneyLocked) return { ok: false, error: "moneyForbidden" };
    if (!Number.isFinite(input.priorYearEstimate)) return { ok: false, error: "invalid" };
    if (input.priorYearEstimate < 0) return { ok: false, error: "estimateNegative" };
    if (input.priorYearEstimate > BIZ_TARGET_MAX) return { ok: false, error: "estimateTooBig" };
    priorYearEstimate =
      input.unit === "VND" ? Math.round(input.priorYearEstimate) : Math.round(input.priorYearEstimate * 100) / 100;
  }

  return {
    ok: true,
    data: {
      isBusiness: true,
      unit: input.unit,
      direction: input.direction,
      ...(targetValue !== undefined ? { targetValue } : {}),
      ...(priorYearEstimate !== undefined ? { priorYearEstimate } : {}),
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      source: input.source,
      ...(projectIds ? { projectIds } : {}),
    },
  };
}

/** Liên kết dự án sau khi lưu: giữ liên kết tới dự án người sửa KHÔNG xem được; phần xem được = đúng danh sách đã chọn. */
export function nextProjectLinks(
  current: readonly string[],
  requested: readonly string[],
  readable: ReadonlySet<string>,
): { add: string[]; remove: string[] } {
  const want = new Set(requested);
  const has = new Set(current);
  return {
    add: [...want].filter((id) => !has.has(id)),
    remove: current.filter((id) => readable.has(id) && !want.has(id)),
  };
}

// ---------- Định dạng ----------

const NUMBER_LOCALE: Record<BizLocale, string> = { vi: "vi-VN", en: "en-US" };

function formatNumber(n: number, locale: BizLocale, maxFraction: number): string {
  return n.toLocaleString(NUMBER_LOCALE[locale], { maximumFractionDigits: maxFraction });
}

/** Giá trị theo đơn vị: 1500000000 VND → "1.500.000.000 ₫"; 35 % → "35%"; 12 số → "12". */
export function formatBizValue(unit: BizUnit | null, value: number, locale: BizLocale): string {
  if (unit === "VND") return `${locale === "vi" ? formatVnd(value) : formatNumber(value, locale, 0)} ₫`;
  if (unit === "PERCENT") return `${formatNumber(value, locale, 2)}%`;
  return formatNumber(value, locale, 2);
}

/** Chênh lệch có dấu: "+12.000.000 ₫" / "−3,5%" / "0". */
export function formatBizDiff(unit: BizUnit | null, diff: number, locale: BizLocale): string {
  if (diff === 0) return formatBizValue(unit, 0, locale);
  return `${diff > 0 ? "+" : "−"}${formatBizValue(unit, Math.abs(diff), locale)}`;
}

/** Mức cần đạt kèm hướng đo: "≤ 35%" (càng thấp càng tốt), "≥ 1.000.000.000 ₫" (càng cao càng tốt). */
export function formatTargetLabel(direction: BizDirection, unit: BizUnit | null, value: number, locale: BizLocale): string {
  return `${direction === "LOWER_BETTER" ? "≤" : "≥"} ${formatBizValue(unit, value, locale)}`;
}

/** % đạt: 102,5% (vi) / 102.5% (en); null → "—". */
export function formatPct(pct: number | null, locale: BizLocale): string {
  return pct === null ? "—" : `${formatNumber(pct, locale, 1)}%`;
}

/** "2026-01-01" → "01/01/2026". */
export function formatYmdShort(ymd: Ymd | null): string {
  if (!ymd) return "—";
  const [y, m, d] = ymd.split("-");
  return `${d}/${m}/${y}`;
}

/** Ngày cập nhật theo giờ VN: nguồn tự động "10/12/2026 14:05" (thời điểm tính số), còn lại "10/12/2026". */
export function formatUpdated(iso: string, withTime: boolean): string {
  const at = new Date(iso);
  const day = formatYmdShort(vnYmd(at));
  return withTime ? `${day} ${vnTimeString(at)}` : day;
}

/** Kỳ đo "01/01/2026 – 31/12/2026". */
export function formatPeriod(start: Ymd | null, end: Ymd | null): string {
  if (!start || !end) return "—";
  return `${formatYmdShort(start)} – ${formatYmdShort(end)}`;
}

/** Chữ hiện khi không có kết quả. */
export function missingLabel(outcome: Extract<BizOutcome, { kind: "missing" }>, t: BizMessages): string {
  return t.missing[outcome.reason];
}

/** Nhãn nguồn ở bảng: tên nguồn + ghi chú (NMV → "Chưa có số NMV thực tế", tỷ lệ chi phí → "Chưa có công thức"). */
export function sourceLabel(source: BizSource, t: BizMessages): string {
  const name = t.source[source];
  if (source === "NMV_DIRECT" || source === "NMV_PMAX") return `${name} · ${t.sourceNote.NMV}`;
  if (isRatioSource(source)) return `${name} · ${t.sourceNote.SELLING_COST_RATIO}`;
  return name;
}

/** Nguồn tự động (ngày cập nhật = thời điểm tính số). */
export const isAutoSource = (source: BizSource): boolean => source === "FINANCE_REVENUE";
