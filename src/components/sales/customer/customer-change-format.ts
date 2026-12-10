// Nhãn trường + giá trị hiển thị cho lịch sử đổi thông tin khách (CustomerChangeLog).
// ownerId → tên người (từ danh sách thành viên space); "cf:<id>" → tên trường tuỳ chỉnh (danh sách trường của space
// do trang khách hàng nạp — không thấy id = trường đã bị xoá); ngày "YYYY-MM-DD" của trường tuỳ chỉnh → "DD/MM/YYYY".

import { contactTypeLabel } from "@/lib/crm/customer-profile";
import { CUSTOMER_STAGE_FIELD } from "@/lib/crm/customer-stage-model";
import { CUSTOMER_GROUP_FIELD, PRODUCT_LINES_FIELD } from "@/lib/crm/customer-group-model";
import { CUSTOMER_LINK_LOG_LABEL } from "@/lib/crm/customer-links";
import { CUSTOMER_INDUSTRY_FIELD, CUSTOMER_PROFILE_STATUS_FIELD } from "@/lib/crm/customer-catalog-model";
import { CUSTOMER_PARTNER_FIELD } from "@/lib/crm/customer-info-model";
import { CUSTOMER_CODE_FIELD } from "@/lib/crm/customer-code-model";
import { VIA_CLAUDE_FIELD } from "@/lib/mcp/via-claude";

const FIELD_LABEL: Record<string, string> = {
  name: "Tên",
  phone: "SĐT",
  email: "Email",
  company: "Công ty",
  address: "Địa chỉ",
  notes: "Ghi chú",
  tags: "Tags",
  // OGS-59: lịch sử đổi PIC hiện "PIC: A → B".
  ownerId: "PIC",
  leadSourceId: "Nguồn lead",
  // Hồ sơ khách (src/actions/crm-customer-profile.ts)
  contactType: "Loại liên hệ",
  country: "Quốc gia",
  province: "Tỉnh thành",
  location: "Vị trí (Maps)",
  startDate: "Ngày bắt đầu",
  referrerId: "Người mang khách về",
  strengths: "Điểm mạnh",
  weaknesses: "Điểm yếu",
  // Stage khách hàng (EXC-1953) — giá trị lưu sẵn tên stage lúc đổi (stage có thể bị đổi tên / xoá sau đó).
  [CUSTOMER_STAGE_FIELD]: "Stage khách hàng",
  // Nhóm khách + Product line đã dùng (EXC-2176) — giá trị lưu sẵn tên lúc đổi.
  [CUSTOMER_GROUP_FIELD]: "Nhóm khách",
  [PRODUCT_LINES_FIELD]: "Product line đã dùng",
  // OGS-93 — Admin hệ thống đổi Mã KH: "Mã KH: CUS004 → CUS001". Dòng "Mã cũ" (legacyCode) cũ bị lọc khi đọc
  // (customer-change-log-where.ts) nên không có nhãn ở đây.
  [CUSTOMER_CODE_FIELD]: "Mã KH",
  // OGS-57 — Ngành + Trạng thái hồ sơ lưu sẵn tên lúc đổi.
  [CUSTOMER_INDUSTRY_FIELD]: "Ngành",
  [CUSTOMER_PROFILE_STATUS_FIELD]: "Trạng thái hồ sơ",
  // OGS-59 — hồ sơ khách; Đối tác + Đầu mối chính lưu sẵn tên lúc đổi. 3 trường hoá đơn: server chỉ trả dòng cho người có quyền.
  legalEntity: "Pháp nhân ký HĐ",
  brand: "Thương hiệu",
  website: "Website",
  contactUnknownReason: "Lý do chưa xác định đầu mối",
  taxCode: "MST",
  invoiceName: "Tên xuất hoá đơn",
  billingAddress: "Địa chỉ thanh toán",
  [CUSTOMER_PARTNER_FIELD]: "Đối tác giới thiệu",
  primaryContact: "Đầu mối chính",
  // Link Facebook / Link Google Maps (EXC-2195).
  ...CUSTOMER_LINK_LOG_LABEL,
  created: "Tạo khách hàng",
  // OGS-77: thao tác qua connector MCP (src/lib/mcp/tools-crm.ts) — 1 dòng "Thao tác qua Claude/MCP: Sửa trạng thái hồ sơ".
  [VIA_CLAUDE_FIELD]: "Thao tác qua Claude/MCP",
};

/** Dòng "thao tác qua Claude/MCP" (OGS-77) → chữ cả dòng (không có giá trị cũ → mới); dòng khác → null. */
export function viaClaudeChangeText(field: string, newValue: string | null): string | null {
  if (field !== VIA_CLAUDE_FIELD) return null;
  return newValue ? `${FIELD_LABEL[VIA_CLAUDE_FIELD]}: ${newValue}` : FIELD_LABEL[VIA_CLAUDE_FIELD];
}

const CUSTOM_FIELD_PREFIX = "cf:";
const DELETED_CUSTOM_FIELD = "Trường tuỳ chỉnh (đã xoá)";
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface ChangeNameMaps {
  /** userId → tên */
  people: ReadonlyMap<string, string>;
  /** customFieldId → tên trường */
  fields: ReadonlyMap<string, string>;
  /** Nguồn lead: id → tên (không có → "(đã xoá)"). */
  refs?: ReadonlyMap<string, string>;
}

const isCustomField = (field: string) => field.startsWith(CUSTOM_FIELD_PREFIX);

export function changeFieldLabel(field: string, maps: ChangeNameMaps): string {
  if (isCustomField(field)) return maps.fields.get(field.slice(CUSTOM_FIELD_PREFIX.length)) ?? DELETED_CUSTOM_FIELD;
  return FIELD_LABEL[field] ?? field;
}

export function changeValueLabel(field: string, value: string | null, maps: ChangeNameMaps): string | null {
  if (value == null || value === "") return null;
  if (field === "ownerId" || field === "referrerId") return maps.people.get(value) ?? "Người dùng khác";
  if (field === "leadSourceId") return maps.refs?.get(value) ?? "(đã xoá)";
  if (field === "contactType") return contactTypeLabel(value) || value;
  if (field === "startDate" && ISO_DATE.test(value)) return value.split("-").reverse().join("/");
  if (value === "true") return "Có";
  if (value === "false") return "Không";
  const date = isCustomField(field) ? ISO_DATE.exec(value) : null;
  if (date) return `${date[3]}/${date[2]}/${date[1]}`;
  return value;
}
