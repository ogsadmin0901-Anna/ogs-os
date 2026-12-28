// OGS-368 — luật THUẦN của form Tạo dự án (Create Studio V3, #project) — dùng ở giao diện (project-create-studio.tsx), server action
// (src/actions/project-studio.ts) và test. Máy chủ vẫn kiểm lại mọi luật (project-issue-model.ts / createProject).
//
//  - Dự án khách: Khách hàng, Nhãn hàng (lọc theo khách), Tên, Dịch vụ, PIC (mặc định người tạo), Ngày bắt đầu + kết thúc (bắt buộc) và khối
//    «Điều kiện cấp PRJ»: báo giá CEO đã duyệt đúng phiên bản của Nhãn + email khách đồng ý (xác nhận đã ghi, hoặc dán link). Chưa đủ báo giá +
//    email → khung cam #gate, nút Tạo khoá.
//  - Dự án nội bộ: không Khách / Nhãn, không có khối «Điều kiện cấp PRJ» (AC8).
//  - Khối gập «KPI, ngân sách & tài liệu» (chế độ Đầy đủ): Target NMV / Ngân sách đã duyệt chỉ đọc; Working link, Ghi chú triển khai.

import { PROJECT_NAME_MAX, PROJECT_NOTE_MAX, WORKING_LINK_MAX, httpUrlOf, type ProjectIssueField } from "@/lib/projects/project-issue-model";

/** Email xác nhận của khách: chưa có · (xác nhận đã ghi) · dán link. */
export type ProjectStudioConsent = "none" | "recorded" | "paste";

export interface ProjectStudioDraft {
  internal: boolean;
  customerId: string;
  brandId: string;
  name: string;
  serviceId: string;
  ownerId: string;
  /** YYYY-MM-DD ("" = chưa chọn). */
  startDate: string;
  endDate: string;
  quoteId: string;
  consent: ProjectStudioConsent;
  emailLink: string;
  workingLink: string;
  note: string;
}

export type ProjectStudioField = Exclude<keyof ProjectStudioDraft, "internal" | "consent">;

/** Khối chứa ô — lỗi ở khối gập thì mở chế độ Đầy đủ + mở khối. */
export const PROJECT_STUDIO_SECTION: Record<ProjectStudioField, "main" | "gate" | "details"> = {
  customerId: "main",
  brandId: "main",
  name: "main",
  serviceId: "main",
  ownerId: "main",
  startDate: "main",
  endDate: "main",
  quoteId: "gate",
  emailLink: "gate",
  workingLink: "details",
  note: "details",
};

/** Thứ tự ô trên form (lỗi đầu tiên được focus). */
export const PROJECT_STUDIO_FIELDS: readonly ProjectStudioField[] = [
  "customerId",
  "brandId",
  "name",
  "serviceId",
  "ownerId",
  "startDate",
  "endDate",
  "quoteId",
  "emailLink",
  "workingLink",
  "note",
];

export const PROJECT_STUDIO_MAX = { name: PROJECT_NAME_MAX, note: PROJECT_NOTE_MAX, link: WORKING_LINK_MAX } as const;

/** Mã lỗi ô → khoá chữ `components.createStudio.project.loi.<mã>`. */
export type ProjectStudioErrorCode =
  | "chonKhach"
  | "chonNhan"
  | "nhapTen"
  | "tenDai"
  | "chonDichVu"
  | "chonPic"
  | "chonNgayBatDau"
  | "chonNgayKetThuc"
  | "ketThucTruocBatDau"
  | "linkEmailSai"
  | "workingLinkSai"
  | "ghiChuDai";

export function emptyProjectStudioDraft(defaults: { ownerId: string; customerId?: string; internal?: boolean }): ProjectStudioDraft {
  return {
    internal: defaults.internal ?? false,
    customerId: defaults.customerId ?? "",
    brandId: "",
    name: "",
    serviceId: "",
    ownerId: defaults.ownerId,
    startDate: "",
    endDate: "",
    quoteId: "",
    consent: "none",
    emailLink: "",
    workingLink: "",
    note: "",
  };
}

export const isProjectStudioDirty = (draft: ProjectStudioDraft, initial: ProjectStudioDraft): boolean =>
  (Object.keys(draft) as (keyof ProjectStudioDraft)[]).some((k) => draft[k] !== initial[k]);

