import { z } from "zod";
import { ActionError } from "@/lib/action-error";
import type { WorkViewScope } from "@/lib/tasks/work-view-model";
import { isCommercialScope } from "@/lib/crm/customer-profile-model";

// Brief đề xuất của 1 Nhãn (OGS-199, W41 / mục 03c) — luật THUẦN, dùng chung máy chủ (API /api/v1/brands/<id>/brief, server action),
// giao diện tab Brief đề xuất và test (brand-brief-model.test.ts). Chữ hiển thị KHÔNG nằm ở đây (mã → chữ qua messages
// components.sales.brandPage.brief). Câu lỗi máy chủ: BRIEF_MSG (bản dịch ở serverErrors).
//  - Phần 1: 35 mã A01…H03. A01 / A03 lấy từ hồ sơ Nhãn, A06 / B06 tự tính — 4 mã này KHÔNG lưu; 31 mã còn lại lưu ở brand_brief.fields.
//  - 15 ô bắt buộc = 13 ô nhập + A01, A03 (BRIEF_REQUIRED_CODES — OGS-200 dùng lại). Lưu được khi còn thiếu (bản nháp); ô bắt buộc chỉ
//    quyết trạng thái + ô KPI.
//  - Phần 2 Kênh, Phần 3 Đối thủ, theme: jsonb, kiểm bằng zod. Phần 4 Dịch vụ: bảng brand_brief_service, danh mục service_catalog (không giá).
//  - Quyền: xem / sửa = isCommercialScope (cùng luật khoá tab — OGS-216) + mở được khách (canOpenCustomer, kiểm ở máy chủ). Discount (%):
//    scope all hoặc nhóm ceo / manager.

// ---------- Trạng thái ----------

/** Trạng thái brief (spec mục 5). 2 giá trị đầu máy chủ tự tính khi lưu; 2 giá trị sau do OGS-200 đặt. */
export const BRIEF_STATUSES = ["DANG_DIEN", "DU_THONG_TIN", "AGENT_DANG_SOAN", "DA_CO_DRAFT"] as const;
export type BriefStatus = (typeof BRIEF_STATUSES)[number];

export const isBriefStatus = (v: unknown): v is BriefStatus => typeof v === "string" && (BRIEF_STATUSES as readonly string[]).includes(v);

// ---------- 35 mã Phần 1 ----------

export type BriefFieldKind = "profile" | "computed" | "text" | "longtext" | "select" | "date" | "money" | "hours" | "link";

export const BRIEF_SECTIONS = ["A", "B1", "B2", "C", "D", "E", "F", "G", "H"] as const;
export type BriefSection = (typeof BRIEF_SECTIONS)[number];

export const A05_OPTIONS = ["GUI_PMAX", "KHACH_QUA_PMAX", "KHACH_OGS"] as const;
export const A07_OPTIONS = ["QUOTE_DECK", "QUOTE_ONLY", "DECK_ONLY"] as const;
export const A08_OPTIONS = ["VI", "EN"] as const;
export const YES_NO_UNKNOWN = ["YES", "NO", "UNKNOWN"] as const;
export type A05Value = (typeof A05_OPTIONS)[number];
export type A07Value = (typeof A07_OPTIONS)[number];

export interface BriefFieldDef {
  code: string;
  section: BriefSection;
  kind: BriefFieldKind;
  options?: readonly string[];
  required?: boolean;
}

const f = (code: string, section: BriefSection, kind: BriefFieldKind, extra: Partial<BriefFieldDef> = {}): BriefFieldDef => ({
  code,
  section,
  kind,
  ...extra,
});

/** 35 mã đúng thứ tự mục 03c. Section "B1" = Đề bài (B01, B02), "B2" = Mục tiêu & ngân sách (B03…B09). */
export const BRIEF_FIELDS: readonly BriefFieldDef[] = [
  f("A01", "A", "profile", { required: true }),
  f("A02", "A", "text"),
  f("A03", "A", "profile", { required: true }),
  f("A04", "A", "longtext", { required: true }),
  f("A05", "A", "select", { options: A05_OPTIONS, required: true }),
  f("A06", "A", "computed"),
  f("A07", "A", "select", { options: A07_OPTIONS, required: true }),
  f("A08", "A", "select", { options: A08_OPTIONS, required: true }),
  f("A09", "A", "date", { required: true }),
  f("A10", "A", "date"),
  f("A11", "A", "text"),
  f("B01", "B1", "longtext", { required: true }),
  f("B02", "B1", "longtext", { required: true }),
  f("B03", "B2", "money", { required: true }),
  f("B04", "B2", "date", { required: true }),
  f("B05", "B2", "date", { required: true }),
  f("B06", "B2", "computed"),
  f("B07", "B2", "money"),
  f("B08", "B2", "money"),
  f("B09", "B2", "text"),
  f("C01", "C", "longtext"),
  f("C02", "C", "longtext"),
  f("C03", "C", "link"),
  f("D01", "D", "longtext", { required: true }),
  f("D02", "D", "longtext"),
  f("D03", "D", "link"),
  f("E01", "E", "longtext"),
  f("F01", "F", "longtext"),
  f("G01", "G", "longtext"),
  f("G02", "G", "select", { options: YES_NO_UNKNOWN, required: true }),
  f("G03", "G", "hours"),
  f("G04", "G", "select", { options: YES_NO_UNKNOWN, required: true }),
  f("H01", "H", "link"),
  f("H02", "H", "link"),
  f("H03", "H", "longtext"),
];

