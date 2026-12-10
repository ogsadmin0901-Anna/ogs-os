import { z } from "zod";
import { ActionError } from "@/lib/action-error";
import { parseDateOnly } from "@/lib/date-only";
import { formatVnd, formatYmd } from "@/lib/finance/finance-format";
import { vnParts } from "@/lib/vn-time";
import { ct, isCommerceMsgKey, type CommerceLocale, type CommerceMsgKey } from "@/lib/commerce/commerce-i18n";
import { formatDateTime as formatLocaleDateTime } from "@/lib/locale-format";

// Media Ads (OGS-81 spec 04.4) — phần THUẦN: kiểm dữ liệu (zod), số tự tính (Đã tiêu, Chênh, CPA, ROAS, cờ), kỳ theo tháng, so trường
// để ghi log thay đổi. Server parse lại mọi thứ, không tin client. Test: ads-model.test.ts.

export const MAX_MONEY = 1_000_000_000_000_000; // 10^15 VND
export const MAX_ORDERS = 100_000_000;
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

// ---------- zod ----------

const label = (key: CommerceMsgKey) => ct(key).replace(/\s*\(VND\)$/, "");

const requiredId = (key: CommerceMsgKey) => z.string({ error: ct("msg.notChosen", { label: label(key) }) }).regex(ID_RE, ct("msg.notChosen", { label: label(key) }));

const optionalId = z
  .string()
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || ID_RE.test(v), ct("msg.invalid"));

const requiredText = (key: CommerceMsgKey, max: number) =>
  z
    .string({ error: ct("msg.required", { label: label(key) }) })
    .transform((v) => v.trim())
    .refine((v) => v.length > 0, ct("msg.required", { label: label(key) }))
    .refine((v) => v.length <= max, ct("msg.tooLong", { label: label(key), max }));

const optionalText = (key: CommerceMsgKey, max: number) =>
  z
    .string()
    .max(max * 2)
    .nullish()
    .transform((v) => (v ?? "").trim())
    .refine((v) => v.length <= max, ct("msg.tooLong", { label: label(key), max }))
    .transform((v) => (v ? v : null));

const integer = (key: CommerceMsgKey, max: number) =>
  z
    .number({ error: ct("msg.notNumber", { label: label(key) }) })
    .int(ct("msg.notInteger", { label: label(key) }))
    .min(0, ct("msg.negative", { label: label(key) }))
    .max(max, ct("msg.tooLarge", { label: label(key) }));

const money = (key: CommerceMsgKey) => integer(key, MAX_MONEY);

const day = (key: CommerceMsgKey) =>
  z.string({ error: ct("msg.required", { label: label(key) }) }).transform((v, ctx): Date => {
    const d = parseDateOnly(v);
    if (!d) {
      ctx.addIssue({ code: "custom", message: v ? ct("msg.badDate", { label: label(key) }) : ct("msg.required", { label: label(key) }) });
      return z.NEVER;
    }
    return d;
  });

const roas = z
  .number({ error: ct("msg.notNumber", { label: label("field.roasThreshold") }) })
  .min(0, ct("msg.negative", { label: label("field.roasThreshold") }))
  .max(1_000_000, ct("msg.tooLarge", { label: label("field.roasThreshold") }))
  .refine((v) => Math.round(v * 100) / 100 === v, ct("msg.roasDecimals"));

export const adsCampaignSchema = z
  .object({
    customerId: requiredId("field.customerId"),
    projectId: requiredId("field.projectId"),
    picUserId: requiredId("field.picUserId"),
    name: requiredText("field.campaignName", 200),
    objective: requiredText("field.objective", 500),
    approvedBudgetVnd: money("field.approvedBudgetVnd"),
    startDate: day("field.startDate"),
    endDate: day("field.endDate"),
    brief: optionalText("field.brief", 4000),
    skuText: optionalText("field.skuText", 4000),
    cpaThresholdVnd: money("field.cpaThresholdVnd").nullish().transform((v) => v ?? null),
    roasThreshold: roas.nullish().transform((v) => v ?? null),
    changeApproverId: optionalId,
    archived: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (v.endDate < v.startDate) ctx.addIssue({ code: "custom", message: ct("msg.endBeforeStart"), path: ["endDate"] });
  });
export type AdsCampaignInput = z.infer<typeof adsCampaignSchema>;

export const adsMetricSchema = z
  .object({
    date: day("field.date"),
    spendVnd: money("field.spendVnd"),
    attributedRevenueVnd: money("field.attributedRevenueVnd"),
    ordersSuccess: integer("field.ordersSuccess", MAX_ORDERS),
    ordersNetAfterReturn: integer("field.ordersNetAfterReturn", MAX_ORDERS).nullish().transform((v) => v ?? null),
  })
  .superRefine((v, ctx) => {
    if (v.ordersNetAfterReturn !== null && v.ordersNetAfterReturn > v.ordersSuccess) {
      ctx.addIssue({ code: "custom", message: ct("msg.netAboveOrders"), path: ["ordersNetAfterReturn"] });
    }
  });
