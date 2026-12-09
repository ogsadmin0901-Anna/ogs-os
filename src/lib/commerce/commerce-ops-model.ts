import { z } from "zod";
import { isYmd } from "@/lib/calendar-time";
import { TRI_STATES, type CommerceOpsType } from "@/lib/commerce/commerce-catalog";
import type { CommerceMsgKey } from "@/lib/commerce/commerce-i18n";

// Hồ sơ vận hành Commerce (OGS-80 spec mục 6.1): kiểm dữ liệu form bằng zod THEO LOẠI hồ sơ, trả lỗi theo TỪNG Ô (khoá chữ song ngữ —
// màn hình dịch bằng ct). THUẦN — dùng chung server action (src/actions/commerce-ops.ts) + form; test: commerce-ops-model.test.ts.
// Lỗi zod = khoá chữ trong messages/{vi,en}.json ("err.*").

const MAX_TEXT = 4000;
const MAX_MONEY = 1e15;

const msg = (key: CommerceMsgKey) => key;

const text = (max = MAX_TEXT) => z.string({ error: msg("err.text") }).trim().max(max, msg("err.tooLong"));
const reqText = (max = 200) => text(max).min(1, msg("err.required"));

/** Số ≥ 0 hoặc trống (null). */
const nonNegative = z.number({ error: msg("err.number") }).min(0, msg("err.negative")).max(MAX_MONEY, msg("err.tooLarge")).nullable();
const nonNegativeInt = z.number({ error: msg("err.number") }).int(msg("err.int")).min(0, msg("err.negative")).max(MAX_MONEY, msg("err.tooLarge")).nullable();

/** Link http(s) đầy đủ. */
export function isHttpUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return (u.protocol === "http:" || u.protocol === "https:") && !!u.hostname;
  } catch {
    return false;
  }
}

const optUrl = text(1000).refine((v) => v === "" || isHttpUrl(v), msg("err.url"));
const reqUrl = text(1000).min(1, msg("err.required")).refine((v) => v === "" || isHttpUrl(v), msg("err.url"));

const triState = z.enum(TRI_STATES, { error: msg("err.choice") });

export const ecommerceDetailsSchema = z.strictObject({
  platform: reqText(120),
  shopName: reqText(200),
  skuList: text(),
  saleCalendar: z
    .array(
      z.strictObject({
        name: reqText(120),
        date: z.string({ error: msg("err.date") }).refine((v) => isYmd(v), msg("err.date")),
      }),
      { error: msg("err.text") },
    )
    .max(50, msg("err.tooMany")),
  targetNmv: nonNegative,
  targetOrders: nonNegativeInt,
  checkNotes: text(),
  stockOk: triState,
  voucherApproved: triState,
});

export const socialDetailsSchema = z.strictObject({
  websiteUrl: optUrl,
  trafficChannels: text(),
  contentPlan: text(),
  trackingEvents: text(),
  budget: nonNegative,
  funnelKpi: text(),
  attributionWindow: text(200),
});

export const crossBorderDetailsSchema = z.strictObject({
  market: reqText(120),
  platform: text(120),
  skuList: text(),
  sellPrice: nonNegative,
  currency: z
    .string({ error: msg("err.text") })
    .trim()
    .toUpperCase()
    .refine((v) => v === "" || /^[A-Z]{3}$/.test(v), msg("err.currency")),
  fxRateToVnd: z.number({ error: msg("err.number") }).gt(0, msg("err.fxPositive")).max(MAX_MONEY, msg("err.tooLarge")).nullable(),
  landedCostVnd: nonNegative,
  platformFeePct: z.number({ error: msg("err.number") }).min(0, msg("err.pct")).max(100, msg("err.pct")).nullable(),
  fulfillment: text(),
  distributionTerms: text(),
  documents: text(),
  evidenceLinks: z.array(z.strictObject({ label: reqText(120), url: reqUrl }), { error: msg("err.text") }).max(30, msg("err.tooMany")),
});

export type EcommerceDetails = z.infer<typeof ecommerceDetailsSchema>;
export type SocialDetails = z.infer<typeof socialDetailsSchema>;
export type CrossBorderDetails = z.infer<typeof crossBorderDetailsSchema>;

export interface DetailsByType {
  ECOMMERCE: EcommerceDetails;
  SOCIAL_DTC: SocialDetails;
  CROSS_BORDER: CrossBorderDetails;
}

export type AnyDetails = DetailsByType[CommerceOpsType];

const DETAILS_SCHEMA = {
  ECOMMERCE: ecommerceDetailsSchema,
  SOCIAL_DTC: socialDetailsSchema,
  CROSS_BORDER: crossBorderDetailsSchema,
} as const;

/** Chi tiết trống của form tạo mới (2 cờ tự đánh dấu mặc định "Chưa kiểm"). */
export function emptyDetails<T extends CommerceOpsType>(type: T): DetailsByType[T] {
  const byType: DetailsByType = {
    ECOMMERCE: {
      platform: "",
      shopName: "",
      skuList: "",
      saleCalendar: [],
      targetNmv: null,
      targetOrders: null,
      checkNotes: "",
      stockOk: "UNCHECKED",
      voucherApproved: "UNCHECKED",
    },
    SOCIAL_DTC: { websiteUrl: "", trafficChannels: "", contentPlan: "", trackingEvents: "", budget: null, funnelKpi: "", attributionWindow: "" },
    CROSS_BORDER: {
      market: "",
      platform: "",
      skuList: "",
      sellPrice: null,
      currency: "",
      fxRateToVnd: null,
      landedCostVnd: null,
      platformFeePct: null,
      fulfillment: "",
      distributionTerms: "",
      documents: "",
      evidenceLinks: [],
    },
  };
  return byType[type];
}