export const BRIEF_FIELD_BY_CODE: ReadonlyMap<string, BriefFieldDef> = new Map(BRIEF_FIELDS.map((d) => [d.code, d]));

/** 13 ô bắt buộc người nhập. */
export const BRIEF_REQUIRED_INPUT_CODES = ["A04", "A05", "A07", "A08", "A09", "B01", "B02", "B03", "B04", "B05", "D01", "G02", "G04"] as const;
/** 2 ô bắt buộc lấy từ hồ sơ Nhãn. */
export const BRIEF_PROFILE_CODES = ["A01", "A03"] as const;
/** 15 ô bắt buộc (khớp mẫu Sheet) — hằng dùng chung với OGS-200. */
export const BRIEF_REQUIRED_CODES = ["A01", "A03", ...BRIEF_REQUIRED_INPUT_CODES] as const;
export const BRIEF_REQUIRED_TOTAL = BRIEF_REQUIRED_CODES.length;

/** Mã lưu ở brand_brief.fields (bỏ A01, A03, A06, B06). */
export const BRIEF_STORED_CODES: readonly string[] = BRIEF_FIELDS.filter((d) => d.kind !== "profile" && d.kind !== "computed").map((d) => d.code);
/** Mã chỉ đọc — API nhận được thì bỏ qua (không báo lỗi), vì GET không trả chúng trong `fields`. */
const READ_ONLY_CODES: ReadonlySet<string> = new Set(["A01", "A03", "A06", "B06"]);

export type BriefFieldValue = string | number;
export type BriefFields = Record<string, BriefFieldValue>;

export const TEXT_MAX = 500;
export const LONGTEXT_MAX = 10_000;
export const LINK_MAX = 2000;
/** Số tiền tối đa (₫) — giữ trong số nguyên an toàn của JS. */
export const MONEY_MAX = 1_000_000_000_000_000;
export const HOURS_MAX = 744;

// ---------- Kênh / Đối thủ / Theme / Dịch vụ ----------

/** 6 kênh cố định (đúng thứ tự Mockup). */
export const BRIEF_FIXED_CHANNELS = ["SHOPEE", "TIKTOK_SHOP", "LAZADA", "WEBSITE", "FACEBOOK", "ZALO"] as const;
export type BriefFixedChannel = (typeof BRIEF_FIXED_CHANNELS)[number];
export const CUSTOM_CHANNEL = "CUSTOM" as const;
export const CUSTOM_CHANNELS_MAX = 4;
export const CHANNEL_STATUSES = ["SELLING", "NEW", "NONE"] as const;
export const YES_NO = ["YES", "NO"] as const;
/** Cột số của bảng Kênh (dòng Tổng cộng cộng các cột này). */
export const CHANNEL_NUMBER_COLUMNS = ["shops", "nmv", "ads", "skus", "data_months", "target_nmv"] as const;
export type ChannelNumberColumn = (typeof CHANNEL_NUMBER_COLUMNS)[number];
export const CHANNEL_TEXT_COLUMNS = ["source", "note"] as const;

export interface BriefChannelRow {
  key: BriefFixedChannel | typeof CUSTOM_CHANNEL;
  /** Tên kênh tự đặt (chỉ dòng CUSTOM). */
  name?: string;
  status?: (typeof CHANNEL_STATUSES)[number];
  include?: (typeof YES_NO)[number];
  shops?: number;
  nmv?: number;
  ads?: number;
  skus?: number;
  data_months?: number;
  target_nmv?: number;
  link?: string;
  source?: string;
  note?: string;
}

export const COMPETITORS_MAX = 8;
/** Kênh chính của đối thủ: 1 trong 6 kênh, Đa kênh hoặc Khác. */
export const COMPETITOR_CHANNELS = [...BRIEF_FIXED_CHANNELS, "MULTI", "OTHER"] as const;
export const COMPETITOR_TEXT_COLUMNS = ["price_range", "strengths", "weaknesses", "selling", "source"] as const;

export interface BriefCompetitorRow {
  name?: string;
  channel?: (typeof COMPETITOR_CHANNELS)[number];
  /** Khoảng giá bán (₫) — chữ, vd "150.000–300.000". */
  price_range?: string;
  nmv?: number;
  strengths?: string;
  weaknesses?: string;
  /** Cách họ bán (live, affiliate, ads). */
  selling?: string;
  source?: string;
}

export const THEME_MODES = ["AUTO", "PMAX", "OGS", "BRAND"] as const;
export type ThemeMode = (typeof THEME_MODES)[number];
export const PMAX_THEME_COLOR = "#0A14F0";
export const OGS_THEME_COLOR = "#377301";

