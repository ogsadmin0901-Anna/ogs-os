// Nhãn trường + giá trị hiển thị cho lịch sử đổi thông tin khách (CustomerChangeLog).
// ownerId → tên người (từ danh sách thành viên space); "cf:<id>" → tên trường tuỳ chỉnh (danh sách trường của space
// do trang khách hàng nạp — không thấy id = trường đã bị xoá); ngày "YYYY-MM-DD" của trường tuỳ chỉnh → "DD/MM/YYYY".

import { contactTypeLabel } from "@/lib/crm/customer-profile";
import { CUSTOMER_STAGE_FIELD } from "@/lib/crm/customer-stage-model";
import { CUSTOMER_GROUP_FIELD, PRODUCT_LINES_FIELD } from "@/lib/crm/customer-group-model";
import { CUSTOMER_INDUSTRY_FIELD, CUSTOMER_PROFILE_STATUS_FIELD } from "@/lib/crm/customer-catalog-model";
import { CUSTOMER_PARTNER_FIELD } from "@/lib/crm/customer-info-model";
import type { Translate } from "@/i18n/translate";
import { CUSTOMER_CODE_FIELD } from "@/lib/crm/customer-code-model";
import { VIA_CLAUDE_FIELD } from "@/lib/mcp/via-claude";
import { CUSTOMER_STATUS_SOURCE_FIELD, isClientStatus, isStatusChangeSource } from "@/lib/crm/client-status-model";
import { CUSTOMER_QUOTE_FIELD } from "@/lib/quotes/quote-model";

const FIELD_LABEL = (t: Translate): Record<string, string> => ({
  name: t("ten"),
  phone: t("sDT"),
  email: t("email"),
  company: t("congTy"),
  address: t("diaChi"),
  notes: t("ghiChu"),
  tags: t("nhan"),
  // OGS-59: lịch sử đổi PIC hiện "PIC: A → B".
  ownerId: "PIC",
  leadSourceId: t("nguonLead"),
  // Hồ sơ khách (src/actions/crm-customer-profile.ts)
  contactType: t("loaiLienHe"),
  country: t("quocGia"),
  province: t("tinhThanh"),
  location: t("viTriMaps"),
  startDate: t("ngayBatDau"),
  referrerId: t("nguoiMangKhachVe"),
  strengths: t("diemManh"),
  weaknesses: t("diemYeu"),
  // Stage khách hàng (EXC-1953) — giá trị lưu sẵn tên stage lúc đổi (stage có thể bị đổi tên / xoá sau đó).
  [CUSTOMER_STAGE_FIELD]: t("stageKhachHang"),
  // Nhóm khách + Product line đã dùng (EXC-2176) — giá trị lưu sẵn tên lúc đổi.
  [CUSTOMER_GROUP_FIELD]: t("nhomKhach"),
  [PRODUCT_LINES_FIELD]: t("productLineDaDung"),
  // OGS-93 — Admin hệ thống đổi Mã KH: "Mã KH: CUS004 → CUS001". Dòng "Mã cũ" (legacyCode) cũ bị lọc khi đọc
  // (customer-change-log-where.ts) nên không có nhãn ở đây.
  [CUSTOMER_CODE_FIELD]: t("maKH"),
  // OGS-57 — Ngành + Trạng thái hồ sơ lưu sẵn tên lúc đổi.
  [CUSTOMER_INDUSTRY_FIELD]: t("nganh"),
  [CUSTOMER_PROFILE_STATUS_FIELD]: t("trangThaiHoSo"),
  // OGS-174 — nhóm phụ trách (crm-customer-team.ts) lưu sẵn tên nhóm lúc đổi.
  teamId: t("nhomPhuTrach"),
  // OGS-169 — trạng thái khách 5 giá trị (giá trị = mã, hiện theo ngôn ngữ), lý do hủy, email nhận hoá đơn, hạn thanh toán (ngày).
  status: t("trangThaiKhach"),
  // OGS-394 — cách đổi trạng thái (giá trị = mã: đổi tay / tự đổi theo bước gửi báo giá, nộp email đồng ý, khách xác nhận báo giá).
  [CUSTOMER_STATUS_SOURCE_FIELD]: t("cachDoiTrangThai"),
  cancelReason: t("lyDoHuy"),
  billingEmail: t("emailNhanHoaDon"),
  paymentTerm: t("hanThanhToan"),
  // OGS-59 — hồ sơ khách; Đối tác + Đầu mối chính lưu sẵn tên lúc đổi. 3 trường hoá đơn: server chỉ trả dòng cho người có quyền.
  legalEntity: t("phapNhanKyHD"),
  brand: t("thuongHieu"),
  website: t("website"),
  contactUnknownReason: t("lyDoChuaXacDinh"),
  taxCode: "MST",
  invoiceName: t("tenXuatHoaDon"),
  billingAddress: t("diaChiThanhToan"),
  [CUSTOMER_PARTNER_FIELD]: t("doiTacGioiThieu"),
  primaryContact: t("dauMoiChinh"),
  // Link Facebook / Link Google Maps (EXC-2195).
  facebookUrl: t("linkFacebook"),
  googleMapsUrl: t("linkGoogleMaps"),
  created: t("taoKhachHang"),
  // OGS-77: thao tác qua connector MCP (src/lib/mcp/tools-crm.ts) — 1 dòng "Thao tác qua Claude/MCP: Sửa trạng thái hồ sơ".
  [VIA_CLAUDE_FIELD]: t("thaoTacQuaClaudeMcp"),
  // OGS-176: việc của báo giá (tạo, duyệt, gửi, khách xác nhận, lần xác nhận bị từ chối) — 1 dòng "Báo giá: <nhãn> v2 — …".
  [CUSTOMER_QUOTE_FIELD]: t("baoGia"),
});

