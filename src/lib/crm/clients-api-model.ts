// OGS-169 — hợp đồng API /api/v1/clients (snake_case) ↔ đầu vào action / lõi (camelCase), dữ liệu trả về, mã HTTP theo câu lỗi.
// THUẦN — test: clients-api-model.test.ts. Trường lạ → 400 nói rõ tên trường; giá trị sai → 422 (kiểm ở đây hoặc ở action dùng chung).

import { API_MSG } from "@/lib/tasks/task-api-model";
import { CLIENT_STATUS_MSG, isClientStatus, type ClientStatusValue } from "@/lib/crm/client-status-model";
import { TASK_AREA_MSG } from "@/lib/tasks/task-area-model";
import { WORK_VIEW_MSG } from "@/lib/tasks/work-view-model";

// ---------- Hằng ----------

export const BRAND_CHANNELS = ["SHOPEE", "TIKTOK_SHOP", "LAZADA", "FACEBOOK", "WEBSITE", "ZALO", "OTHERS"] as const;
export type BrandChannelValue = (typeof BRAND_CHANNELS)[number];
export const isBrandChannel = (v: unknown): v is BrandChannelValue => typeof v === "string" && (BRAND_CHANNELS as readonly string[]).includes(v);

export const CONTACT_TYPES = ["COMMERCIAL", "FINANCE"] as const;
export type ContactTypeValue = (typeof CONTACT_TYPES)[number];
export const isContactType = (v: unknown): v is ContactTypeValue => typeof v === "string" && (CONTACT_TYPES as readonly string[]).includes(v);

export const LOGO_URL_MAX = 1000;

/** Câu lỗi (đã đăng ký ở src/i18n/server-error-sources.ts). */
export const CLIENT_API_MSG = {
  channelsInvalid: "Kênh bán không hợp lệ — chỉ nhận SHOPEE, TIKTOK_SHOP, LAZADA, FACEBOOK, WEBSITE, ZALO, OTHERS",
  contactTypeRequired: "Chọn loại đầu mối: COMMERCIAL hoặc FINANCE",
  logoUrlInvalid: "Link logo phải bắt đầu bằng http:// hoặc https:// (tối đa 1000 ký tự)",
  industryNotFound: "Ngành không tồn tại hoặc đã ngừng dùng",
  picNotFound: "Người phụ trách không tồn tại hoặc không thuộc space khách hàng",
  spaceRequired: "Bạn ở nhiều space khách hàng — gửi kèm space_id",
  noClientsSpace: "Bạn chưa xem được khách ở space CRM nào — nhờ Owner space CRM thêm bạn vào space",
  fieldType: "Giá trị của trường {field} không hợp lệ",
  queryInvalid: "Tham số tìm kiếm không hợp lệ",
} as const;

// ---------- Thân yêu cầu ----------

/** Trường khách: tên API → tên đầu vào createCustomer / updateCustomer (src/actions/crm.ts). */
const CLIENT_RENAME: Readonly<Record<string, string>> = {
  name: "name",
  status: "status",
  cancel_reason: "cancelReason",
  pic_id: "ownerId",
  industry_id: "industryId",
  legal_name: "invoiceName",
  tax_id: "taxCode",
  address: "billingAddress",
  billing_email: "billingEmail",
  payment_term: "paymentTerm",
  team_id: "teamId",
  legal_entity: "legalEntity",
};

export const CLIENT_PATCH_FIELDS: readonly string[] = Object.keys(CLIENT_RENAME);
export const CLIENT_CREATE_FIELDS: readonly string[] = [...CLIENT_PATCH_FIELDS, "space_id"];

/** Trường chữ (null = xoá) — kiểu sai → 422 nói rõ trường. */
const CLIENT_TEXT_FIELDS = new Set(["name", "cancel_reason", "pic_id", "industry_id", "legal_name", "tax_id", "address", "billing_email", "team_id", "legal_entity", "space_id"]);

const typeError = (field: string) => ({ status: 422 as const, error: CLIENT_API_MSG.fieldType.replace("{field}", field) });

export type ClientMapResult = { input: Record<string, unknown> } | { status: 400 | 422; error: string };

function mapClientBody(body: Record<string, unknown>, allowed: readonly string[], mode: "create" | "update"): ClientMapResult {
  const input: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (!allowed.includes(key)) return { status: 400, error: API_MSG.unknownField.replace("{field}", key) };
    if (key === "status") {
      if (!isClientStatus(value)) return { status: 422, error: CLIENT_STATUS_MSG.statusInvalid };
    } else if (key === "payment_term") {
      if (value !== null && (typeof value !== "number" || !Number.isFinite(value))) return typeError(key);
    } else if (CLIENT_TEXT_FIELDS.has(key) && value !== null && typeof value !== "string") {
      return typeError(key);
    }
    if (mode === "create" && value === null) continue;
    if (key === "space_id") input.spaceId = value;
    else input[CLIENT_RENAME[key]] = value;
  }
  return { input };
}

