// Kiểu dùng chung cho báo cáo của space CRM (bucket theo ngày / tuần / tháng, người trong bộ lọc). Bản arena còn hợp đồng
// báo cáo bán hàng (doanh thu đơn, công nợ…) — phần đó đã bỏ cùng Bán hàng.

export type ReportGranularity = "day" | "week" | "month";

export interface ReportPerson {
  id: string;
  name: string;
  /** Ảnh đại diện — chỉ danh sách thành viên (avatar trong bộ lọc người); số liệu báo cáo không cần. */
  avatarUrl?: string | null;
}