/**
 * Đọc `details` Json đã lưu: thiếu trường thì lấy mặc định, trường lạ bỏ đi. Dữ liệu hỏng (sửa tay DB) → chi tiết trống thay vì
 * làm vỡ cả danh sách.
 */
export function readDetails<T extends CommerceOpsType>(type: T, json: unknown): DetailsByType[T] {
  const empty = emptyDetails(type);
  const raw = json && typeof json === "object" && !Array.isArray(json) ? (json as Record<string, unknown>) : {};
  const known = Object.fromEntries(Object.keys(empty).filter((k) => k in raw).map((k) => [k, raw[k]]));
  const parsed = DETAILS_SCHEMA[type].safeParse({ ...empty, ...known });
  return parsed.success ? (parsed.data as DetailsByType[T]) : empty;
}

// ---------- Form → dữ liệu lưu ----------

const idField = z.string({ error: msg("err.required") }).trim().min(1, msg("err.required")).max(40, msg("err.required"));

const baseSchema = z.strictObject({
  name: reqText(200),
  customerId: idField,
  projectId: idField,
  picUserId: idField,
  details: z.unknown(),
});

export interface OpsInputValue<T extends CommerceOpsType = CommerceOpsType> {
  name: string;
  customerId: string;
  projectId: string;
  picUserId: string;
  details: DetailsByType[T];
}

/** Lỗi theo ô: "name", "customerId", "platform", "saleCalendar.0.date", "evidenceLinks.1.url"… → khoá chữ. */
export type FieldErrors = Record<string, CommerceMsgKey>;

export type OpsParseResult<T extends CommerceOpsType> = { ok: true; value: OpsInputValue<T> } | { ok: false; fieldErrors: FieldErrors };

function collect(errors: FieldErrors, issues: readonly z.core.$ZodIssue[], prefix: readonly PropertyKey[] = []) {
  for (const issue of issues) {
    const path = [...prefix, ...issue.path].map(String).join(".") || "_form";
    // Ô đã có lỗi → giữ lỗi đầu tiên (thường là "bắt buộc").
    if (!(path in errors)) errors[path] = (issue.message as CommerceMsgKey) || "err.invalid";
  }
}

/** Kiểm cả form (phần chung + chi tiết theo loại) 1 lượt — báo hết lỗi các ô cùng lúc. */
export function parseOpsInput<T extends CommerceOpsType>(type: T, input: unknown): OpsParseResult<T> {
  const errors: FieldErrors = {};
  const base = baseSchema.safeParse(input);
  if (!base.success) collect(errors, base.error.issues);
  const rawDetails = input && typeof input === "object" ? (input as { details?: unknown }).details : undefined;
  const details = DETAILS_SCHEMA[type].safeParse(rawDetails);
  if (!details.success) collect(errors, details.error.issues);
  if (!base.success || !details.success) {
    // Khoá lạ của zod (không có trong messages) → câu chung.
    for (const k of Object.keys(errors)) if (!errors[k].startsWith("err.")) errors[k] = "err.invalid";
    return { ok: false, fieldErrors: errors };
  }
  const { name, customerId, projectId, picUserId } = base.data;
  return { ok: true, value: { name, customerId, projectId, picUserId, details: details.data as DetailsByType[T] } };
}

// ---------- Bộ lọc danh sách (URL) ----------

export interface OpsFilter {
  customerId: string;
  projectId: string;
  picUserId: string;
  /** Hiện cả hồ sơ đã lưu trữ. */
  archived: boolean;
}

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v) ?? "";

/** ?customer=&project=&pic=&archived=1 — id sai dạng → bỏ lọc. */
export function parseOpsFilter(params: Readonly<Record<string, string | string[] | undefined>>): OpsFilter {
  const pick = (name: string) => {
    const v = one(params[name]);
    return ID_RE.test(v) ? v : "";
  };
  return { customerId: pick("customer"), projectId: pick("project"), picUserId: pick("pic"), archived: one(params.archived) === "1" };
}

export function isFiltered(f: OpsFilter): boolean {
  return !!(f.customerId || f.projectId || f.picUserId);
}

/** Chuỗi query giữ bộ lọc khi đổi tab. */
export function opsFilterQuery(tab: string, f: OpsFilter): string {
  const qs = new URLSearchParams({ tab });
  if (f.customerId) qs.set("customer", f.customerId);
  if (f.projectId) qs.set("project", f.projectId);
  if (f.picUserId) qs.set("pic", f.picUserId);
  if (f.archived) qs.set("archived", "1");
  return qs.toString();
}

// ---------- Ô số của form (chữ → số) ----------

/**
 * Ô số thập phân (giá bán, tỷ giá, % phí): "10.5" / "10,5" / "25000" → số; trống → null; gõ sai → giữ nguyên chữ để server báo
 * "Phải là số" đúng ô (không gửi NaN).
 */
export function parseDecimalInput(raw: string): number | string | null {
  const v = raw.trim().replace(/\s+/g, "");
  if (!v) return null;
  if (/^-?\d+([.,]\d+)?$/.test(v)) return Number(v.replace(",", "."));
  return raw;
}

/** Ô tiền VND / số đơn: bỏ dấu phân cách nghìn ("1.250.000" / "1,250,000") → số; trống → null; sai → giữ chữ. */
export function parseMoneyInput(raw: string): number | string | null {
  const v = raw.trim().replace(/[\s.,]/g, "");
  if (!v) return null;
  if (/^-?\d+$/.test(v)) return Number(v);
  return raw;
}

/** Số đã lưu → chữ trong ô (trống khi null). */
export function numberToInput(n: number | null | undefined): string {
  return n === null || n === undefined ? "" : String(n);
}
