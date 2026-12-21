// Hồ sơ khách — tab "Thông tin & Đầu mối" (OGS-59). THUẦN (server, client, test):
//  - luật chuyển trạng thái hồ sơ sang Active (OGS-169: mọi đường đổi trạng thái gọi missingForActive qua setCustomerStatus — src/lib/crm/customer-status-db.ts);
//  - kiểm / chuẩn hoá email, SĐT của đầu mối, website của khách;
//  - 3 trường hoá đơn (MST, tên xuất hoá đơn, địa chỉ thanh toán) chỉ người có "customer.billing.view" thấy / sửa;
//  - nhãn vai trò / kênh của đầu mối.
import { z } from "zod";
import { catalogKey } from "@/lib/crm/customer-catalog-model";

// ---------- Trạng thái hồ sơ Active ----------

/** Tên trạng thái hồ sơ cần kiểm đủ thông tin (danh mục OGS-57, so không phân biệt hoa thường / khoảng trắng). */
export const ACTIVE_PROFILE_STATUS = "Active";

export const isActiveProfileStatus = (name: string | null | undefined): boolean => !!name && catalogKey(name) === catalogKey(ACTIVE_PROFILE_STATUS);

/**
 * Có phải kiểm luật Active không: chỉ khi trạng thái ĐỔI sang Active (kể cả tạo mới chọn luôn Active — `current` = null).
 * Khách đã ở Active thì sửa trường khác không kiểm lại (spec mục 5).
 */
export function needsActiveCheck(currentStatusName: string | null | undefined, nextStatusName: string | null | undefined): boolean {
  return isActiveProfileStatus(nextStatusName) && !isActiveProfileStatus(currentStatusName);
}

/** Tên trường hiện cho người dùng khi thiếu (spec mục 7: "Thiếu: Pháp nhân ký HĐ, Đầu mối chính"). */
export const ACTIVE_REQUIRED_LABELS = {
  legalEntity: "Pháp nhân ký HĐ",
  owner: "PIC nội bộ",
  primaryContact: "Đầu mối chính",
} as const;

export interface ActiveCheckInput {
  legalEntity: string | null | undefined;
  ownerId: string | null | undefined;
  /** Có đầu mối chính CÒN HIỆU LỰC (đầu mối hết hiệu lực không tính). */
  hasActivePrimaryContact: boolean;
  contactUnknownReason: string | null | undefined;
}

const filled = (v: string | null | undefined) => typeof v === "string" && v.trim().length > 0;

/** Mã thứ bắt buộc để chuyển Active (OGS-128: giao diện biết mở ô nào cho nút "Nhập ngay"). */
export type ActiveRequirement = keyof typeof ACTIVE_REQUIRED_LABELS;
export const ACTIVE_REQUIREMENTS = Object.keys(ACTIVE_REQUIRED_LABELS) as ActiveRequirement[];

/** Mã các thứ còn thiếu để chuyển sang Active, theo thứ tự hiện (rỗng = đủ). Đầu mối chính thay được bằng "lý do chưa xác định đầu mối". */
export function missingCodesForActive(input: ActiveCheckInput): ActiveRequirement[] {
  const missing: ActiveRequirement[] = [];
  if (!filled(input.legalEntity)) missing.push("legalEntity");
  if (!filled(input.ownerId)) missing.push("owner");
  if (!input.hasActivePrimaryContact && !filled(input.contactUnknownReason)) missing.push("primaryContact");
  return missing;
}

/** Tên các trường còn thiếu để chuyển sang Active (rỗng = đủ) — câu chữ giữ nguyên cho câu báo lỗi / MCP. */
export function missingForActive(input: ActiveCheckInput): string[] {
  return missingCodesForActive(input).map((code) => ACTIVE_REQUIRED_LABELS[code]);
}

/** Đầu câu báo chặn Active — giao diện nhận ra câu này để hiện ngay dưới ô Trạng thái hồ sơ. */
export const ACTIVE_BLOCKED_PREFIX = "Chưa chuyển sang Active được.";
const ACTIVE_BLOCKED_MISSING_MARK = "Thiếu:";

