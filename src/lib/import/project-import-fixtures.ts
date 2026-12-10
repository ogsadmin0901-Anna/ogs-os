// Dữ liệu GIẢ cho test màn Nhập dự án (OGS-112). Bộ mẫu = bộ mẫu của màn Nhập khách (customer-import-fixtures.ts): tab
// "Customer & Deal Reference", 21 dòng PRJ001–PRJ021 / 16 khách CUS001–CUS016, dịch vụ Livestream / Media Ads / Booking KOC, PIC Thu Trang.
// Không phải dữ liệu thật.

import { referenceCsv, referenceXlsx, SAMPLE_LINES, type Line } from "@/lib/import/customer-import-fixtures";

export { referenceCsv, referenceXlsx, SAMPLE_LINES, type Line };

/** Dịch vụ có trong bộ mẫu (danh mục Service Category giả của space CRM). */
export const SAMPLE_SERVICES = ["Livestream", "Media Ads", "Booking KOC"] as const;

/** Khách CUS001–CUS016 của bộ mẫu (mã → tên), lấy từ chính bộ mẫu. */
export function sampleCustomers(): { code: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const l of SAMPLE_LINES) if (!seen.has(l[0])) seen.set(l[0], l[2]);
  return [...seen].map(([code, name]) => ({ code, name }));
}

const line = (code: string, project: string, name: string, service: string, owner: string): Line =>
  [code, project, name, "Fashion", service, owner, "", "Giới thiệu", ""];

/**
 * Bộ lỗi (mỗi dòng 1 ca): mã trống · sai dạng "PRJ1" · trùng trong file (PRJ031 ×2) · khách không tìm được (CUS099) · khách không khớp tên ·
 * dịch vụ lạ · dịch vụ trống · PIC không ghép được · PIC chưa là thành viên space đích · Customer_ID sai dạng · PRJ039 hợp lệ.
 */
export const PROJECT_ERROR_LINES: Line[] = [
  line("CUS001", "", "Couple TX", "Livestream", "Thu Trang"),
  line("CUS001", "PRJ1", "Couple TX", "Livestream", "Thu Trang"),
  line("CUS002", "PRJ031", "Mẹ Bé An Nhiên", "Livestream", "Thu Trang"),
  line("CUS003", "PRJ031", "Gốm Bát Tràng Xanh", "Booking KOC", "Thu Trang"),
  line("CUS099", "PRJ032", "Khách Không Có", "Livestream", "Thu Trang"),
  line("CUS004", "PRJ033", "Tên Khác Hẳn", "Media Ads", "Thu Trang"),
  line("CUS005", "PRJ034", "Cafe Gu Ngon", "TikTok Shop", "Thu Trang"),
  line("CUS005", "PRJ035", "Cafe Gu Ngon", "", "Thu Trang"),
  line("CUS006", "PRJ036", "Adiva", "Livestream", "Người Lạ"),
  line("CUS006", "PRJ037", "Adiva", "Livestream", "ngoai.space"),
  line("KH0009", "PRJ038", "Khách Mã Sai", "Livestream", "Thu Trang"),
  line("CUS007", "PRJ039", "Đồ Chơi Gỗ Bin", "Livestream", "Thu Trang"),
];
