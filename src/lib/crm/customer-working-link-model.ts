// OGS-271 — tab "Working link" của màn Khách hàng: link file làm việc (Drive, Sheet, Slides…) của từng khách, như bảng "Working link" ở
// Notion OGS | Clients. THUẦN (server + client + test) — test: customer-working-link-model.test.ts. Lớp DB: customer-working-link-server.ts.
// Thao tác ghi: src/actions/customer-working-links.ts. Mọi luật quyền kiểm Ở MÁY CHỦ mỗi lượt (giao diện chỉ ẩn nút).
//  - Chữ Type / Source / Status giữ đúng tiếng Anh như Notion (không dịch).
//  - Quyền (spec mục 8, PO chốt 26/12) — luôn kèm điều kiện "xem được khách" (phạm vi vai customerViewWhere, kiểm ở máy chủ):
//      Xem dòng External: ai xem được khách. Xem dòng Internal: CEO, PIC của khách (ownerId), người thêm dòng — Finance / Manager / Admin
//      không phải 3 nhóm này thì không thấy.
//      Thêm: ai xem được khách, trừ Finance. Sửa / đổi trạng thái: người thêm, PIC, CEO, Manager. Xoá: người thêm, CEO, Admin (vai quản trị
//      hệ thống). Sửa / đổi trạng thái / xoá đều cần xem được dòng đó.
//  - Mặc định chỉ hiện dòng Active; lọc Type / Source / Status ở trình duyệt (máy chủ đã cắt dòng Internal người xem không được thấy).

import type { Prisma } from "@prisma/client";

export const WORKING_LINK_TYPES = ["SALES_PLAN_PL", "CONTRACT", "QUOTATION", "MARKET_RESEARCH", "BRIEF", "REPORT"] as const;
export type WorkingLinkType = (typeof WORKING_LINK_TYPES)[number];

export const WORKING_LINK_SOURCES = ["INTERNAL", "EXTERNAL_OGS_PMAX", "EXTERNAL_OGS_PMAX_CLIENT"] as const;
export type WorkingLinkSource = (typeof WORKING_LINK_SOURCES)[number];

export const WORKING_LINK_STATUSES = ["ACTIVE", "CLOSED"] as const;
export type WorkingLinkStatus = (typeof WORKING_LINK_STATUSES)[number];

// i18n-ignore — chữ giữ đúng như Notion (Anna chốt), không dịch theo ngôn ngữ.
export const WORKING_LINK_TYPE_LABEL: Readonly<Record<WorkingLinkType, string>> = {
  SALES_PLAN_PL: "Sales Plan P&L",
  CONTRACT: "Contract",
  QUOTATION: "Quotation",
  MARKET_RESEARCH: "Market Research",
  BRIEF: "Brief",
  REPORT: "Report",
};

export const WORKING_LINK_SOURCE_LABEL: Readonly<Record<WorkingLinkSource, string>> = {
  INTERNAL: "Internal",
  EXTERNAL_OGS_PMAX: "External OGS x Pmax",
  EXTERNAL_OGS_PMAX_CLIENT: "External OGS x Pmax x Client",
};

export const WORKING_LINK_STATUS_LABEL: Readonly<Record<WorkingLinkStatus, string>> = {
  ACTIVE: "Active",
  CLOSED: "Closed",
};

export const isWorkingLinkType = (v: unknown): v is WorkingLinkType => typeof v === "string" && (WORKING_LINK_TYPES as readonly string[]).includes(v);
export const isWorkingLinkSource = (v: unknown): v is WorkingLinkSource =>
  typeof v === "string" && (WORKING_LINK_SOURCES as readonly string[]).includes(v);
export const isWorkingLinkStatus = (v: unknown): v is WorkingLinkStatus =>
  typeof v === "string" && (WORKING_LINK_STATUSES as readonly string[]).includes(v);

export const WORKING_LINK_MSG = {
  nameRequired: "Cần nhập Name.",
  urlRequired: "Cần nhập URL.",
  urlInvalid: "URL phải bắt đầu bằng http:// hoặc https://",
  typeRequired: "Chọn ít nhất 1 Type.",
  sourceRequired: "Chọn Source.",
  statusInvalid: "Status không hợp lệ",
  notFound: "Không tìm thấy link này — tải lại trang",
  addDenied: "Tài chính chỉ xem Working link, không thêm được",
  editDenied: "Chỉ người thêm, PIC của khách, CEO hoặc Quản lý kinh doanh sửa được link này",
  deleteDenied: "Chỉ người thêm, CEO hoặc quản trị hệ thống xoá được link này",
} as const;