export function activeBlockedMessage(missing: readonly string[]): string {
  return `${ACTIVE_BLOCKED_PREFIX} ${ACTIVE_BLOCKED_MISSING_MARK} ${missing.join(", ")}`;
}

export const isActiveBlockedMessage = (message: string): boolean => message.startsWith(ACTIVE_BLOCKED_PREFIX);

/**
 * Mã các thứ còn thiếu đọc lại từ câu báo chặn Active (server chỉ gửi câu chữ qua ActionError). Câu khác / tên lạ → bỏ qua.
 * Thứ tự theo ACTIVE_REQUIREMENTS, không trùng.
 */
export function missingCodesFromActiveBlockedMessage(message: string): ActiveRequirement[] {
  if (!isActiveBlockedMessage(message)) return [];
  const at = message.indexOf(ACTIVE_BLOCKED_MISSING_MARK);
  if (at < 0) return [];
  const names = new Set(
    message
      .slice(at + ACTIVE_BLOCKED_MISSING_MARK.length)
      .split(",")
      .map((s) => s.trim()),
  );
  return ACTIVE_REQUIREMENTS.filter((code) => names.has(ACTIVE_REQUIRED_LABELS[code]));
}

// ---------- Email / SĐT / website ----------

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const isValidEmail = (value: string): boolean => EMAIL_RE.test(value.trim());

/** SĐT: bỏ khoảng trắng, dấu chấm, gạch; cho "+" ở đầu, sau đó 8–15 chữ số. Sai dạng → null. */
export function normalizeContactPhone(value: string): string | null {
  const compact = value.replace(/[\s.\-]/g, "");
  return /^\+?\d{8,15}$/.test(compact) ? compact : null;
}

/** Website phải bắt đầu bằng http:// hoặc https:// (và có phần sau). */
export const isValidWebsite = (value: string): boolean => /^https?:\/\/\S+$/i.test(value.trim());

export const EMAIL_INVALID = "Email không đúng dạng (vd ten@congty.com)";
export const PHONE_INVALID = "SĐT không đúng dạng: 8–15 chữ số, có thể có dấu + ở đầu";
export const WEBSITE_INVALID = "Website phải bắt đầu bằng http:// hoặc https://";
export const BILLING_EMAIL_INVALID = "Email nhận hoá đơn không đúng dạng (vd ten@congty.com)";
export const PAYMENT_TERM_INVALID = "Hạn thanh toán phải là số ngày nguyên từ 0 đến 3650";
export const PAYMENT_TERM_MAX = 3650;

// ---------- Trường hoá đơn ----------

export const BILLING_FIELDS = ["taxCode", "invoiceName", "billingAddress"] as const;
export type BillingField = (typeof BILLING_FIELDS)[number];

export const isBillingField = (field: string): field is BillingField => (BILLING_FIELDS as readonly string[]).includes(field);

/** Prisma `omit` cho người không có quyền (bỏ 3 cột khỏi dữ liệu đọc ra). */
export const BILLING_OMIT = { taxCode: true, invoiceName: true, billingAddress: true } as const;

/** Bỏ 3 trường hoá đơn khỏi 1 bản ghi khi không có quyền (có quyền → giữ nguyên). */
export function stripBillingFields<T extends object>(row: T, canView: boolean): T {
  if (canView) return row;
  const copy = { ...row } as Record<string, unknown>;
  for (const f of BILLING_FIELDS) delete copy[f];
  return copy as T;
}

// ---------- Trường mới của khách (zod whitelist) ----------

const optText = (max: number, label: string) =>
  z
    .string({ error: `${label} không hợp lệ` })
    .trim()
    .max(max, `${label} tối đa ${max} ký tự`)
    .nullish()
    .transform((v) => (v === undefined ? undefined : v ? v : null));

/**
 * Trường OGS-59 của khách client được ghi. Không gửi → không đổi; "" / null → xoá. Trường hoá đơn: server bỏ qua khi người
 * gửi không có "customer.billing.view" (pickCustomerInfoPatch). partnerId ghi riêng (lịch sử lưu TÊN đối tác).
 */