export interface BriefTheme {
  mode: ThemeMode;
  concept_name?: string;
  logo_url?: string;
  primary?: string;
  secondary?: string;
}

export const DEFAULT_THEME: BriefTheme = { mode: "AUTO" };

export interface BriefServiceRow {
  service_id: string;
  qty_per_month: number | null;
  months: number | null;
  discount_pct: number | null;
  note: string | null;
}

export const SERVICE_NOTE_MAX = 500;
export const SERVICE_MONTHS_MAX = 120;
export const SERVICE_QTY_MAX = 1_000_000_000;

/** Dòng dịch vụ tính theo % (giả định spec mục 12): nhận biết qua đơn vị "%". */
export const isPercentUnit = (unit: string): boolean => unit.trim() === "%";

// ---------- Kiểm màu / ngày / số tháng ----------

const HEX = /^#[0-9A-Fa-f]{6}$/;
/** Mã màu đúng dạng #RRGGBB. */
export const isHexColor = (v: unknown): v is string => typeof v === "string" && HEX.test(v);

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
export function isYmd(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = YMD.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

export function isHttpLink(v: unknown): v is string {
  if (typeof v !== "string" || v.length > LINK_MAX) return false;
  try {
    const u = new URL(v);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * B06 Số tháng: tháng dương lịch, tính cả tháng đầu và tháng cuối (01/2027 → 06/2027 = 6). B04 / B05 trống, sai dạng hoặc B05 trước B04 →
 * null.
 */
export function briefMonths(start: unknown, end: unknown): number | null {
  if (!isYmd(start) || !isYmd(end) || end < start) return null;
  const [ys, ms] = start.split("-").map(Number);
  const [ye, me] = end.split("-").map(Number);
  return (ye - ys) * 12 + (me - ms) + 1;
}

// ---------- Ô bắt buộc / trạng thái ----------

export interface BriefProfile {
  /** A01 — tên Nhãn. */
  name: string | null;
  /** A03 — Ngành của Nhãn. */
  industry: string | null;
}

const filled = (v: unknown): boolean => (typeof v === "string" ? v.trim().length > 0 : typeof v === "number" && Number.isFinite(v));

/** Ô bắt buộc còn trống (đúng thứ tự BRIEF_REQUIRED_CODES). Hồ sơ thiếu tên / ngành → A01 / A03 tính là trống (spec mục 9). */
export function missingRequired(fields: Readonly<Record<string, unknown>>, profile: BriefProfile): string[] {
  return BRIEF_REQUIRED_CODES.filter((code) => {
    if (code === "A01") return !filled(profile.name);
    if (code === "A03") return !filled(profile.industry);
    return !filled(fields[code]);
  });
}

/**
 * Trạng thái sau khi lưu (spec mục 5): hết ô bắt buộc trống → Đủ thông tin, còn trống → Đang điền. Đang ở Agent đang soạn / Đã có DRAFT
 * (OGS-200 đặt) mà vẫn đủ ô → giữ nguyên; xoá một ô bắt buộc → về Đang điền.
 */
export function briefStatusAfterSave(prev: BriefStatus | null, missingCount: number): BriefStatus {
  if (missingCount > 0) return "DANG_DIEN";
  if (prev === "AGENT_DANG_SOAN" || prev === "DA_CO_DRAFT") return prev;
  return "DU_THONG_TIN";
}

// ---------- Theme đang áp dụng ----------

export type AppliedTheme = "PMAX" | "OGS" | "BRAND";

/**
 * Theme deck đang áp dụng: Theo khung báo giá → Gửi PMAX / Khách qua PMAX dùng PMAX theme, Khách OGS trực tiếp dùng OGS theme (A05 trống
 * → null). PMAX / OGS / Theme theo Brand → đúng lựa chọn.
 */
export function appliedTheme(a05: unknown, mode: ThemeMode): AppliedTheme | null {
  if (mode !== "AUTO") return mode;
  if (a05 === "GUI_PMAX" || a05 === "KHACH_QUA_PMAX") return "PMAX";
  if (a05 === "KHACH_OGS") return "OGS";
  return null;
}

/** Màu chính của theme đang áp dụng (bìa xem trước). */
export function appliedThemeColor(applied: AppliedTheme | null, theme: BriefTheme): string | null {
  if (applied === "PMAX") return PMAX_THEME_COLOR;
  if (applied === "OGS") return OGS_THEME_COLOR;
  if (applied === "BRAND") return isHexColor(theme.primary) ? theme.primary.toUpperCase() : null;
  return null;
}

/** Chữ trên nền màu `hex` (bìa xem trước): nền sáng → chữ đậm, nền tối → chữ trắng. Màu sai dạng → chữ trắng. */
export function readableTextColor(hex: string | null | undefined): "#FFFFFF" | "#111827" {
  if (!isHexColor(hex)) return "#FFFFFF";
  const ch = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * ch(1) + 0.7152 * ch(3) + 0.0722 * ch(5);
  return lum > 0.45 ? "#111827" : "#FFFFFF";
}

/**
 * Chữ trên bìa deck xem trước — là NỘI DUNG deck theo Ngôn ngữ deck (A08), không theo ngôn ngữ giao diện, nên không nằm ở messages.
 * A08 trống → tiếng Việt.
 */
export const COVER_TEXT = {
  VI: { proposal: "Đề xuất hợp tác", kpi: "Mục tiêu NMV cả kỳ" },
  EN: { proposal: "Partnership proposal", kpi: "NMV target" },
} as const;

export const coverText = (a08: unknown) => (a08 === "EN" ? COVER_TEXT.EN : COVER_TEXT.VI);

/** Dấu đơn vị ở chân bìa: khung báo giá qua PMAX → PMAX, còn lại → OGS. */
export const coverAgency = (a05: unknown): "PMAX" | "OGS" => (a05 === "GUI_PMAX" || a05 === "KHACH_QUA_PMAX" ? "PMAX" : "OGS");

/** Phần theme ẩn khi Đầu ra (A07) là Chỉ báo giá. */
export const showThemeSection = (a07: unknown): boolean => a07 !== "QUOTE_ONLY";

// ---------- Dòng Tổng cộng của bảng Kênh ----------

export interface ChannelTotals {
  /** Số kênh có Đưa vào đề xuất = Có. */
  included: number;
  sums: Record<ChannelNumberColumn, number>;
}

/** Dòng Tổng cộng (chỉ hiển thị, không lưu): đếm kênh Đưa vào đề xuất = Có, cộng từng cột số của mọi dòng. */
export function channelTotals(rows: readonly BriefChannelRow[]): ChannelTotals {
  const sums = Object.fromEntries(CHANNEL_NUMBER_COLUMNS.map((c) => [c, 0])) as Record<ChannelNumberColumn, number>;
  let included = 0;
  for (const r of rows) {
    if (r.include === "YES") included += 1;
    for (const c of CHANNEL_NUMBER_COLUMNS) {
      const v = r[c];
      if (typeof v === "number" && Number.isFinite(v)) sums[c] += v;
    }
  }
  return { included, sums };
}

/** 6 dòng kênh cố định (đúng thứ tự) + dòng tự đặt tên — dòng cố định chưa lưu thì là dòng trống. */
export function channelRowsForForm(stored: readonly BriefChannelRow[]): BriefChannelRow[] {
  const fixed = BRIEF_FIXED_CHANNELS.map((key) => stored.find((r) => r.key === key) ?? { key });
  return [...fixed, ...stored.filter((r) => r.key === CUSTOM_CHANNEL)];
}

// ---------- Quyền ----------

export interface BriefCan {
  /** Xem + sửa brief (Phần 1–3, Dịch vụ trừ Discount, theme). */
  edit: boolean;
  /** Nhập Discount (%). */
  discount: boolean;
}

/**
 * Quyền theo vai (spec mục 8) — CHƯA xét phạm vi khách (canOpenCustomer, máy chủ kiểm thêm). CEO / Admin (scope all) và Commercial
 * Manager: sửa + Discount. Commercial Staff: sửa, không Discount. Chỉ Finance / chỉ People / vai khác: không gì (tab khoá, API 403).
 * Nhiều vai → hợp quyền.
 */
export function briefCan(scope: WorkViewScope | undefined): BriefCan {
  const edit = isCommercialScope(scope);
  const discount = !!scope && (scope.kind === "all" || scope.groups.includes("ceo") || scope.groups.includes("manager"));
  return { edit, discount: edit && discount };
}

// ---------- Câu lỗi ----------

/**
 * Lỗi brief có mã HTTP riêng (API /api/v1 đọc `httpStatus`; server action hiện câu như ActionError thường). `details` = dữ liệu kèm câu lỗi
 * trong JSON của API (vd OGS-200: `{ missing: ["A04", …] }` khi bấm Soạn còn thiếu ô bắt buộc). Thuần (không server-only) để kho ghi
 * DRAFT (proposal-draft-store.ts) và test dùng chung; brand-brief-server.ts export lại.
 */
export class BriefError extends ActionError {
  constructor(
    message: string,
    readonly httpStatus: number,
    readonly details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
  }
}

export const BRIEF_MSG = {
  forbidden: "Bạn không có quyền xem hoặc sửa brief của nhãn này",
  discountForbidden: "Bạn không có quyền nhập Discount (%) — chỉ CEO và Commercial Manager nhập được",
  brandNotFound: "Không tìm thấy nhãn của khách",
  bodyInvalid: "Dữ liệu brief không hợp lệ",
  unknownField: "Trường không hỗ trợ: {field}",
  fieldInvalid: "Ô {code} không hợp lệ — kiểm lại giá trị",
  endBeforeStart: "Kỳ kết thúc (B05) không được trước kỳ bắt đầu (B04)",
  channelsInvalid: "Bảng Kênh không hợp lệ — kiểm lại các dòng",
  channelDuplicate: "Mỗi kênh cố định chỉ có 1 dòng",
  channelNameRequired: "Nhập tên kênh tự đặt",
  tooManyCustomChannels: "Tối đa 4 kênh tự đặt tên",
  competitorsInvalid: "Bảng Đối thủ không hợp lệ — kiểm lại các dòng",
  competitorNameRequired: "Nhập tên đối thủ",
  tooManyCompetitors: "Tối đa 8 dòng đối thủ",
  themeInvalid: "Phần theme không hợp lệ",
  colorInvalid: "Mã màu phải đúng dạng #RRGGBB",
  conceptRequired: "Theme theo Brand cần Tên concept",
  primaryRequired: "Theme theo Brand cần Màu chính",
  logoInvalid: "Logo không hợp lệ — tải ảnh logo lên lại",
  servicesInvalid: "Bảng Dịch vụ không hợp lệ — kiểm lại số lượng, số tháng, discount",
  serviceUnknown: "Dịch vụ không có trong danh mục hoặc đã ngừng dùng",
  serviceDuplicate: "Mỗi dịch vụ chỉ chọn 1 lần",
} as const;

export type BriefIssueCode = keyof typeof BRIEF_MSG;

export interface BriefIssue {
  /** Chỗ lỗi trên form: "fields.B05", "channels.6.name", "competitors", "theme.primary", "services.<id>.months"… */
  path: string;
  code: BriefIssueCode;
}

/** Câu lỗi máy chủ của 1 lỗi (thay {code} / {field}). */
export function briefIssueMessage(issue: BriefIssue): string {
  const code = issue.path.startsWith("fields.") ? issue.path.slice("fields.".length) : issue.path;
  return BRIEF_MSG[issue.code].replace("{code}", code).replace("{field}", issue.path);
}

// ---------- Kiểm dữ liệu gửi lên ----------

/** Chữ: cắt khoảng trắng; "" / null / undefined → undefined (không lưu). */
const optText = (max: number) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((v) => (typeof v === "string" && v.trim() ? v.trim() : undefined))
    .refine((v) => v === undefined || v.length <= max);

const optInt = (max: number) => z.union([z.number().int().min(0).max(max), z.null()]).optional().transform((v) => v ?? undefined);

const optEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .union([z.enum(values), z.literal(""), z.null()])
    .optional()
    .transform((v) => (v ? (v as T[number]) : undefined));

const optLink = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v) => (typeof v === "string" && v.trim() ? v.trim() : undefined))
  .refine((v) => v === undefined || isHttpLink(v));

const fieldSchema = (def: BriefFieldDef): z.ZodType<BriefFieldValue | undefined> => {
  switch (def.kind) {
    case "text":
      return optText(TEXT_MAX);
    case "longtext":
      return optText(LONGTEXT_MAX);
    case "select":
      return optEnum(def.options as [string, ...string[]]);
    case "date":
      return z
        .union([z.string(), z.null()])
        .optional()
        .transform((v) => (typeof v === "string" && v.trim() ? v.trim() : undefined))
        .refine((v) => v === undefined || isYmd(v));
    case "money":
      return optInt(MONEY_MAX);
    case "hours":
      return z.union([z.number().min(0).max(HOURS_MAX), z.null()]).optional().transform((v) => v ?? undefined);
    case "link":
      return optLink;
    default:
      return z.undefined();
  }
};

const channelRowSchema = z.strictObject({
  key: z.enum([...BRIEF_FIXED_CHANNELS, CUSTOM_CHANNEL]),
  name: optText(100),
  status: optEnum(CHANNEL_STATUSES),
  include: optEnum(YES_NO),
  shops: optInt(100_000),
  nmv: optInt(MONEY_MAX),
  ads: optInt(MONEY_MAX),
  skus: optInt(10_000_000),
  data_months: optInt(1200),
  target_nmv: optInt(MONEY_MAX),
  link: optLink,
  source: optText(TEXT_MAX),
  note: optText(TEXT_MAX),
});

const competitorRowSchema = z.strictObject({
  name: optText(200),
  channel: optEnum(COMPETITOR_CHANNELS),
  price_range: optText(200),
  nmv: optInt(MONEY_MAX),
  strengths: optText(LONGTEXT_MAX),
  weaknesses: optText(LONGTEXT_MAX),
  selling: optText(TEXT_MAX),
  source: optText(TEXT_MAX),
});

const optColor = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v) => (typeof v === "string" && v.trim() ? v.trim() : undefined));