export type AdsMetricInput = z.infer<typeof adsMetricSchema>;

export const commerceIdSchema = z.string().regex(ID_RE, ct("msg.invalid"));

/** Parse input của action Commerce → lỗi thành câu tiếng Việt (ActionError). */
export function parseCommerceInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ActionError(issue?.message && !/^(Invalid|Expected)/.test(issue.message) ? issue.message : ct("msg.invalid"));
  }
  return result.data;
}

// ---------- Số tự tính ----------

export interface MetricNumbers {
  spendVnd: number;
  attributedRevenueVnd: number;
  ordersSuccess: number;
  ordersNetAfterReturn: number | null;
}

export interface AdsTotals {
  /** Đã tiêu = tổng spend. */
  spent: number;
  revenue: number;
  orders: number;
  /** Tổng đơn sau hoàn / huỷ của các ngày đã nhập; chưa ngày nào nhập → null. */
  ordersNet: number | null;
}

export function sumMetrics(metrics: readonly MetricNumbers[]): AdsTotals {
  let spent = 0;
  let revenue = 0;
  let orders = 0;
  let ordersNet: number | null = null;
  for (const m of metrics) {
    spent += m.spendVnd;
    revenue += m.attributedRevenueVnd;
    orders += m.ordersSuccess;
    if (m.ordersNetAfterReturn !== null) ordersNet = (ordersNet ?? 0) + m.ordersNetAfterReturn;
  }
  return { spent, revenue, orders, ordersNet };
}

export interface AdsFacts extends AdsTotals {
  budget: number;
  /** Chênh = ngân sách duyệt − đã tiêu (âm = vượt). */
  variance: number;
  /** CPA = spend / đơn thành công; đơn = 0 → null ("—"). Làm tròn đồng. */
  cpa: number | null;
  /** ROAS = doanh thu / spend; spend = 0 → null ("—"). */
  roas: number | null;
  /** Cờ đỏ: đã tiêu > ngân sách (ngân sách 0 mà có spend → vượt). */
  overBudget: boolean;
  /** Cờ vàng: CPA > ngưỡng CPA. */
  cpaWarn: boolean;
  /** Cờ vàng: ROAS < ngưỡng ROAS. */
  roasWarn: boolean;
}

export function adsFacts(budget: number, totals: AdsTotals, thresholds: { cpa: number | null; roas: number | null }): AdsFacts {
  const cpa = totals.orders > 0 ? Math.round(totals.spent / totals.orders) : null;
  const roasValue = totals.spent > 0 ? totals.revenue / totals.spent : null;
  return {
    ...totals,
    budget,
    variance: budget - totals.spent,
    cpa,
    roas: roasValue,
    overBudget: totals.spent > budget,
    cpaWarn: thresholds.cpa !== null && cpa !== null && totals.spent / totals.orders > thresholds.cpa,
    roasWarn: thresholds.roas !== null && roasValue !== null && roasValue < thresholds.roas,
  };
}

/** ROAS 2.456 → "2,46"; null → "—". */
export function formatRoas(v: number | null, locale: CommerceLocale = "vi"): string {
  if (v === null || !Number.isFinite(v)) return "—";
  return v.toLocaleString(locale === "en" ? "en-US" : "vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Chênh có dấu: -2000000 → "−2.000.000". */
export function formatSignedVnd(v: number, locale: CommerceLocale = "vi"): string {
  return v < 0 ? `−${formatVnd(-v, locale)}` : formatVnd(v, locale);
}

// ---------- Kỳ (tháng) ----------

const MONTH_RE = /^(\d{4})-(\d{2})$/;

/** "YYYY-MM" hợp lệ (năm 2000–2100) → { year, month }; còn lại null. */
export function parseMonth(raw: string | null | undefined): { year: number; month: number } | null {
  const m = MONTH_RE.exec(raw ?? "");
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12) return null;
  return { year, month };
}

export function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** [ngày đầu, ngày cuối] của tháng — UTC-midnight (cột @db.Date). */
export function monthBounds(year: number, month: number): { start: Date; end: Date } {
  return { start: new Date(Date.UTC(year, month - 1, 1)), end: new Date(Date.UTC(year, month, 0)) };
}

/** Khung chạy [start, end] chạm tháng (cả 2 đầu tính). */
export function campaignTouchesMonth(start: Date, end: Date, year: number, month: number): boolean {
  const b = monthBounds(year, month);
  return start.getTime() <= b.end.getTime() && end.getTime() >= b.start.getTime();
}

/** 12 tháng gần nhất quanh tháng hiện tại (6 trước … 5 sau) + tháng đang chọn — cho ô chọn Kỳ. */
export function monthOptions(current: { year: number; month: number }, selected: string): { value: string; label: string }[] {
  const keys = new Set<string>();
  for (let i = -6; i <= 5; i++) {
    const d = new Date(Date.UTC(current.year, current.month - 1 + i, 1));
    keys.add(monthKey(d.getUTCFullYear(), d.getUTCMonth() + 1));
  }
  if (parseMonth(selected)) keys.add(selected);
  return [...keys]
    .sort()
    .reverse()
    .map((k) => ({ value: k, label: `Tháng ${Number(k.slice(5))}/${k.slice(0, 4)}` }));
}

// ---------- Log thay đổi ----------

export type LogValue = string | number | boolean | null;

export interface FieldChange {
  field: string;
  oldValue: string | null;
  newValue: string | null;
}

/** Giá trị → chữ để lưu log (null / chuỗi rỗng → null). */
export function toLogString(v: LogValue | undefined): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "boolean") return v ? "true" : "false";
  const s = String(v);
  return s === "" ? null : s;
}

