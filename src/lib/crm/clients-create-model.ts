// OGS-247 — form Tạo khách hàng (W24) và Tạo Nhãn hàng (W19) của màn Khách hàng V6.3. THUẦN (form ở trình duyệt + server action kiểm lại) —
// test: clients-create-model.test.ts.
//  - Chỉ bắt buộc Tên khách ("Cần nhập Tên khách."). Khách mới luôn ở "Đang chào dịch vụ"; OS tự cấp mã CUS kế tiếp (createCustomer).
//  - Ghi vào các trường khách đang có (không đổi bảng — spec mục 6): Pháp nhân → legalEntity, Mã số thuế → taxCode, Địa chỉ → billingAddress,
//    Email nhận hóa đơn → billingEmail, Điều khoản thanh toán → paymentTerm (số ngày: Thanh toán trước = 0, 7 / 15 / 30; Chọn sau = trống).
//  - Đầu mối (crm_customer_contact): Vai trò → role (Người quyết định = DECISION, Làm việc hằng ngày = OPERATION, Hóa đơn & thanh toán =
//    ACCOUNTING; loại đầu mối Finance khi là Hóa đơn & thanh toán, còn lại Commercial), Zalo Có → kênh liên hệ ZALO, Đầu mối chính → isPrimary
//    (tối đa 1 — đầu mối "Có" đầu tiên). Cụm đầu mối để trống hết thì bỏ qua.

import { BRAND_CHANNELS, isBrandChannel, type BrandChannelValue } from "@/lib/crm/clients-api-model";

export const CLIENT_CREATE_MSG = {
  nameRequired: "Cần nhập Tên khách.",
  contactNameRequired: "Cần nhập Họ tên cho đầu mối thứ {n}.",
  contactRequired: "Cần nhập Họ tên.",
  invalidPaymentTerm: "Điều khoản thanh toán không hợp lệ",
  invalidChannel: "Kênh không hợp lệ",
  tooManyContacts: "Tối đa 20 đầu mối mỗi lần",
  parentRequired: "Chọn Khách hàng cha cho nhãn",
  logoInvalid: "Logo phải là ảnh đã tải lên cho khách này",
} as const;

/** Điều khoản thanh toán (Mockup) → số ngày lưu ở paymentTerm. "" = Chọn sau. */
export const PAYMENT_TERM_CHOICES = ["", "0", "7", "15", "30"] as const;
export type PaymentTermChoice = (typeof PAYMENT_TERM_CHOICES)[number];

export const CONTACT_ROLE_CHOICES = ["DECISION", "OPERATION", "ACCOUNTING"] as const;
export type ContactRoleChoice = (typeof CONTACT_ROLE_CHOICES)[number];

export const MAX_CREATE_CONTACTS = 20;

export interface ContactDraft {
  fullName: string;
  title: string;
  phone: string;
  email: string;
  role: ContactRoleChoice | "";
  zalo: boolean;
  primary: boolean;
}

export interface CreateClientDraft {
  name: string;
  picId: string;
  brandName: string;
  industryId: string;
  channels: string[];
  legalEntity: string;
  taxCode: string;
  address: string;
  billingEmail: string;
  paymentTerm: string;
  contacts: ContactDraft[];
}

/** Cụm đầu mối mới: cụm đầu mặc định là đầu mối chính, các cụm sau không. */
export function emptyContact(index: number): ContactDraft {
  return { fullName: "", title: "", phone: "", email: "", role: "", zalo: false, primary: index === 0 };
}

export function emptyCreateClientDraft(): CreateClientDraft {
  return {
    name: "",
    picId: "",
    brandName: "",
    industryId: "",
    channels: [],
    legalEntity: "",
    taxCode: "",
    address: "",
    billingEmail: "",
    paymentTerm: "",
    contacts: [emptyContact(0)],
  };
}

/** Chữ của 1 ô (dữ liệu máy khách gửi có thể không phải chuỗi → ""). */
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const orNull = (v: unknown) => text(v) || null;

/** Cụm đầu mối chưa điền ô chữ nào (bỏ qua khi lưu). */
export function isBlankContact(c: Pick<ContactDraft, "fullName" | "title" | "phone" | "email">): boolean {
  return [c.fullName, c.title, c.phone, c.email].every((v) => !text(v));
}

/** Kênh chọn nhiều → đúng thứ tự Mockup, bỏ trùng / giá trị lạ. */
export function normalizeChannels(raw: readonly unknown[]): BrandChannelValue[] {
  return BRAND_CHANNELS.filter((c) => raw.includes(c));
}

/** "" → null (Chọn sau); "0" / "7" / "15" / "30" → số ngày; lạ → undefined (không hợp lệ). */
export function paymentTermDays(raw: unknown): number | null | undefined {
  if (raw === "" || raw === null || raw === undefined) return null;
  const v = typeof raw === "number" ? String(raw) : raw;
  return typeof v === "string" && (PAYMENT_TERM_CHOICES as readonly string[]).includes(v) ? Number(v) : undefined;
}