const themeSchema = z.strictObject({
  mode: z.enum(THEME_MODES).optional().default("AUTO"),
  concept_name: optText(200),
  logo_url: z
    .union([z.string(), z.null()])
    .optional()
    .transform((v) => (typeof v === "string" && v.trim() ? v.trim() : undefined)),
  primary: optColor,
  secondary: optColor,
});

const serviceRowSchema = z.strictObject({
  service_id: z.string().min(1).max(30),
  qty_per_month: z.union([z.number().min(0).max(SERVICE_QTY_MAX), z.null()]).optional(),
  months: z.union([z.number().int().min(1).max(SERVICE_MONTHS_MAX), z.null()]).optional(),
  discount_pct: z.union([z.number().min(0).max(100), z.null()]).optional(),
  note: optText(SERVICE_NOTE_MAX),
});

/** Dịch vụ trong danh mục (đủ để kiểm dòng gửi lên). */
export interface CatalogFact {
  id: string;
  unit: string;
  active: boolean;
  isExternal: boolean;
}

export interface BriefParseContext {
  profile: BriefProfile;
  /** Danh mục Dịch vụ (mọi dòng, kể cả đã tắt). */
  catalog: ReadonlyMap<string, CatalogFact>;
  /** Dịch vụ brief đang có (service_id → discount đang lưu) — dịch vụ đã chọn rồi bị tắt vẫn giữ được; Staff lưu thì giữ Discount cũ. */
  current: ReadonlyMap<string, { discountPct: number | null }>;
  /** Người lưu được nhập Discount. */
  canDiscount: boolean;
  /** Logo hợp lệ: link file tải lên đúng thư mục của Nhãn (tiền tố) hoặc đúng logo đang có của Nhãn / của brief. */
  logoAllowed: (url: string) => boolean;
}

