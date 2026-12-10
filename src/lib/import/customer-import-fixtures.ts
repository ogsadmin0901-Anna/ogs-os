// Dữ liệu GIẢ cho test màn Nhập khách (OGS-92): bộ mẫu cùng cấu trúc tab "Customer & Deal Reference" — 21 dòng dự án → 16 khách
// CUS001–CUS016 (CUS004 = 2 dòng, CUS006 = 3, CUS008 = 3), phụ trách Thu Trang, nguồn theo spec mục 6, đầu mối Cafe Gu Ngon = "PMAX".
// Tên khách / đầu mối là tên giả (trừ vài tên spec có nhắc). Có cả cột dự án — bộ nhập bỏ qua. Không phải dữ liệu thật.

import { writeXlsx, type Table } from "@/lib/import/table-reader";
import { REFERENCE_SHEET_NAME } from "@/lib/import/customer-import-view";

export const REFERENCE_HEADER = [
  "Customer_ID", "Project_ID", "Tên khách hàng", "Ngành / Industry", "Dịch vụ / Service Category",
  "Phụ trách / Account Owner", "Đầu mối KH / Client contact", "Nguồn deal / Deal Source", "Giá trị / Value",
];

export type Line = [code: string, project: string, name: string, industry: string, service: string, owner: string, contact: string, source: string, value: string];

const P = "Đối tác PMAX";
const TT = "Thu Trang";

export const SAMPLE_LINES: Line[] = [
  ["CUS001", "PRJ001", "Couple TX", "Fashion", "Livestream", TT, "Chị Hoa", "Giới thiệu", "50000000"],
  ["CUS002", "PRJ002", "Mẹ Bé An Nhiên", "Mom & Baby", "Livestream", TT, "Anh Tuấn", "Chủ động tiếp cận", "30000000"],
  ["CUS003", "PRJ003", "Gốm Bát Tràng Xanh", "Home & Living", "Booking KOC", TT, "Chị Mai", "Chủ động tiếp cận", ""],
  ["CUS004", "PRJ004", "Nexhub", "Electronics", "Media Ads", TT, "Anh Nam", P, ""],
  ["CUS004", "PRJ005", "Nexhub", "Electronics", "Livestream", TT, "Anh Nam", P, ""],
  ["CUS005", "PRJ006", "Cafe Gu Ngon", "Food & Beverages", "Livestream", TT, "PMAX", P, ""],
  ["CUS006", "PRJ007", "Adiva", "Health & Wellness", "Livestream", TT, "Chị Thảo", P, ""],
  ["CUS006", "PRJ008", "Adiva", "Health & Wellness", "Media Ads", TT, "Chị Thảo", P, ""],
  ["CUS006", "PRJ009", "Adiva", "Health & Wellness", "Booking KOC", TT, "Chị Thảo", P, ""],
  ["CUS007", "PRJ010", "Đồ Chơi Gỗ Bin", "Toys & Hobbies", "Livestream", TT, "Chị Ngân", P, ""],
  ["CUS008", "PRJ011", "Energizer", "Electronics", "Media Ads", TT, "Anh Hưng", P, ""],
  ["CUS008", "PRJ012", "Energizer", "Electronics", "Livestream", TT, "Anh Hưng", P, ""],
  ["CUS008", "PRJ013", "Energizer", "Electronics", "Booking KOC", TT, "Anh Hưng", P, ""],
  ["CUS009", "PRJ014", "Thú Cưng Vui", "Pet Care", "Livestream", TT, "Chị Vy", P, ""],
  ["CUS010", "PRJ015", "Sách Cũ Hà Nội", "Books & Stationery", "Booking KOC", TT, "Anh Long", P, ""],
  ["CUS011", "PRJ016", "Trang Sức Bạc Ý", "Jewelry & Accessories", "Media Ads", TT, "Chị Linh", P, ""],
  ["CUS012", "PRJ017", "Thể Thao Năng Động", "Sports & Outdoor", "Livestream", TT, "Anh Sơn", P, ""],
  ["CUS013", "PRJ018", "Điện Máy Gia Đình", "Home Appliances", "Media Ads", TT, "Chị Phương", P, ""],
  ["CUS014", "PRJ019", "Thực Phẩm Sạch Quê", "Food & Beverages", "Livestream", TT, "Anh Đức", P, ""],
  ["CUS015", "PRJ020", "Nội Thất Gỗ Mộc", "Home Improvement", "Booking KOC", TT, "Chị Yến", P, ""],
  ["CUS016", "PRJ021", "Phụ Kiện Điện Thoại X", "Electronics", "Media Ads", TT, "Anh Bảo", P, ""],
];