/** Số ngày đã lưu → lựa chọn của ô (giá trị ngoài 4 mức → "" để không hiện sai). */
export function paymentTermChoice(days: number | null | undefined): PaymentTermChoice {
  const v = days == null ? "" : String(days);
  return (PAYMENT_TERM_CHOICES as readonly string[]).includes(v) ? (v as PaymentTermChoice) : "";
}

export interface ContactPayload {
  fullName: string;
  title: string | null;
  phone: string | null;
  email: string | null;
  role: ContactRoleChoice | null;
  channel: "ZALO" | null;
  isPrimary: boolean;
  isActive: true;
  type: "COMMERCIAL" | "FINANCE";
}

/** 1 cụm đầu mối của form → dữ liệu đầu mối (contactInputSchema kiểm tiếp ở máy chủ). */
export function contactPayload(c: ContactDraft, isPrimary: boolean): ContactPayload {
  const role = typeof c.role === "string" && (CONTACT_ROLE_CHOICES as readonly string[]).includes(c.role) ? (c.role as ContactRoleChoice) : null;
  return {
    fullName: text(c.fullName),
    title: orNull(c.title),
    phone: orNull(c.phone),
    email: orNull(c.email),
    role,
    channel: c.zalo === true ? "ZALO" : null,
    isPrimary,
    isActive: true,
    type: role === "ACCOUNTING" ? "FINANCE" : "COMMERCIAL",
  };
}

/**
 * Đầu mối cần lưu theo thứ tự nhập: bỏ cụm trống; tối đa 1 đầu mối chính (cụm "Có" đầu tiên). Cụm có chữ mà thiếu Họ tên → lỗi theo số
 * thứ tự cụm (1, 2…).
 */
export function contactPayloads(contacts: readonly ContactDraft[]): { ok: true; value: ContactPayload[] } | { ok: false; error: string; index: number } {
  if (contacts.length > MAX_CREATE_CONTACTS) return { ok: false, error: CLIENT_CREATE_MSG.tooManyContacts, index: -1 };
  let primaryTaken = false;
  const out: ContactPayload[] = [];
  for (let i = 0; i < contacts.length; i += 1) {
    // Dữ liệu máy khách gửi: cụm không phải object → coi như cụm trống.
    const c = (typeof contacts[i] === "object" && contacts[i] !== null ? contacts[i] : {}) as ContactDraft;
    if (isBlankContact(c)) continue;
    if (!text(c.fullName)) return { ok: false, error: CLIENT_CREATE_MSG.contactNameRequired.replace("{n}", String(i + 1)), index: i };
    const primary = c.primary === true && !primaryTaken;
    if (primary) primaryTaken = true;
    out.push(contactPayload(c, primary));
  }
  return { ok: true, value: out };
}

export type CreateClientProblem = { field: "name" | "paymentTerm" | "channels" | "contacts"; message: string; index?: number };

/** Kiểm form Tạo khách (trình duyệt + máy chủ dùng chung). null = hợp lệ. */
export function createClientProblem(d: Pick<CreateClientDraft, "name" | "paymentTerm" | "channels" | "contacts">): CreateClientProblem | null {
  if (!text(d.name)) return { field: "name", message: CLIENT_CREATE_MSG.nameRequired };
  if (paymentTermDays(d.paymentTerm) === undefined) return { field: "paymentTerm", message: CLIENT_CREATE_MSG.invalidPaymentTerm };
  if (d.channels.some((c) => !isBrandChannel(c))) return { field: "channels", message: CLIENT_CREATE_MSG.invalidChannel };
  const contacts = contactPayloads(d.contacts);
  if (!contacts.ok) return { field: "contacts", message: contacts.error, index: contacts.index };
  return null;
}

// ---------- Tạo Nhãn hàng (W19) ----------

/** Thư mục R2 của logo nhãn tải lên ở màn Tạo Nhãn hàng — key mang id khách cha (nhãn chưa có id lúc tải). */
export const brandLogoKeyPrefix = (customerId: string): string => `brand-logos/${customerId}-`;

/** Link logo hợp lệ cho nhãn của khách `customerId`: đúng tệp do /api/upload-brand-logo tạo cho khách đó. Trống → null. */
export function cleanBrandLogoUrl(raw: unknown, publicBase: string | undefined, customerId: string): { value: string | null } | { error: string } {
  if (raw === null || raw === undefined || raw === "") return { value: null };
  if (typeof raw !== "string" || !publicBase) return { error: CLIENT_CREATE_MSG.logoInvalid };
  const prefix = `${publicBase}/${brandLogoKeyPrefix(customerId)}`;
  if (!raw.startsWith(prefix) || !/^\d+-[A-Za-z0-9._-]+$/.test(raw.slice(prefix.length))) return { error: CLIENT_CREATE_MSG.logoInvalid };
  return { value: raw };
}