/** Brief đang lưu (để PUT thiếu khoá thì giữ phần cũ). */
export interface BriefStored {
  fields: BriefFields;
  channels: BriefChannelRow[];
  competitors: BriefCompetitorRow[];
  theme: BriefTheme;
  services: BriefServiceRow[];
}

export const EMPTY_BRIEF: BriefStored = { fields: {}, channels: [], competitors: [], theme: DEFAULT_THEME, services: [] };

export type BriefParseResult = { ok: true; value: BriefStored } | { ok: false; issues: BriefIssue[] };

const TOP_KEYS = ["fields", "channels", "competitors", "theme", "services"] as const;

/** Có dòng dịch vụ nào gửi khoá discount_pct (kể cả null) — người không có quyền Discount gửi → 403 (spec mục 8). */
export function sendsDiscount(body: Readonly<Record<string, unknown>>): boolean {
  const services = body.services;
  if (!Array.isArray(services)) return false;
  return services.some((r) => !!r && typeof r === "object" && Object.hasOwn(r, "discount_pct") && (r as Record<string, unknown>).discount_pct !== undefined);
}

const blankRow = (row: Record<string, unknown>, ignore: readonly string[] = []): boolean =>
  Object.entries(row).every(([k, v]) => ignore.includes(k) || v === undefined);