/**
 * Bộ lỗi: CUS101 lệch Đầu mối giữa 2 dòng · CUS102 lệch Phụ trách · CUS103 lệch Nguồn · CUS104 cùng mã khác tên · CUS105 Phụ trách
 * không ghép được · CUS106 Phụ trách ghép ra 2 người · CUS107 Phụ trách chưa là thành viên space · CUS108 Nguồn không có trong danh mục ·
 * CUS109 mã đã có trên OS (Bỏ qua) · CUS110 tên đã có trên OS với mã khác (Bỏ qua) · "KH0009" sai dạng · CUS111 hợp lệ (Tạo).
 */
export const ERROR_LINES: Line[] = [
  ["CUS101", "P1", "Khách Lệch Đầu Mối", "Fashion", "", TT, "A", "Giới thiệu", ""],
  ["CUS101", "P2", "Khách Lệch Đầu Mối", "Fashion", "", TT, "B", "Giới thiệu", ""],
  ["CUS102", "P3", "Khách Lệch Phụ Trách", "Fashion", "", TT, "C", "Giới thiệu", ""],
  ["CUS102", "P4", "Khách Lệch Phụ Trách", "Fashion", "", "minh.tran", "C", "Giới thiệu", ""],
  ["CUS103", "P5", "Khách Lệch Nguồn", "Fashion", "", TT, "D", "Giới thiệu", ""],
  ["CUS103", "P6", "Khách Lệch Nguồn", "Fashion", "", TT, "D", P, ""],
  ["CUS104", "P7", "Khách Một", "Fashion", "", TT, "E", "Giới thiệu", ""],
  ["CUS104", "P8", "Khách Một Khác", "Fashion", "", TT, "E", "Giới thiệu", ""],
  ["CUS105", "P9", "Khách Người Lạ", "Fashion", "", "Người Lạ", "F", "Giới thiệu", ""],
  ["CUS106", "P10", "Khách Hai Lan", "Fashion", "", "Lan", "G", "Giới thiệu", ""],
  ["CUS107", "P11", "Khách Người Ngoài", "Fashion", "", "ngoai.space", "H", "Giới thiệu", ""],
  ["CUS108", "P12", "Khách Nguồn Lạ", "Fashion", "", TT, "I", "TikTok Shop", ""],
  ["CUS109", "P13", "Tên Mới Cho Mã Cũ", "Fashion", "", TT, "J", "Giới thiệu", ""],
  ["CUS110", "P14", "Bida Có Sẵn", "Fashion", "", TT, "K", "Giới thiệu", ""],
  ["KH0009", "P15", "Khách Mã Sai", "Fashion", "", TT, "L", "Giới thiệu", ""],
  ["CUS111", "P16", "Khách Hợp Lệ", "Fashion", "", TT, "M", "Giới thiệu", ""],
];

export function referenceTable(lines: readonly Line[], header: readonly string[] = REFERENCE_HEADER): Table {
  return [[...header], ...lines.map((l) => [...l])];
}

/** File .xlsx giả: 1 tab khác + tab "Customer & Deal Reference" (có dòng tiêu đề lớn phía trên như Sheet thật). */
export function referenceXlsx(lines: readonly Line[], opts: { sheetName?: string; header?: readonly string[] } = {}): Buffer {
  return writeXlsx(new Map([
    ["HR", [["Báo cáo khác"]]],
    [opts.sheetName ?? REFERENCE_SHEET_NAME, [["CUSTOMER & DEAL REFERENCE"], [], ...referenceTable(lines, opts.header)]],
  ]));
}

/** File .csv giả (Google Sheets tải 1 tab). */
export function referenceCsv(lines: readonly Line[]): Uint8Array {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return new TextEncoder().encode(referenceTable(lines).map((r) => r.map(esc).join(",")).join("\r\n"));
}