/** Thân POST /api/v1/clients → đầu vào createCustomer (+ spaceId nếu gửi). */
export function clientCreateInput(body: Record<string, unknown>): ClientMapResult {
  return mapClientBody(body, CLIENT_CREATE_FIELDS, "create");
}

/** Thân PATCH /api/v1/clients/:id → đầu vào updateCustomer (null = xoá giá trị). */
export function clientPatchInput(body: Record<string, unknown>): ClientMapResult {
  return mapClientBody(body, CLIENT_PATCH_FIELDS, "update");
}

export const CONTACT_FIELDS: readonly string[] = ["name", "role", "phone", "email", "type", "is_primary"];

/**
 * Thân POST /api/v1/clients/:id/contacts → đầu vào contactInputSchema. `role` = chức danh (chữ tự do); `type` bắt buộc (COMMERCIAL /
 * FINANCE). Đầu mối tạo qua API luôn còn hiệu lực.
 */
export function contactCreateInput(body: Record<string, unknown>): ClientMapResult {
  for (const key of Object.keys(body)) {
    if (!CONTACT_FIELDS.includes(key)) return { status: 400, error: API_MSG.unknownField.replace("{field}", key) };
  }
  if (!isContactType(body.type)) return { status: 422, error: CLIENT_API_MSG.contactTypeRequired };
  for (const key of ["name", "role", "phone", "email"]) {
    if (body[key] !== undefined && body[key] !== null && typeof body[key] !== "string") return typeError(key);
  }
  if (body.is_primary !== undefined && typeof body.is_primary !== "boolean") return typeError("is_primary");
  return {
    input: {
      fullName: body.name ?? "",
      title: body.role ?? null,
      phone: body.phone ?? null,
      email: body.email ?? null,
      type: body.type,
      isPrimary: body.is_primary ?? false,
      isActive: true,
    },
  };
}

export const BRAND_FIELDS: readonly string[] = ["name", "industry_id", "channels", "pic_id", "logo_url"];

export interface BrandCreateInput {
  name: unknown;
  industryId: string | null;
  channels: BrandChannelValue[];
  picId: string | null;
  logoUrl: string | null;
}

const isHttpUrl = (v: string) => /^https?:\/\/\S+$/i.test(v);

/** Thân POST /api/v1/clients/:id/brands. Tên kiểm ở cleanBrandName (OGS-171); kênh lạ / link logo sai → 422. Kênh trùng gộp 1. */
export function brandCreateInput(body: Record<string, unknown>): { input: BrandCreateInput } | { status: 400 | 422; error: string } {
  for (const key of Object.keys(body)) {
    if (!BRAND_FIELDS.includes(key)) return { status: 400, error: API_MSG.unknownField.replace("{field}", key) };
  }
  for (const key of ["industry_id", "pic_id", "logo_url"]) {
    if (body[key] !== undefined && body[key] !== null && typeof body[key] !== "string") return typeError(key);
  }
  const rawChannels = body.channels ?? [];
  if (!Array.isArray(rawChannels) || !rawChannels.every(isBrandChannel)) return { status: 422, error: CLIENT_API_MSG.channelsInvalid };
  const logo = typeof body.logo_url === "string" ? body.logo_url.trim() : "";
  if (logo && (logo.length > LOGO_URL_MAX || !isHttpUrl(logo))) return { status: 422, error: CLIENT_API_MSG.logoUrlInvalid };
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return {
    input: {
      name: body.name,
      industryId: text(body.industry_id),
      channels: BRAND_CHANNELS.filter((c) => (rawChannels as string[]).includes(c)),
      picId: text(body.pic_id),
      logoUrl: logo || null,
    },
  };
}

// ---------- Tham số GET /api/v1/clients ----------

export interface ClientListQuery {
  spaceId: string | null;
  status: ClientStatusValue | null;
  q: string | null;
  limit: number;
  offset: number;
}

export const CLIENT_LIST_LIMIT_DEFAULT = 100;
export const CLIENT_LIST_LIMIT_MAX = 500;

/** ?space_id=&status=&q=&limit=&offset= — sai → 422. */
export function parseClientListQuery(params: URLSearchParams): { input: ClientListQuery } | { status: 422; error: string } {
  const status = params.get("status");
  if (status !== null && status !== "" && !isClientStatus(status)) return { status: 422, error: CLIENT_STATUS_MSG.statusInvalid };
  const int = (name: string, fallback: number, max: number): number | null => {
    const raw = params.get(name);
    if (raw === null || raw === "") return fallback;
    if (!/^\d+$/.test(raw)) return null;
    return Math.min(Number(raw), max);
  };
  const limit = int("limit", CLIENT_LIST_LIMIT_DEFAULT, CLIENT_LIST_LIMIT_MAX);
  const offset = int("offset", 0, 1_000_000);
  if (limit === null || offset === null || limit === 0) return { status: 422, error: CLIENT_API_MSG.queryInvalid };
  const q = params.get("q")?.trim().slice(0, 200) || null;
  return { input: { spaceId: params.get("space_id") || null, status: (status || null) as ClientStatusValue | null, q, limit, offset } };
}