/** Dòng "thao tác qua Claude/MCP" (OGS-77) → chữ cả dòng (không có giá trị cũ → mới); dòng khác → null. */
export function viaClaudeChangeText(t: Translate, field: string, newValue: string | null): string | null {
  if (field !== VIA_CLAUDE_FIELD) return null;
  const label = FIELD_LABEL(t)[VIA_CLAUDE_FIELD];
  return newValue ? `${label}: ${newValue}` : label;
}

/** Dòng báo giá (OGS-176) → chữ cả dòng "Báo giá: …" (nội dung lưu sẵn ở newValue); dòng khác → null. */
export function quoteChangeText(t: Translate, field: string, newValue: string | null): string | null {
  if (field !== CUSTOMER_QUOTE_FIELD) return null;
  const label = FIELD_LABEL(t)[CUSTOMER_QUOTE_FIELD];
  return newValue ? `${label}: ${newValue}` : label;
}

const CUSTOM_FIELD_PREFIX = "cf:";
const DELETED_CUSTOM_FIELD = (t: Translate) => (t("truongTuyChinhDaXoa"));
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

export function changeFieldLabel(t: Translate, field: string, maps: ChangeNameMaps): string {
  if (isCustomField(field)) return maps.fields.get(field.slice(CUSTOM_FIELD_PREFIX.length)) ?? DELETED_CUSTOM_FIELD(t);
  return FIELD_LABEL(t)[field] ?? field;
}

export function changeValueLabel(t: Translate, field: string, value: string | null, maps: ChangeNameMaps): string | null {
  if (value == null || value === "") return null;
  if (field === "ownerId" || field === "referrerId") return maps.people.get(value) ?? t("nguoiDungKhac");
  if (field === "leadSourceId") return maps.refs?.get(value) ?? t("daXoa");
  if (field === "contactType") return contactTypeLabel(value) || value;
  if (field === "status" && isClientStatus(value)) return t(`clientStatus.${value}`);
  if (field === CUSTOMER_STATUS_SOURCE_FIELD && isStatusChangeSource(value)) return t(`statusSource.${value}`);
  if (field === "startDate" && ISO_DATE.test(value)) return value.split("-").reverse().join("/");
  if (value === "true") return t("co");
  if (value === "false") return t("khong");
  const date = isCustomField(field) ? ISO_DATE.exec(value) : null;
  if (date) return `${date[3]}/${date[2]}/${date[1]}`;
  return value;
}