function parseFields(raw: unknown, issues: BriefIssue[]): BriefFields | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    issues.push({ path: "fields", code: "bodyInvalid" });
    return null;
  }
  const out: BriefFields = {};
  for (const [code, value] of Object.entries(raw as Record<string, unknown>)) {
    if (READ_ONLY_CODES.has(code)) continue;
    const def = BRIEF_FIELD_BY_CODE.get(code);
    if (!def) {
      issues.push({ path: `fields.${code}`, code: "unknownField" });
      continue;
    }
    const r = fieldSchema(def).safeParse(value);
    if (!r.success) issues.push({ path: `fields.${code}`, code: "fieldInvalid" });
    else if (r.data !== undefined) out[code] = r.data;
  }
  if (typeof out.B04 === "string" && typeof out.B05 === "string" && out.B05 < out.B04) issues.push({ path: "fields.B05", code: "endBeforeStart" });
  // G03 chỉ mở khi G02 = Có — khác Có thì máy chủ xoá giá trị (spec mục 6.5, 9).
  if (out.G02 !== "YES") delete out.G03;
  return out;
}

function parseChannels(raw: unknown, issues: BriefIssue[]): BriefChannelRow[] | null {
  if (!Array.isArray(raw) || raw.length > BRIEF_FIXED_CHANNELS.length + CUSTOM_CHANNELS_MAX + 20) {
    issues.push({ path: "channels", code: "channelsInvalid" });
    return null;
  }
  const rows: BriefChannelRow[] = [];
  const seen = new Set<string>();
  let custom = 0;
  raw.forEach((item, i) => {
    const r = channelRowSchema.safeParse(item);
    if (!r.success) {
      issues.push({ path: `channels.${i}`, code: "channelsInvalid" });
      return;
    }
    const row = Object.fromEntries(Object.entries(r.data).filter(([, v]) => v !== undefined)) as unknown as BriefChannelRow;
    if (row.key === CUSTOM_CHANNEL) {
      if (blankRow(r.data, ["key"])) return; // dòng tự đặt trống (chưa nhập gì) → bỏ
      if (!row.name) issues.push({ path: `channels.${i}.name`, code: "channelNameRequired" });
      custom += 1;
    } else {
      delete row.name;
      if (seen.has(row.key)) issues.push({ path: `channels.${i}`, code: "channelDuplicate" });
      seen.add(row.key);
    }
    rows.push(row);
  });
  if (custom > CUSTOM_CHANNELS_MAX) issues.push({ path: "channels", code: "tooManyCustomChannels" });
  // Kênh cố định đúng thứ tự, kênh tự đặt sau cùng.
  const order = (r: BriefChannelRow) => (r.key === CUSTOM_CHANNEL ? BRIEF_FIXED_CHANNELS.length : BRIEF_FIXED_CHANNELS.indexOf(r.key));
  return rows.map((r, i) => ({ r, i })).sort((a, b) => order(a.r) - order(b.r) || a.i - b.i).map((x) => x.r);
}

