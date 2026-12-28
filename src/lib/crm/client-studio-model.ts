// OGS-367 — form Tạo khách hàng của Create Studio V3 (drawer dùng chung, src/components/create-studio). THUẦN (trình duyệt + máy chủ + test:
// client-studio-model.test.ts). Ô theo mapping OGS-366 mục 6.1 (Anna chốt 28/12):
//  - Tạo nhanh: Tên khách (bắt buộc) · Ngành · Nguồn khách · PIC nội bộ · Nhãn hàng đầu tiên (cần quyền tạo nhãn).
//  - Đầy đủ thêm 2 khối: "Pháp nhân & thông tin liên hệ" (Tên công ty pháp lý, MST, Đầu mối, Email, Điện thoại, Địa chỉ, Website) và
//    "Tags & ghi chú". Đổi chế độ không mất dữ liệu — mọi ô đã nhập đều được gửi khi lưu.
//  - Trùng tên: chặn (như mọi nơi tạo khách). Trùng MST: chỉ cảnh báo, người dùng bấm "Vẫn tạo" → gửi confirmDuplicateTaxCode.
//  - Khoá chống trùng: mỗi lần mở form 1 khoá; lưu trên máy chủ dạng "client:<khoá>" ở bảng idempotency_key (chung với tạo việc).

import { isValidEmail, isValidWebsite, normalizeContactPhone } from "@/lib/crm/customer-info-model";
import { BRAND_NAME_MAX, normalizeIdempotencyKey } from "@/lib/tasks/task-area-model";

export type ClientStudioMode = "quick" | "full";

export interface ClientStudioDraft {
  name: string;
  industryId: string;
  leadSourceId: string;
  /** "" = Chưa gán. */
  picId: string;
  brandName: string;
  legalEntity: string;
  taxCode: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  address: string;
  website: string;
  tags: string;
  notes: string;
}

export type ClientStudioField = keyof ClientStudioDraft;

/** Độ dài tối đa từng ô (khớp cột DB: tên 200, pháp nhân 300, MST 50, website 500, tags 500, nhãn 120, đầu mối 200 / 200 / 50). */
export const CLIENT_STUDIO_MAX: Readonly<Record<ClientStudioField, number>> = {
  name: 200,
  industryId: 40,
  leadSourceId: 40,
  picId: 40,
  brandName: BRAND_NAME_MAX,
  legalEntity: 300,
  taxCode: 50,
  contactName: 200,
  contactEmail: 200,
  contactPhone: 50,
  address: 2000,
  website: 500,
  tags: 500,
  notes: 10_000,
};

const FIELDS = Object.keys(CLIENT_STUDIO_MAX) as ClientStudioField[];

/** Ô thuộc khối nào: chế độ Tạo nhanh chỉ hiện khối "main"; 2 khối còn lại chỉ ở Đầy đủ. */
export type ClientStudioSection = "main" | "legal" | "tags";

export const CLIENT_STUDIO_SECTION: Readonly<Record<ClientStudioField, ClientStudioSection>> = {
  name: "main",
  industryId: "main",
  leadSourceId: "main",
  picId: "main",
  brandName: "main",
  legalEntity: "legal",
  taxCode: "legal",
  contactName: "legal",
  contactEmail: "legal",
  contactPhone: "legal",
  address: "legal",
  website: "legal",
  tags: "tags",
  notes: "tags",
};

export function emptyClientStudioDraft(picId = ""): ClientStudioDraft {
  return {
    name: "",
    industryId: "",
    leadSourceId: "",
    picId,
    brandName: "",
    legalEntity: "",
    taxCode: "",
    contactName: "",
    contactEmail: "",
    contactPhone: "",
    address: "",
    website: "",
    tags: "",
    notes: "",
  };
}

/** Đã nhập gì khác form mới mở chưa (đóng drawer khi còn dữ liệu → hỏi xác nhận). PIC mặc định không tính. */
export function isClientStudioDirty(draft: ClientStudioDraft, initial: ClientStudioDraft): boolean {
  return FIELDS.some((f) => draft[f].trim() !== initial[f].trim());
}

/** Dữ liệu máy khách gửi → nháp sạch: chỉ chuỗi, cắt khoảng trắng 2 đầu, cắt theo độ dài tối đa. */
export function clientStudioDraftOf(raw: unknown): ClientStudioDraft {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const out = emptyClientStudioDraft();
  for (const f of FIELDS) {
    const v = r[f];
    out[f] = typeof v === "string" ? v.trim().slice(0, CLIENT_STUDIO_MAX[f]) : "";
  }
  return out;
}

export type ClientStudioErrorCode = "nameRequired" | "contactNameRequired" | "emailInvalid" | "phoneInvalid" | "websiteInvalid" | "brandNameTooLong";