export const customerInfoSchema = z.object(
  {
    legalEntity: optText(300, "Pháp nhân ký HĐ"),
    brand: optText(200, "Thương hiệu"),
    website: optText(500, "Website").refine((v) => v == null || isValidWebsite(v), WEBSITE_INVALID),
    contactUnknownReason: optText(1000, "Lý do chưa xác định đầu mối"),
    partnerId: optText(40, "Đối tác giới thiệu"),
    taxCode: optText(50, "MST"),
    invoiceName: optText(300, "Tên xuất hoá đơn"),
    billingAddress: optText(2000, "Địa chỉ thanh toán"),
    /** OGS-169: email nhận hoá đơn + hạn thanh toán (số ngày ≥ 0). Không thuộc 3 trường hoá đơn ẩn theo quyền. */
    billingEmail: optText(200, "Email nhận hoá đơn").refine((v) => v == null || isValidEmail(v), BILLING_EMAIL_INVALID),
    paymentTerm: z
      .number({ error: PAYMENT_TERM_INVALID })
      .int(PAYMENT_TERM_INVALID)
      .min(0, PAYMENT_TERM_INVALID)
      .max(PAYMENT_TERM_MAX, PAYMENT_TERM_INVALID)
      .nullish(),
  },
  { error: "Dữ liệu khách hàng không hợp lệ" },
);
export type CustomerInfoInput = z.infer<typeof customerInfoSchema>;

/** Trường OGS-59 / OGS-169 ghi thẳng vào khách (đổi → 1 dòng lịch sử, giá trị nguyên văn). */
export const CUSTOMER_INFO_TEXT_FIELDS = ["legalEntity", "brand", "website", "contactUnknownReason", ...BILLING_FIELDS, "billingEmail", "paymentTerm"] as const;
export type CustomerInfoTextField = (typeof CUSTOMER_INFO_TEXT_FIELDS)[number];

/** Chỉ lấy trường client thực sự gửi; bỏ 3 trường hoá đơn khi không có quyền (spec mục 8: "server bỏ qua"). */
export function pickCustomerInfoPatch(parsed: CustomerInfoInput, canEditBilling: boolean): CustomerInfoPatch {
  const out: Record<string, string | number | null> = {};
  for (const key of CUSTOMER_INFO_TEXT_FIELDS) {
    if (parsed[key] === undefined) continue;
    if (isBillingField(key) && !canEditBilling) continue;
    out[key] = parsed[key] ?? null;
  }
  return out as CustomerInfoPatch;
}

export type CustomerInfoPatch = Partial<Record<Exclude<CustomerInfoTextField, "paymentTerm">, string | null>> & { paymentTerm?: number | null };

/** Trường lịch sử thay đổi của Đối tác giới thiệu (giá trị = TÊN đối tác lúc đổi). */
export const CUSTOMER_PARTNER_FIELD = "partner";

// ---------- Đầu mối ----------

export const CONTACT_ROLES = ["DECISION", "OPERATION", "ACCOUNTING"] as const;
export type ContactRole = (typeof CONTACT_ROLES)[number];
export const CONTACT_ROLE_LABELS: Record<ContactRole, string> = { DECISION: "Quyết định", OPERATION: "Vận hành", ACCOUNTING: "Kế toán" };

export const CONTACT_CHANNELS = ["PHONE", "ZALO", "EMAIL", "OTHER"] as const;
export type ContactChannel = (typeof CONTACT_CHANNELS)[number];
export const CONTACT_CHANNEL_LABELS: Record<ContactChannel, string> = { PHONE: "Điện thoại", ZALO: "Zalo", EMAIL: "Email", OTHER: "Khác" };

export const contactRoleLabel = (v: string | null | undefined): string => (v && v in CONTACT_ROLE_LABELS ? CONTACT_ROLE_LABELS[v as ContactRole] : "");
export const contactChannelLabel = (v: string | null | undefined): string =>
  v && v in CONTACT_CHANNEL_LABELS ? CONTACT_CHANNEL_LABELS[v as ContactChannel] : "";

const contactText = (max: number, label: string) =>
  z
    .string({ error: `${label} không hợp lệ` })
    .trim()
    .max(max, `${label} tối đa ${max} ký tự`)
    .nullish()
    .transform((v) => (v ? v : null));

