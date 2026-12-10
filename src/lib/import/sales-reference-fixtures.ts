// Dữ liệu GIẢ cho test luồng nhập khách từ SALES Sheet (OGS-91): bộ mẫu 21 dòng → 16 khách CUS001–CUS016 (5 khách có 2 dự án),
// và bộ lỗi cài sẵn (cùng mã khác tên, cùng tên khác mã, lệch Ngành / Phụ trách / Đầu mối, trùng mã / tên với OS, mã sai dạng).
// Tên cột như tab "Customer & Deal Reference" (có cả cột dự án — bị bỏ qua). Không phải dữ liệu thật.

import { writeXlsx, type Table } from "@/lib/import/table-reader";
import { REFERENCE_SHEET_NAME } from "@/lib/import/sales-reference-view";

export const REFERENCE_HEADER = [
  "Customer_ID", "Project_ID", "Tên khách hàng", "Ngành / Industry", "Dịch vụ / Service Category",
  "Phụ trách / Account Owner", "Đầu mối KH / Client contact", "Nguồn deal / Deal Source", "Ghi chú",
];

type Line = [code: string, project: string, name: string, industry: string, service: string, owner: string, contact: string, source: string, note: string];

/** Bộ mẫu 21 dòng: CUS007 có Phụ trách không khớp, CUS008 có Ngành không khớp (vẫn nhập, để trống + cảnh báo). */
export const SAMPLE_LINES: Line[] = [
  ["CUS001", "PRJ001", "Couple TX", "Fashion", "Livestream", "lan.nguyen", "Chị Hoa", "Đối tác PMAX", ""],
  ["CUS001", "PRJ002", "Couple TX", "Fashion", "Media Ads", "lan.nguyen", "Chị Hoa", "Đối tác PMAX", "dự án 2"],
  ["CUS002", "PRJ003", "Mẹ Bé An Nhiên", "Mom & Baby", "Livestream", "Trần Minh", "Anh Tuấn", "Giới thiệu", ""],
  ["CUS003", "PRJ004", "Gốm Bát Tràng Xanh", "Home & Living", "Booking KOC", "minh.tran", "Chị Mai", "Chủ động tiếp cận", ""],
  ["CUS003", "PRJ005", "Gốm Bát Tràng Xanh", "Home & Living", "Livestream", "minh.tran", "Chị Mai", "Chủ động tiếp cận", ""],
  ["CUS004", "PRJ006", "Mỹ Phẩm Lá Sen", "Beauty & Personal Care", "Media Ads", "lan.nguyen", "Chị Thảo", "Facebook Ads", ""],
  ["CUS005", "PRJ007", "Giày Sneaker Phố", "Shoes & Bags", "Livestream", "lan.nguyen", "", "", ""],
  ["CUS006", "PRJ008", "Trà Sữa Mây", "Food & Beverages", "Booking KOC", "minh.tran", "Anh Khoa", "Giới thiệu", ""],
  ["CUS006", "PRJ009", "Trà Sữa Mây", "Food & Beverages", "Media Ads", "minh.tran", "Anh Khoa", "Giới thiệu", ""],
  ["CUS007", "PRJ010", "Đồ Chơi Gỗ Bin", "Toys & Hobbies", "Livestream", "Người Lạ", "Chị Ngân", "Đối tác PMAX", ""],
  ["CUS008", "PRJ011", "Phụ Kiện Xe Hưng", "Ngành lạ", "Media Ads", "minh.tran", "Anh Hưng", "Chủ động tiếp cận", ""],
  ["CUS009", "PRJ012", "Thú Cưng Vui", "Pet Care", "Livestream", "lan.nguyen", "Chị Vy", "Giới thiệu", ""],
  ["CUS010", "PRJ013", "Sách Cũ Hà Nội", "Books & Stationery", "Booking KOC", "lan.nguyen", "Anh Long", "", ""],
  ["CUS010", "PRJ014", "Sách Cũ Hà Nội", "Books & Stationery", "Livestream", "lan.nguyen", "Anh Long", "", ""],
  ["CUS011", "PRJ015", "Trang Sức Bạc Ý", "Jewelry & Accessories", "Media Ads", "minh.tran", "Chị Linh", "Đối tác PMAX", ""],
  ["CUS012", "PRJ016", "Thể Thao Năng Động", "Sports & Outdoor", "Livestream", "minh.tran", "Anh Sơn", "Giới thiệu", ""],
  ["CUS013", "PRJ017", "Điện Máy Gia Đình", "Home Appliances", "Media Ads", "lan.nguyen", "Chị Phương", "Chủ động tiếp cận", ""],
  ["CUS014", "PRJ018", "Thực Phẩm Sạch Quê", "Food & Beverages", "Livestream", "lan.nguyen", "Anh Đức", "Facebook Ads", ""],
  ["CUS015", "PRJ019", "Nội Thất Gỗ Mộc", "Home Improvement", "Booking KOC", "minh.tran", "Chị Yến", "Giới thiệu", ""],
  ["CUS016", "PRJ020", "Phụ Kiện Điện Thoại X", "Electronics", "Media Ads", "minh.tran", "Anh Bảo", "Đối tác PMAX", ""],
  ["CUS016", "PRJ021", "Phụ Kiện Điện Thoại X", "Electronics", "Livestream", "minh.tran", "Anh Bảo", "Đối tác PMAX", ""],
];

