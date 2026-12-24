// OGS-247 — tab "Thông tin & Đầu mối" của màn Khách hàng V6.3 (Mockup Phần 3) + form Thêm đầu mối / Sửa thông tin khách (Anna chốt 24/12).
// THUẦN — test: clients-info-model.test.ts. Lớp DB: clients-info-server.ts. Thao tác ghi: src/actions/clients-screen.ts.
//  - Ô chọn khách KHÔNG có "Tất cả": đang chọn Tất cả (từ tab khác) → khách đầu tiên trong phạm vi (pickInfoCustomer).
//  - Trạng thái nhãn tự tính (G4): có dự án Status HĐ "Đang thực hiện" → Đang chạy, còn lại → Chuẩn bị.
//  - Form Sửa thông tin chỉ gồm các ô đang hiện ở tab (Tên khách, Pháp nhân, Mã số thuế, Địa chỉ, Email nhận hóa đơn, Điều khoản thanh toán,
//    PIC phía OGS); Mã CUS chỉ đọc. Ghi vào các trường khách đang có (không đổi bảng): Địa chỉ → billingAddress.
//  - Chỉ CEO và Commercial Manager sửa / thêm đầu mối (máy chủ kiểm lại). Mã số thuế, Địa chỉ chỉ người có quyền "Xem thông tin hoá đơn khách"
//    thấy / sửa (luật OGS-59 giữ nguyên) — không có quyền thì máy chủ không trả giá trị và không ghi.

import { RUNNING_CONTRACT_STATUS } from "@/lib/crm/clients-overview-model";
import { paymentTermDays } from "@/lib/crm/clients-create-model";

export type BrandRunState = "running" | "preparing";

/** G4: nhãn có ít nhất 1 dự án Status HĐ "Đang thực hiện" → Đang chạy; không thì Chuẩn bị. */
export function brandRunState(projectStatuses: readonly (string | null)[]): BrandRunState {
  return projectStatuses.some((s) => s === RUNNING_CONTRACT_STATUS) ? "running" : "preparing";
}

/** Khách hiện ở tab: id trên URL nếu trong phạm vi; không có / Tất cả → khách đầu tiên; id ngoài phạm vi → "forbidden". */
export function pickInfoCustomer(rows: readonly { id: string }[], requested: string | null): string | null | "forbidden" {
  if (requested) return rows.some((r) => r.id === requested) ? requested : "forbidden";
  return rows[0]?.id ?? null;
}

export interface ClientInfoContact {
  id: string;
  fullName: string;
  title: string | null;
  phone: string | null;
  email: string | null;
  zalo: boolean;
  role: "DECISION" | "OPERATION" | "ACCOUNTING" | null;
  isPrimary: boolean;
}

export interface ClientInfoBrand {
  id: string;
  name: string;
  industry: string | null;
  channels: string[];
  picName: string | null;
  projectCount: number;
  state: BrandRunState;
}

export interface ClientInfo {
  id: string;
  name: string;
  code: string | null;
  legalEntity: string | null;
  /** null khi không có quyền xem thông tin hoá đơn (billingVisible = false). */
  taxCode: string | null;
  address: string | null;
  billingVisible: boolean;
  billingEmail: string | null;
  paymentTerm: number | null;
  pic: { id: string; name: string } | null;
  brands: ClientInfoBrand[];
  contacts: ClientInfoContact[];
}

/** Khách chưa có gì ngoài tên (pháp lý, nhãn, đầu mối đều trống) → câu "Chưa có thông tin chi tiết cho <tên khách>." */
export function isInfoEmpty(info: Pick<ClientInfo, "legalEntity" | "taxCode" | "address" | "billingEmail" | "paymentTerm" | "brands" | "contacts">): boolean {
  return (
    !info.legalEntity &&
    !info.taxCode &&
    !info.address &&
    !info.billingEmail &&
    info.paymentTerm === null &&
    info.brands.length === 0 &&
    info.contacts.length === 0
  );
}

// ---------- Form Sửa thông tin khách ----------

export interface ClientInfoDraft {
  name: string;
  legalEntity: string;
  taxCode: string;
  address: string;
  billingEmail: string;
  /** "" = Chọn sau; "0" / "7" / "15" / "30". */
  paymentTerm: string;
  picId: string;
}

export const CLIENT_INFO_MSG = {
  nameRequired: "Cần nhập Tên khách.",
  manageDenied: "Chỉ CEO và Quản lý kinh doanh sửa được thông tin khách",
  invalidPaymentTerm: "Điều khoản thanh toán không hợp lệ",
} as const;

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * Dữ liệu form → bản vá gửi updateCustomer (src/actions/crm.ts — kiểm quyền sửa, email / độ dài, ghi Lịch sử thay đổi). Không có quyền xem
 * hoá đơn → không gửi Mã số thuế / Địa chỉ. PIC trống → giữ PIC cũ (không xoá người phụ trách từ form này). Lỗi → { error }.
 */
export function clientInfoPatch(raw: unknown, canEditBilling: boolean): { patch: Record<string, unknown> } | { error: string } {
  const d = (typeof raw === "object" && raw !== null ? raw : {}) as Partial<Record<keyof ClientInfoDraft, unknown>>;
  const name = str(d.name, 200);
  if (!name) return { error: CLIENT_INFO_MSG.nameRequired };
  const term = paymentTermDays(typeof d.paymentTerm === "string" ? d.paymentTerm.trim() : d.paymentTerm);
  if (term === undefined) return { error: CLIENT_INFO_MSG.invalidPaymentTerm };
  const patch: Record<string, unknown> = {
    name,
    legalEntity: str(d.legalEntity, 300) || null,
    billingEmail: str(d.billingEmail, 200) || null,
    paymentTerm: term,
  };
  if (canEditBilling) {
    patch.taxCode = str(d.taxCode, 50) || null;
    patch.billingAddress = str(d.address, 2000) || null;
  }
  const picId = str(d.picId, 40);
  if (picId) patch.ownerId = picId;
  return { patch };
}