/**
 * Lỗi theo từng ô (hiện ngay dưới ô) — rỗng = gửi được. Đầu mối chỉ lưu khi có Họ tên: nhập Email / Điện thoại mà trống Đầu mối → báo ở ô
 * Đầu mối. `canBrand` = false → bỏ qua ô Nhãn (ô bị ẩn, máy chủ không tạo nhãn).
 */
export function clientStudioErrors(d: ClientStudioDraft, opts: { canBrand: boolean } = { canBrand: true }): Partial<Record<ClientStudioField, ClientStudioErrorCode>> {
  const errors: Partial<Record<ClientStudioField, ClientStudioErrorCode>> = {};
  if (!d.name.trim()) errors.name = "nameRequired";
  if (opts.canBrand && d.brandName.replace(/\s+/g, " ").trim().length > BRAND_NAME_MAX) errors.brandName = "brandNameTooLong";
  if (!d.contactName.trim() && (d.contactEmail.trim() || d.contactPhone.trim())) errors.contactName = "contactNameRequired";
  if (d.contactEmail.trim() && !isValidEmail(d.contactEmail)) errors.contactEmail = "emailInvalid";
  if (d.contactPhone.trim() && normalizeContactPhone(d.contactPhone) === null) errors.contactPhone = "phoneInvalid";
  if (d.website.trim() && !isValidWebsite(d.website)) errors.website = "websiteInvalid";
  return errors;
}

/** Ô lỗi đầu tiên theo thứ tự trên form (để đưa con trỏ tới). */
export function firstErrorField(errors: Partial<Record<ClientStudioField, unknown>>): ClientStudioField | null {
  return FIELDS.find((f) => errors[f]) ?? null;
}

/** Tags gõ "VIP,  enterprise ," → "VIP, enterprise" (bỏ ô trống, bỏ trùng không phân biệt hoa thường). */
export function normalizeTags(raw: string): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const tag = part.replace(/\s+/g, " ").trim();
    const key = tag.toLocaleLowerCase("vi");
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out.join(", ");
}

/** MST để so trùng: bỏ mọi ký tự không phải chữ / số, chữ thường ("0101 234-567" ≡ "0101234567"). */
export function normalizeTaxCode(raw: string): string {
  return raw.toLowerCase().replace(/[^0-9a-z]/g, "");
}

export const CLIENT_IDEMPOTENCY_PREFIX = "client:";
/** Khoá lưu tối đa 100 ký tự (cột idempotency_key.key) → khoá form tối đa 100 − độ dài tiền tố. */
export const CLIENT_IDEMPOTENCY_KEY_MAX = 100 - CLIENT_IDEMPOTENCY_PREFIX.length;

/** Khoá form → khoá lưu ("client:<khoá>"). Trống → null (không chống trùng); sai dạng / quá dài → "invalid". */
export function clientIdempotencyStoreKey(raw: unknown): string | null | "invalid" {
  const key = normalizeIdempotencyKey(raw);
  if (key === null || key === "invalid") return key;
  return key.length > CLIENT_IDEMPOTENCY_KEY_MAX ? "invalid" : `${CLIENT_IDEMPOTENCY_PREFIX}${key}`;
}

/** Khách cũ trùng (tên / MST) — form hiện tên + link mở khách. */
export interface ClientStudioDuplicate {
  id: string;
  name: string;
  code: string | null;
}

export type ClientStudioResult =
  | { ok: true; id: string; code: string | null; reused: boolean }
  | { ok: false; duplicateName: ClientStudioDuplicate }
  | { ok: false; duplicateTaxCode: ClientStudioDuplicate };

/** Dữ liệu cho form (máy chủ nạp khi mở drawer). Danh sách lấy từ dữ liệu OS thật của space Clients. */
export interface ClientStudioFormData {
  spaceId: string;
  industries: { id: string; name: string }[];
  leadSources: { id: string; name: string }[];
  /** Người nhận được khách (thành viên space, không bot / khoá). */
  people: { id: string; name: string }[];
  /** PIC mặc định: người tạo nếu nhận được khách, không thì "" (Chưa gán). */
  defaultPicId: string;
  /** Có quyền tạo nhãn (brand.create) — không có thì ẩn ô Nhãn hàng đầu tiên. */
  canBrand: boolean;
  /** Có quyền ghi MST / địa chỉ (customer.billing.view) — không có thì 2 ô khoá. */
  canBilling: boolean;
}

/** Một khoá chống trùng mới cho 1 lần mở form (UUID khi trình duyệt có, không thì thời gian + số ngẫu nhiên). */
export function newClientStudioKey(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