const cleanName = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Lỗi từng ô trước khi gửi (không gồm báo giá / email: khung #gate lo — nút Tạo đã khoá khi chưa đủ). Link email đã dán mà sai dạng thì báo
 * dưới ô Link email.
 */
export function projectStudioErrors(draft: ProjectStudioDraft): Partial<Record<ProjectStudioField, ProjectStudioErrorCode>> {
  const out: Partial<Record<ProjectStudioField, ProjectStudioErrorCode>> = {};
  if (!draft.internal) {
    if (!draft.customerId) out.customerId = "chonKhach";
    if (!draft.brandId) out.brandId = "chonNhan";
  }
  const name = cleanName(draft.name);
  if (!name) out.name = "nhapTen";
  else if (name.length > PROJECT_NAME_MAX) out.name = "tenDai";
  if (!draft.serviceId) out.serviceId = "chonDichVu";
  if (!draft.ownerId) out.ownerId = "chonPic";
  if (!draft.startDate) out.startDate = "chonNgayBatDau";
  if (!draft.endDate) out.endDate = "chonNgayKetThuc";
  else if (draft.startDate && draft.endDate < draft.startDate) out.endDate = "ketThucTruocBatDau";
  if (!draft.internal && draft.consent === "paste" && draft.emailLink.trim() && !httpUrlOf(draft.emailLink, 2000)) out.emailLink = "linkEmailSai";
  if (draft.workingLink.trim() && !httpUrlOf(draft.workingLink, WORKING_LINK_MAX)) out.workingLink = "workingLinkSai";
  if (draft.note.trim().length > PROJECT_NOTE_MAX) out.note = "ghiChuDai";
  return out;
}

export function firstProjectStudioError(errors: Partial<Record<ProjectStudioField, unknown>>): ProjectStudioField | null {
  return PROJECT_STUDIO_FIELDS.find((f) => errors[f]) ?? null;
}

/** Báo giá CEO đã duyệt đang dùng của Nhãn (ô «Báo giá đã được duyệt»). */
export interface ProjectStudioQuote {
  id: string;
  version: number;
  /** Xác nhận báo giá đã ghi sẵn link email → được chọn «(xác nhận đã ghi)». */
  recordedEmail: boolean;
  /** PRJ đã cấp theo xác nhận của báo giá này (bấm Tạo → mở PRJ cũ). */
  issuedProject: { id: string; code: string | null; href: string } | null;
}

/**
 * Đủ điều kiện cấp PRJ trên form (khung #gate ẩn, nút Tạo mở): dự án nội bộ, hoặc đã chọn đúng báo giá CEO đã duyệt của Nhãn + email khách
 * đồng ý (xác nhận đã ghi có link, hoặc link http(s) vừa dán).
 */
export function projectStudioGateOk(draft: ProjectStudioDraft, quote: ProjectStudioQuote | null): boolean {
  if (draft.internal) return true;
  if (!quote || draft.quoteId !== quote.id) return false;
  if (draft.consent === "recorded") return quote.recordedEmail;
  if (draft.consent === "paste") return !!httpUrlOf(draft.emailLink, 2000);
  return false;
}

/** Ô của form ứng với ô API máy chủ báo lỗi (lỗi máy chủ hiện ngay dưới ô sai). */
export function studioFieldOfApi(field: ProjectIssueField | null): ProjectStudioField | null {
  switch (field) {
    case "client_id":
      return "customerId";
    case "brand_id":
      return "brandId";
    case "name":
      return "name";
    case "service_category_id":
    case "services":
      return "serviceId";
    case "owner_id":
      return "ownerId";
    case "start_date":
      return "startDate";
    case "end_date":
      return "endDate";
    case "quote_id":
    case "quote_version":
      return "quoteId";
    case "email_url":
      return "emailLink";
    case "working_link":
      return "workingLink";
    case "note":
      return "note";
    default:
      return null;
  }
}

/** Thân yêu cầu Tạo Project có Client (cùng dạng POST /api/v1/projects). «(xác nhận đã ghi)» → không gửi email_url (máy chủ dùng link đã ghi). */
export function clientProjectBodyOf(draft: ProjectStudioDraft, quote: ProjectStudioQuote | null): Record<string, unknown> {
  return {
    client_id: draft.customerId,
    brand_id: draft.brandId,
    name: cleanName(draft.name),
    service_category_id: draft.serviceId,
    owner_id: draft.ownerId || null,
    start_date: draft.startDate,
    end_date: draft.endDate,
    quote_id: draft.quoteId,
    quote_version: quote && quote.id === draft.quoteId ? quote.version : null,
    email_url: draft.consent === "paste" ? draft.emailLink.trim() : null,
    working_link: draft.workingLink.trim() || null,
    note: draft.note.trim(),
  };
}