function parseCompetitors(raw: unknown, issues: BriefIssue[]): BriefCompetitorRow[] | null {
  if (!Array.isArray(raw)) {
    issues.push({ path: "competitors", code: "competitorsInvalid" });
    return null;
  }
  // Quá 8 dòng → từ chối luôn (AC7), không lọc dòng trống trước.
  if (raw.length > COMPETITORS_MAX) {
    issues.push({ path: "competitors", code: "tooManyCompetitors" });
    return null;
  }
  const rows: BriefCompetitorRow[] = [];
  raw.forEach((item, i) => {
    const r = competitorRowSchema.safeParse(item);
    if (!r.success) {
      issues.push({ path: `competitors.${i}`, code: "competitorsInvalid" });
      return;
    }
    if (blankRow(r.data)) return;
    if (!r.data.name) issues.push({ path: `competitors.${i}.name`, code: "competitorNameRequired" });
    rows.push(Object.fromEntries(Object.entries(r.data).filter(([, v]) => v !== undefined)) as BriefCompetitorRow);
  });
  return rows;
}

function parseTheme(raw: unknown, issues: BriefIssue[], ctx: BriefParseContext): BriefTheme | null {
  const r = themeSchema.safeParse(raw ?? {});
  if (!r.success) {
    issues.push({ path: "theme", code: "themeInvalid" });
    return null;
  }
  const t = r.data;
  if (t.primary !== undefined && !isHexColor(t.primary)) issues.push({ path: "theme.primary", code: "colorInvalid" });
  if (t.secondary !== undefined && !isHexColor(t.secondary)) issues.push({ path: "theme.secondary", code: "colorInvalid" });
  if (t.logo_url !== undefined && !(isHttpLink(t.logo_url) && ctx.logoAllowed(t.logo_url))) issues.push({ path: "theme.logo_url", code: "logoInvalid" });
  if (t.mode === "BRAND") {
    if (!t.concept_name) issues.push({ path: "theme.concept_name", code: "conceptRequired" });
    if (t.primary === undefined) issues.push({ path: "theme.primary", code: "primaryRequired" });
  }
  const out: BriefTheme = { mode: t.mode };
  if (t.concept_name) out.concept_name = t.concept_name;
  if (t.logo_url) out.logo_url = t.logo_url;
  if (t.primary) out.primary = t.primary.toUpperCase();
  if (t.secondary) out.secondary = t.secondary.toUpperCase();
  return out;
}

function parseServices(raw: unknown, issues: BriefIssue[], ctx: BriefParseContext, b06: number | null): BriefServiceRow[] | null {
  if (!Array.isArray(raw) || raw.length > 500) {
    issues.push({ path: "services", code: "servicesInvalid" });
    return null;
  }
  const rows: BriefServiceRow[] = [];
  const seen = new Set<string>();
  raw.forEach((item, i) => {
    const r = serviceRowSchema.safeParse(item);
    if (!r.success) {
      const id = item && typeof item === "object" && typeof (item as { service_id?: unknown }).service_id === "string" ? (item as { service_id: string }).service_id : String(i);
      issues.push({ path: `services.${id}`, code: "servicesInvalid" });
      return;
    }
    const id = r.data.service_id;
    const svc = ctx.catalog.get(id);
    const kept = ctx.current.get(id);
    // Dịch vụ mới chọn phải đang dùng + External; dịch vụ đã chọn rồi bị tắt vẫn giữ được (spec mục 9).
    if (!svc || (!kept && !(svc.active && svc.isExternal))) {
      issues.push({ path: `services.${id}`, code: "serviceUnknown" });
      return;
    }
    if (seen.has(id)) {
      issues.push({ path: `services.${id}`, code: "serviceDuplicate" });
      return;
    }
    seen.add(id);
    const percent = isPercentUnit(svc.unit);
    const discount = ctx.canDiscount ? (r.data.discount_pct ?? null) : (kept?.discountPct ?? null);
    rows.push({
      service_id: id,
      qty_per_month: percent ? null : (r.data.qty_per_month ?? null),
      months: r.data.months ?? b06,
      discount_pct: discount,
      note: r.data.note ?? null,
    });
  });
  return rows;
}

/**
 * Kiểm thân PUT (snake_case, giống GET). Khoá cấp 1 thiếu → giữ phần đang lưu; có → thay cả phần đó. Khoá lạ → lỗi. Trả brief đã chuẩn
 * hoá (bỏ ô trống, G03 bị xoá khi G02 khác Có, Số tháng dịch vụ trống = B06, dòng % không có số lượng, Staff giữ Discount cũ) hoặc danh sách
 * lỗi theo ô. KHÔNG xét quyền Discount (sendsDiscount — máy chủ trả 403 trước).
 */