export const WORKING_LINK_NAME_MAX = 300;
export const WORKING_LINK_URL_MAX = 2048;

// ---------- Quyền ----------

/** Người gọi (vai lấy mới mỗi lượt ở máy chủ). */
export interface WorkingLinkActor {
  userId: string;
  /** Có vai CEO (v63_ceo…) — Admin hệ thống không tự tính là CEO ở đây. */
  isCeo: boolean;
  /** Vai quản trị hệ thống (User.role ADMIN hoặc role isAdmin). */
  isAdmin: boolean;
  /** Commercial Manager. */
  isManager: boolean;
  /** Finance (chỉ xem hồ sơ khách — isCustomerReadOnly). */
  isFinance: boolean;
}

export interface WorkingLinkFacts {
  source: WorkingLinkSource;
  createdById: string | null;
}

const isCreator = (actor: WorkingLinkActor, link: WorkingLinkFacts) => link.createdById !== null && link.createdById === actor.userId;
const isPic = (actor: WorkingLinkActor, customerOwnerId: string | null) => customerOwnerId !== null && customerOwnerId === actor.userId;

/** Thấy mọi dòng Internal của khách này (CEO hoặc PIC). Người thêm chỉ thấy dòng Internal của chính mình. */
export const seesAllInternal = (actor: WorkingLinkActor, customerOwnerId: string | null): boolean => actor.isCeo || isPic(actor, customerOwnerId);

/** Xem được 1 dòng (người gọi đã xem được khách). */
export function canSeeWorkingLink(actor: WorkingLinkActor, customerOwnerId: string | null, link: WorkingLinkFacts): boolean {
  if (link.source !== "INTERNAL") return true;
  return seesAllInternal(actor, customerOwnerId) || isCreator(actor, link);
}

/** Thêm dòng: ai xem được khách, trừ Finance. */
export const canAddWorkingLink = (actor: WorkingLinkActor): boolean => !actor.isFinance;

/** Sửa / đổi trạng thái: người thêm, PIC, CEO, Manager — phải xem được dòng. */
export function canEditWorkingLink(actor: WorkingLinkActor, customerOwnerId: string | null, link: WorkingLinkFacts): boolean {
  if (!canSeeWorkingLink(actor, customerOwnerId, link)) return false;
  return isCreator(actor, link) || isPic(actor, customerOwnerId) || actor.isCeo || actor.isManager;
}

/** Xoá: người thêm, CEO, Admin — phải xem được dòng (dòng Internal: Admin chỉ xoá khi cũng là CEO / PIC / người thêm). */
export function canDeleteWorkingLink(actor: WorkingLinkActor, customerOwnerId: string | null, link: WorkingLinkFacts): boolean {
  if (!canSeeWorkingLink(actor, customerOwnerId, link)) return false;
  return isCreator(actor, link) || actor.isCeo || actor.isAdmin;
}

/**
 * Điều kiện Prisma cắt dòng Internal ngay khi lấy danh sách (cùng luật canSeeWorkingLink). {} = thấy hết. Luôn gộp AND với customerId.
 */
export function workingLinkVisibleWhere(actor: WorkingLinkActor, customerOwnerId: string | null): Prisma.CustomerWorkingLinkWhereInput {
  if (seesAllInternal(actor, customerOwnerId)) return {};
  return { OR: [{ source: { not: "INTERNAL" } }, { createdById: actor.userId }] };
}

// ---------- Dữ liệu form ----------

export interface WorkingLinkDraft {
  name: string;
  url: string;
  types: string[];
  /** "" = chưa chọn. */
  source: string;
}

export interface WorkingLinkInput {
  name: string;
  url: string;
  types: WorkingLinkType[];
  source: WorkingLinkSource;
}

export type WorkingLinkField = "name" | "url" | "types" | "source";

/** Chỉ nhận link http(s) đầy đủ (có tên máy, không có khoảng trắng). Giữ nguyên link người dán (chỉ bỏ khoảng trắng 2 đầu). */
export function isHttpUrl(value: string): boolean {
  if (!/^https?:\/\/\S+$/i.test(value)) return false;
  try {
    const u = new URL(value);
    return (u.protocol === "http:" || u.protocol === "https:") && u.hostname.length > 0;
  } catch {
    return false;
  }
}