// ---------- Dữ liệu trả về ----------

type Ref = { id: string; name: string } | null;

export interface ClientDtoSource {
  id: string;
  code: string | null;
  name: string;
  status: ClientStatusValue;
  cancelReason: string | null;
  spaceId: string;
  ownerId: string | null;
  owner: Ref;
  industryId: string | null;
  industry: Ref;
  teamId: string | null;
  team: Ref;
  legalEntity: string | null;
  billingEmail: string | null;
  paymentTerm: number | null;
  /** 3 trường hoá đơn — chỉ có khi người xem có quyền "customer.billing.view". */
  invoiceName?: string | null;
  taxCode?: string | null;
  billingAddress?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Khách → JSON snake_case. `canViewBilling` = false → KHÔNG có khoá legal_name / tax_id / address (spec AC6 — giống màn hiện tại: 3 trường
 * hoá đơn ẩn với người không có quyền xem hoá đơn).
 */
export function clientDto(c: ClientDtoSource, canViewBilling: boolean): Record<string, unknown> {
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    status: c.status,
    cancel_reason: c.cancelReason,
    space_id: c.spaceId,
    pic_id: c.ownerId,
    pic: c.owner,
    industry_id: c.industryId,
    industry: c.industry,
    team_id: c.teamId,
    team: c.team,
    legal_entity: c.legalEntity,
    ...(canViewBilling ? { legal_name: c.invoiceName ?? null, tax_id: c.taxCode ?? null, address: c.billingAddress ?? null } : {}),
    billing_email: c.billingEmail,
    payment_term: c.paymentTerm,
    created_at: c.createdAt.toISOString(),
    updated_at: c.updatedAt.toISOString(),
  };
}

export interface ContactDtoSource {
  id: string;
  fullName: string;
  title: string | null;
  phone: string | null;
  email: string | null;
  type: ContactTypeValue | null;
  isPrimary: boolean;
  isActive: boolean;
  createdAt: Date;
}

export function contactDto(c: ContactDtoSource): Record<string, unknown> {
  return {
    id: c.id,
    name: c.fullName,
    role: c.title,
    phone: c.phone,
    email: c.email,
    type: c.type,
    is_primary: c.isPrimary,
    is_active: c.isActive,
    created_at: c.createdAt.toISOString(),
  };
}

export interface BrandDtoSource {
  id: string;
  customerId: string;
  name: string;
  industryId: string | null;
  industry: Ref;
  channels: BrandChannelValue[];
  picId: string | null;
  pic: Ref;
  logoUrl: string | null;
  archivedAt: Date | null;
  createdAt: Date;
}

export function brandDto(b: BrandDtoSource): Record<string, unknown> {
  return {
    id: b.id,
    client_id: b.customerId,
    name: b.name,
    industry_id: b.industryId,
    industry: b.industry,
    channels: b.channels,
    pic_id: b.picId,
    pic: b.pic,
    logo_url: b.logoUrl,
    archived: b.archivedAt !== null,
    created_at: b.createdAt.toISOString(),
  };
}

// ---------- Mã HTTP theo câu lỗi ----------

/** Cùng câu CUSTOMER_NOT_FOUND ở customer-access.ts (file server-only — không import được vào file thuần). */
export const CUSTOMER_NOT_FOUND_MSG = "Khách hàng không tồn tại hoặc đã bị xoá";

const NOT_FOUND: ReadonlySet<string> = new Set([CUSTOMER_NOT_FOUND_MSG, TASK_AREA_MSG.brandNotFound]);
const CONFLICT: ReadonlySet<string> = new Set([TASK_AREA_MSG.brandDuplicate]);
const FORBIDDEN: ReadonlySet<string> = new Set([
  CLIENT_STATUS_MSG.createDenied,
  CLIENT_STATUS_MSG.readOnly,
  CLIENT_API_MSG.noClientsSpace,
  WORK_VIEW_MSG.customerTeamDenied,
  WORK_VIEW_MSG.customerDenied,
  API_MSG.crossSite,
]);
const DUPLICATE_NAME_PREFIX = "Đã có khách tên này:";

/**
 * Câu lỗi nghiệp vụ của API khách → mã HTTP: 401 hết phiên · 403 thiếu quyền · 404 không thấy khách / nhãn · 409 trùng tên (khách / nhãn) ·
 * còn lại 422 (dữ liệu không hợp lệ: trạng thái lạ, thiếu lý do hủy, thiếu điều kiện Active, id không tồn tại, kênh lạ…).
 */
export function clientApiErrorStatus(message: string): number {
  if (message === "Unauthorized" || message === "Account is locked") return 401;
  if (FORBIDDEN.has(message) || /^Bạn (chưa được cấp quyền|không có quyền|chưa có quyền|chỉ |chưa được quyền|không phải thành viên)/.test(message)) return 403;
  if (/cần quyền/.test(message)) return 403;
  if (NOT_FOUND.has(message)) return 404;
  if (CONFLICT.has(message) || message.startsWith(DUPLICATE_NAME_PREFIX)) return 409;
  return 422;
}