/**
 * Trường đổi giữa `before` và `after` (theo thứ tự `fields`). `before` = null (tạo mới) → mọi trường có giá trị.
 * So bằng chữ đã chuẩn hoá (toLogString) — 10 và "10" coi như nhau.
 */
export function diffFields(before: Readonly<Record<string, LogValue>> | null, after: Readonly<Record<string, LogValue>>, fields: readonly string[]): FieldChange[] {
  const out: FieldChange[] = [];
  for (const field of fields) {
    const oldValue = before ? toLogString(before[field]) : null;
    const newValue = toLogString(after[field]);
    if (oldValue !== newValue) out.push({ field, oldValue, newValue });
  }
  return out;
}

/** Trường chiến dịch được ghi log (thứ tự hiện trong log). customerId / projectId / người lưu theo TÊN (dễ đọc). */
export const CAMPAIGN_LOG_FIELDS = [
  "name",
  "customerId",
  "projectId",
  "picUserId",
  "objective",
  "approvedBudgetVnd",
  "startDate",
  "endDate",
  "brief",
  "skuText",
  "cpaThresholdVnd",
  "roasThreshold",
  "changeApproverId",
  "archived",
] as const;

export const METRIC_LOG_FIELDS = ["spendVnd", "attributedRevenueVnd", "ordersSuccess", "ordersNetAfterReturn"] as const;

const MONEY_FIELDS = new Set(["approvedBudgetVnd", "cpaThresholdVnd", "spendVnd", "attributedRevenueVnd"]);
const DATE_FIELDS = new Set(["startDate", "endDate", "date"]);
const COUNT_FIELDS = new Set(["ordersSuccess", "ordersNetAfterReturn"]);

/** Trường log có khoá chữ riêng (field.name là "Tên hồ sơ" của OGS-80). */
const LOG_FIELD_KEY: Readonly<Record<string, CommerceMsgKey>> = { name: "field.campaignName" };

/** Tên trường trong log (không kèm "(VND)"). */
export function logFieldLabel(field: string | null, locale: CommerceLocale = "vi"): string {
  if (!field) return "";
  const key = LOG_FIELD_KEY[field] ?? `field.${field}`;
  return isCommerceMsgKey(key) ? ct(key, undefined, locale).replace(/\s*\(VND\)$/, "") : field;
}

/** Giá trị log → chữ hiển thị (tiền có dấu chấm, ngày DD/MM/YYYY, Có / Không). */
export function formatLogValue(field: string | null, value: string | null, locale: CommerceLocale = "vi"): string {
  if (value === null) return "—";
  if (field && MONEY_FIELDS.has(field) && /^\d+$/.test(value)) return formatVnd(Number(value), locale);
  if (field && COUNT_FIELDS.has(field) && /^\d+$/.test(value)) return Number(value).toLocaleString(locale === "en" ? "en-US" : "vi-VN");
  if (field && DATE_FIELDS.has(field) && /^\d{4}-\d{2}-\d{2}$/.test(value)) return formatYmd(value, locale);
  if (field === "roasThreshold" && /^\d+(\.\d+)?$/.test(value)) return formatRoas(Number(value), locale);
  if (value === "true") return ct("log.yes", undefined, locale);
  if (value === "false") return ct("log.no", undefined, locale);
  return value;
}

/** Date UTC-midnight → "YYYY-MM-DD". */
export function ymdOf(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Thời điểm ISO → "DD/MM/YYYY HH:mm" theo giờ VN (không phụ thuộc múi giờ máy). */
export function formatVnDateTime(iso: string, locale: CommerceLocale = "vi"): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  if (locale === "en") return formatLocaleDateTime(d, "en");
  const p = vnParts(d);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(p.day)}/${two(p.month)}/${p.year} ${two(p.hour)}:${two(p.minute)}`;
}