/**
 * Bộ lỗi: CUS101 cùng mã khác tên · CUS102 + CUS103 cùng tên khác mã · CUS104 lệch Ngành · CUS105 lệch Phụ trách · CUS106 lệch Đầu mối ·
 * CUS107 mã đã có trên OS với tên khác · CUS108 tên đã có trên OS với mã khác · "KH0009" sai dạng · 1 dòng trống mã ·
 * CUS109 hợp lệ (khách duy nhất được nhập).
 */
export const ERROR_LINES: Line[] = [
  ["CUS101", "P1", "Khách Một", "Fashion", "", "lan.nguyen", "A", "", ""],
  ["CUS101", "P2", "Khách Một Khác", "Fashion", "", "lan.nguyen", "A", "", ""],
  ["CUS102", "P3", "Khách Trùng Tên", "Fashion", "", "lan.nguyen", "B", "", ""],
  ["CUS103", "P4", "khách  trùng tên", "Fashion", "", "lan.nguyen", "B", "", ""],
  ["CUS104", "P5", "Khách Lệch Ngành", "Fashion", "", "lan.nguyen", "C", "", ""],
  ["CUS104", "P6", "Khách Lệch Ngành", "Electronics", "", "lan.nguyen", "C", "", ""],
  ["CUS105", "P7", "Khách Lệch Phụ Trách", "Fashion", "", "lan.nguyen", "D", "", ""],
  ["CUS105", "P8", "Khách Lệch Phụ Trách", "Fashion", "", "minh.tran", "D", "", ""],
  ["CUS106", "P9", "Khách Lệch Đầu Mối", "Fashion", "", "lan.nguyen", "E", "", ""],
  ["CUS106", "P10", "Khách Lệch Đầu Mối", "Fashion", "", "lan.nguyen", "F", "", ""],
  ["CUS107", "P11", "Tên Mới Cho Mã Cũ", "Fashion", "", "lan.nguyen", "G", "", ""],
  ["CUS108", "P12", "Bida Có Sẵn", "Fashion", "", "lan.nguyen", "H", "", ""],
  ["KH0009", "P13", "Khách Mã Sai", "Fashion", "", "lan.nguyen", "I", "", ""],
  ["", "P14", "Khách Không Mã", "Fashion", "", "lan.nguyen", "J", "", ""],
  ["CUS109", "P15", "Khách Hợp Lệ", "Fashion", "", "lan.nguyen", "K", "Giới thiệu", ""],
];

export function referenceTable(lines: readonly Line[], header: readonly string[] = REFERENCE_HEADER): Table {
  return [[...header], ...lines.map((l) => [...l])];
}

/** File .xlsx giả: tab "Customer & Deal Reference" (+ 1 tab khác để thử tìm đúng tab). */
export function referenceXlsx(lines: readonly Line[], opts: { sheetName?: string; header?: readonly string[] } = {}): Buffer {
  return writeXlsx(new Map([
    ["Tổng hợp", [["Báo cáo khác"]]],
    [opts.sheetName ?? REFERENCE_SHEET_NAME, referenceTable(lines, opts.header)],
  ]));
}