export function parseBriefInput(body: Readonly<Record<string, unknown>>, stored: BriefStored, ctx: BriefParseContext): BriefParseResult {
  const issues: BriefIssue[] = [];
  for (const key of Object.keys(body)) {
    if (!(TOP_KEYS as readonly string[]).includes(key)) issues.push({ path: key, code: "unknownField" });
  }
  const fields = "fields" in body ? parseFields(body.fields, issues) : stored.fields;
  const channels = "channels" in body ? parseChannels(body.channels, issues) : stored.channels;
  const competitors = "competitors" in body ? parseCompetitors(body.competitors, issues) : stored.competitors;
  const theme = "theme" in body ? parseTheme(body.theme, issues, ctx) : stored.theme;
  const b06 = briefMonths(fields?.B04, fields?.B05);
  const services = "services" in body ? parseServices(body.services, issues, ctx, b06) : stored.services;
  if (issues.length || !fields || !channels || !competitors || !theme || !services) {
    return { ok: false, issues: issues.length ? issues : [{ path: "", code: "bodyInvalid" }] };
  }
  return { ok: true, value: { fields, channels, competitors, theme, services } };
}

// ---------- Đọc lại jsonb đã lưu (phòng dữ liệu cũ / sửa tay) ----------

const asObject = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** jsonb đã lưu → dạng chuẩn. Giá trị sai dạng bị bỏ (không làm hỏng trang). */
export function readStoredBrief(row: {
  fields: unknown;
  channels: unknown;
  competitors: unknown;
  theme: unknown;
  services: readonly BriefServiceRow[];
}): BriefStored {
  const fields: BriefFields = {};
  for (const [code, v] of Object.entries(asObject(row.fields))) {
    const def = BRIEF_FIELD_BY_CODE.get(code);
    if (!def || READ_ONLY_CODES.has(code)) continue;
    const r = fieldSchema(def).safeParse(v);
    if (r.success && r.data !== undefined) fields[code] = r.data;
  }
  const channels: BriefChannelRow[] = [];
  for (const item of Array.isArray(row.channels) ? row.channels : []) {
    const r = channelRowSchema.safeParse(item);
    if (r.success) channels.push(Object.fromEntries(Object.entries(r.data).filter(([, v]) => v !== undefined)) as unknown as BriefChannelRow);
  }
  const competitors: BriefCompetitorRow[] = [];
  for (const item of Array.isArray(row.competitors) ? row.competitors : []) {
    const r = competitorRowSchema.safeParse(item);
    if (r.success) competitors.push(Object.fromEntries(Object.entries(r.data).filter(([, v]) => v !== undefined)) as BriefCompetitorRow);
  }
  const t = themeSchema.safeParse(asObject(row.theme));
  const theme: BriefTheme = t.success
    ? (Object.fromEntries(Object.entries(t.data).filter(([, v]) => v !== undefined)) as unknown as BriefTheme)
    : DEFAULT_THEME;
  return { fields, channels, competitors, theme, services: [...row.services] };
}

// ---------- Lấy màu nổi bật của ảnh (nút "Lấy màu từ logo" — chạy trên trình duyệt) ----------

/**
 * Màu nổi bật nhất của ảnh từ mảng RGBA (canvas getImageData): gom màu theo ô 4 bit / kênh, bỏ điểm trong suốt; ưu tiên màu có sắc
 * (bỏ gần trắng / gần đen / xám) nếu ảnh có — logo nền trắng vẫn ra màu thương hiệu. Trả #RRGGBB (trung bình của ô đông nhất), ảnh trống → null.
 */
export function dominantColor(rgba: ArrayLike<number>): string | null {
  type Bucket = { n: number; r: number; g: number; b: number };
  const vivid = new Map<number, Bucket>();
  const plain = new Map<number, Bucket>();
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    if (rgba[i + 3] < 128) continue;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const isPlain = max - min < 30 || max < 40 || min > 225;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const map = isPlain ? plain : vivid;
    const cur = map.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    cur.n += 1;
    cur.r += r;
    cur.g += g;
    cur.b += b;
    map.set(key, cur);
  }
  const pick = (map: Map<number, Bucket>): Bucket | null => {
    let best: Bucket | null = null;
    for (const v of map.values()) if (!best || v.n > best.n) best = v;
    return best;
  };
  const best = pick(vivid) ?? pick(plain);
  if (!best) return null;
  const hex = (v: number) => Math.round(v / best.n).toString(16).padStart(2, "0");
  return `#${hex(best.r)}${hex(best.g)}${hex(best.b)}`.toUpperCase();
}

// ---------- Đường dẫn tải logo ----------

/** Tiền tố key R2 của logo tải lên cho brief của 1 Nhãn: brand-briefs/<brandId>- (route /api/upload-brand-brief-logo). */
export const briefLogoKeyPrefix = (brandId: string): string => `brand-briefs/${brandId}-`;