/** Form đầu mối (thêm / sửa — gửi đủ cả form). Email / SĐT sai dạng → lỗi, không lưu. SĐT lưu dạng đã chuẩn hoá. */
export const contactInputSchema = z.object(
  {
    fullName: z.string({ error: "Họ tên không hợp lệ" }).trim().min(1, "Nhập họ tên đầu mối").max(200, "Họ tên tối đa 200 ký tự"),
    title: contactText(200, "Chức danh"),
    company: contactText(200, "Công ty"),
    role: z.enum(CONTACT_ROLES, { error: "Vai trò không hợp lệ" }).nullish().or(z.literal("").transform(() => null)).transform((v) => v ?? null),
    email: contactText(200, "Email").refine((v) => v == null || isValidEmail(v), EMAIL_INVALID),
    phone: contactText(50, "SĐT")
      .refine((v) => v == null || normalizeContactPhone(v) !== null, PHONE_INVALID)
      .transform((v) => (v == null ? null : normalizeContactPhone(v))),
    channel: z.enum(CONTACT_CHANNELS, { error: "Kênh không hợp lệ" }).nullish().or(z.literal("").transform(() => null)).transform((v) => v ?? null),
    isPrimary: z.boolean({ error: "Đầu mối chính không hợp lệ" }).optional().default(false),
    isActive: z.boolean({ error: "Còn hiệu lực không hợp lệ" }).optional().default(true),
    /** OGS-169: loại đầu mối Commercial / Finance. Form cũ không gửi → giữ trống (API /clients/:id/contacts bắt buộc). */
    type: z.enum(["COMMERCIAL", "FINANCE"], { error: "Loại đầu mối không hợp lệ" }).optional(),
  },
  { error: "Dữ liệu đầu mối không hợp lệ" },
);
export type ContactInput = z.input<typeof contactInputSchema>;
export type ContactData = z.output<typeof contactInputSchema>;

/** Nhóm "Đầu mối chính" của form Thêm khách (OGS-128): họ tên, chức vụ, SĐT, email. */
export interface NewCustomerPrimaryContact {
  fullName: string;
  title?: string | null;
  phone?: string | null;
  email?: string | null;
}

/**
 * Đầu mối chính gửi kèm lúc tạo khách → dữ liệu cho contactInputSchema (luôn là đầu mối chính, còn hiệu lực). Chỉ lấy 4 trường
 * của form; không gửi (undefined / null) → null. Giá trị lạ (không phải object) → object rỗng để schema báo "Nhập họ tên đầu mối".
 */
export function newCustomerPrimaryContactInput(raw: unknown): ContactInput | null {
  if (raw == null) return null;
  const r = (typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v : undefined);
  return {
    fullName: text(r.fullName) ?? "",
    title: text(r.title),
    phone: text(r.phone),
    email: text(r.email),
    isPrimary: true,
    isActive: true,
  };
}

/** Lỗi theo từng ô của form đầu mối (hiện dưới ô) — rỗng = hợp lệ. Cùng luật với server. */
export function contactFieldErrors(input: { fullName: string; email: string; phone: string }): Partial<Record<"fullName" | "email" | "phone", string>> {
  const errors: Partial<Record<"fullName" | "email" | "phone", string>> = {};
  if (!input.fullName.trim()) errors.fullName = "Nhập họ tên đầu mối";
  if (input.email.trim() && !isValidEmail(input.email)) errors.email = EMAIL_INVALID;
  if (input.phone.trim() && normalizeContactPhone(input.phone) === null) errors.phone = PHONE_INVALID;
  return errors;
}

/** Sắp xếp đầu mối hiển thị: chính trước, còn hiệu lực trước hết hiệu lực, rồi theo ngày tạo. */
export function sortContacts<T extends { isPrimary: boolean; isActive: boolean; createdAt: string }>(rows: readonly T[]): T[] {
  return [...rows].sort(
    (a, b) => Number(b.isPrimary) - Number(a.isPrimary) || Number(b.isActive) - Number(a.isActive) || a.createdAt.localeCompare(b.createdAt),
  );
}