/** Lỗi từng ô của form (rỗng = hợp lệ). Thứ tự ô: Name, URL, Type, Source. */
export function workingLinkErrors(raw: unknown): Partial<Record<WorkingLinkField, string>> {
  const d = (typeof raw === "object" && raw !== null ? raw : {}) as Partial<Record<keyof WorkingLinkDraft, unknown>>;
  const errors: Partial<Record<WorkingLinkField, string>> = {};
  const name = typeof d.name === "string" ? d.name.trim() : "";
  if (!name) errors.name = WORKING_LINK_MSG.nameRequired;
  const url = typeof d.url === "string" ? d.url.trim() : "";
  if (!url) errors.url = WORKING_LINK_MSG.urlRequired;
  else if (url.length > WORKING_LINK_URL_MAX || !isHttpUrl(url)) errors.url = WORKING_LINK_MSG.urlInvalid;
  const types = Array.isArray(d.types) ? d.types : [];
  if (!types.some(isWorkingLinkType)) errors.types = WORKING_LINK_MSG.typeRequired;
  if (!isWorkingLinkSource(d.source)) errors.source = WORKING_LINK_MSG.sourceRequired;
  return errors;
}

/** Dữ liệu form → giá trị lưu (Type bỏ trùng, đúng thứ tự danh sách). Lỗi → câu lỗi của ô đầu tiên sai. */
export function parseWorkingLinkInput(raw: unknown): { value: WorkingLinkInput } | { error: string } {
  const errors = workingLinkErrors(raw);
  const first = errors.name ?? errors.url ?? errors.types ?? errors.source;
  if (first) return { error: first };
  const d = raw as WorkingLinkDraft;
  const picked = new Set(d.types.filter(isWorkingLinkType));
  return {
    value: {
      name: d.name.trim().slice(0, WORKING_LINK_NAME_MAX),
      url: d.url.trim(),
      types: WORKING_LINK_TYPES.filter((t) => picked.has(t)),
      source: d.source as WorkingLinkSource,
    },
  };
}

export const emptyWorkingLinkDraft = (): WorkingLinkDraft => ({ name: "", url: "", types: [], source: "" });

// ---------- Bảng + lọc ----------

/** 1 dòng gửi ra giao diện (đã cắt dòng Internal không được xem; cờ quyền tính ở máy chủ). */
export interface WorkingLinkRow {
  id: string;
  name: string;
  url: string;
  types: WorkingLinkType[];
  source: WorkingLinkSource;
  status: WorkingLinkStatus;
  createdByName: string | null;
  /** ISO. */
  createdAt: string;
  canEdit: boolean;
  canDelete: boolean;
}

/** Dữ liệu tab cho 1 khách (máy chủ → giao diện). */
export interface CustomerWorkingLinks {
  customer: { id: string; name: string; code: string | null };
  rows: WorkingLinkRow[];
  /** Người xem thêm được dòng (ai xem được khách, trừ Finance). */
  canAdd: boolean;
  /** Khách có hơn 500 dòng — chỉ gửi 500 dòng mới nhất. */
  truncated: boolean;
}

export interface WorkingLinkFilter {
  /** "" = mọi Type. */
  type: WorkingLinkType | "";
  /** "" = mọi Source. */
  source: WorkingLinkSource | "";
  /** "" = cả Active lẫn Closed. Mặc định Active (ẩn Closed). */
  status: WorkingLinkStatus | "";
}

export const DEFAULT_WORKING_LINK_FILTER: WorkingLinkFilter = { type: "", source: "", status: "ACTIVE" };

export function filterWorkingLinks<T extends Pick<WorkingLinkRow, "types" | "source" | "status">>(rows: readonly T[], f: WorkingLinkFilter): T[] {
  return rows.filter((r) => (f.status === "" || r.status === f.status) && (f.source === "" || r.source === f.source) && (f.type === "" || r.types.includes(f.type)));
}

/** Đang lọc khác mặc định (để hiện nút Xoá bộ lọc / câu "không có dòng khớp"). */
export const isWorkingLinkFiltered = (f: WorkingLinkFilter): boolean =>
  f.type !== DEFAULT_WORKING_LINK_FILTER.type || f.source !== DEFAULT_WORKING_LINK_FILTER.source || f.status !== DEFAULT_WORKING_LINK_FILTER.status;

/** Thứ tự dòng: mới thêm trước; cùng lúc → theo tên. */
export function compareWorkingLinks(a: Pick<WorkingLinkRow, "createdAt" | "name">, b: Pick<WorkingLinkRow, "createdAt" | "name">): number {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  return a.name.localeCompare(b.name, "vi");
}

/** Status kế tiếp khi bấm "Đổi trạng thái". */
export const nextWorkingLinkStatus = (s: WorkingLinkStatus): WorkingLinkStatus => (s === "ACTIVE" ? "CLOSED" : "ACTIVE");
