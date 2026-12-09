// Mẫu quy trình nạp sẵn (OGS-67). Nội dung do PO đặt (spec OGS-67 mục 6). Đổi nội dung → thêm PHIÊN BẢN MỚI (version + 1), không sửa
// phiên bản đã nạp (DB chặn sửa — prisma/sql/bootstrap.sql).

import { PIC_ROLE_PROJECT_LEAD } from "@/lib/process-templates/apply-model";

export interface SeedStep {
  stepKey: string;
  title: string;
  groupName: string;
  offsetDays: number;
  picRole: string | null;
  description: string | null;
}

export interface SeedTemplate {
  name: string;
  description: string;
  /** Gắn Service Category có tên chứa chữ này (không phân biệt hoa thường) nếu danh mục có; không có → để trống. */
  serviceCategoryMatch: string | null;
  version: number;
  steps: SeedStep[];
}

const LEAD = PIC_ROLE_PROJECT_LEAD;

export const UGC_BOOKING_V1: SeedTemplate = {
  name: "UGC Booking",
  description: "Booking creator làm nội dung UGC: brief → shortlist → sample → duyệt → đăng → báo cáo.",
  serviceCategoryMatch: "UGC",
  version: 1,
  steps: [
    { stepKey: "brief", title: "Brief", groupName: "Chuẩn bị", offsetDays: 1, picRole: LEAD, description: "Chốt brief nội dung với khách." },
    { stepKey: "shortlist", title: "Shortlist creator", groupName: "Chuẩn bị", offsetDays: 3, picRole: LEAD, description: "Lập danh sách creator phù hợp, gửi khách chọn." },
    { stepKey: "sample", title: "Sample", groupName: "Sản xuất", offsetDays: 7, picRole: LEAD, description: "Creator làm sample theo brief." },
    { stepKey: "sample-review", title: "Duyệt sample", groupName: "Sản xuất", offsetDays: 9, picRole: LEAD, description: "Khách duyệt sample, gom góp ý sửa." },
    { stepKey: "publish", title: "Đăng bài", groupName: "Đăng & báo cáo", offsetDays: 12, picRole: LEAD, description: "Đăng bài theo lịch đã chốt." },
    { stepKey: "report", title: "Báo cáo", groupName: "Đăng & báo cáo", offsetDays: 19, picRole: LEAD, description: "Tổng hợp số liệu, gửi báo cáo cho khách." },
  ],
};

export const PROCESS_TEMPLATE_SEEDS: readonly SeedTemplate[] = [UGC_BOOKING_V1];
