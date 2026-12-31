// Mẫu quy trình nạp sẵn (OGS-67). Nội dung do PO đặt (spec OGS-67 mục 6). Đổi nội dung → thêm BẢN CODE MỚI (codeKey mới, version + 1), không
// sửa bản đã nạp (DB chặn sửa — prisma/sql/bootstrap.sql). OGS-429: seed nhận biết bản đã nạp theo `codeKey` (không theo số phiên bản); số
// phiên bản trong DB = lớn nhất + 1 lúc nạp (có thể khác `version` nếu CEO đã lưu bản sửa trên màn hình). Mẫu đã có bản sửa trên màn hình →
// bản code mới chỉ "chờ áp" (src/lib/process-templates/seed.ts). KHÔNG đổi codeKey của bản đã có — đổi là bị nạp lại thành phiên bản mới.

import { PIC_ROLE_PROJECT_LEAD } from "@/lib/process-templates/apply-model";
import {
  ECOM_LAUNCH_STEPS_V1,
  ECOM_LAUNCH_TEMPLATE_NAME,
  ECOM_OPS_STEPS_V1,
  ECOM_OPS_STEPS_V2,
  ECOM_OPS_STEPS_V3,
  ECOM_OPS_TEMPLATE_NAME,
  PIC_ROLE_BRAND_OWNER,
  type OpsStepDef,
} from "@/lib/ecom-ops/ecom-ops-model";

export interface SeedStep {
  stepKey: string;
  title: string;
  groupName: string;
  offsetDays: number;
  picRole: string | null;
  description: string | null;
  /** OGS-215 — trường checklist E-com (mẫu cũ để trống). */
  cycle?: string | null;
  dueCode?: string | null;
  dueOffset?: number;
  dueTime?: string;
  platform?: string | null;
  opsGroup?: string | null;
  parentStepKey?: string | null;
}

export interface SeedTemplate {
  name: string;
  description: string;
  /** Gắn Service Category có tên chứa chữ này (không phân biệt hoa thường) nếu danh mục có; không có → để trống. */
  serviceCategoryMatch: string | null;
  /** Số phiên bản dự kiến (thứ tự trong code). Số thật trong DB = lớn nhất + 1 lúc nạp. */
  version: number;
  /**
   * OGS-429 — mã bản code, duy nhất toàn hệ thống, không bao giờ đổi: "<mẫu>@<version>". Bản đã nạp trước OGS-429 được file
   * prisma/sql/2026-12-31-ogs429-template-edit.sql ghi mã này.
   */
  codeKey: string;
  steps: SeedStep[];
  /** OGS-215 — lịch sử nạp phiên bản (màn xem mẫu của CEO): ai nạp + ghi chú thay đổi. */
  loadedBy?: string;
  note?: string;
}

const LEAD = PIC_ROLE_PROJECT_LEAD;

export const UGC_BOOKING_V1: SeedTemplate = {
  name: "UGC Booking",
  description: "Booking creator làm nội dung UGC: brief → shortlist → sample → duyệt → đăng → báo cáo.",
  serviceCategoryMatch: "UGC",
  version: 1,
  codeKey: "ugc-booking@1",
  steps: [
    { stepKey: "brief", title: "Brief", groupName: "Chuẩn bị", offsetDays: 1, picRole: LEAD, description: "Chốt brief nội dung với khách." },
    { stepKey: "shortlist", title: "Shortlist creator", groupName: "Chuẩn bị", offsetDays: 3, picRole: LEAD, description: "Lập danh sách creator phù hợp, gửi khách chọn." },
    { stepKey: "sample", title: "Sample", groupName: "Sản xuất", offsetDays: 7, picRole: LEAD, description: "Creator làm sample theo brief." },
    { stepKey: "sample-review", title: "Duyệt sample", groupName: "Sản xuất", offsetDays: 9, picRole: LEAD, description: "Khách duyệt sample, gom góp ý sửa." },
    { stepKey: "publish", title: "Đăng bài", groupName: "Đăng & báo cáo", offsetDays: 12, picRole: LEAD, description: "Đăng bài theo lịch đã chốt." },
    { stepKey: "report", title: "Báo cáo", groupName: "Đăng & báo cáo", offsetDays: 19, picRole: LEAD, description: "Tổng hợp số liệu, gửi báo cáo cho khách." },
  ],
};

// ---------- Commerce Operations (OGS-80, spec mục 6.3 — PO soạn). Mỗi tab trang 04 = 1 mẫu; nút "Áp checklist" tìm mẫu theo TÊN
// (COMMERCE_TEMPLATE_NAME — src/lib/commerce/commerce-catalog.ts). Mọi bước: PIC = Phụ trách dự án, hạn = ngày bắt đầu + N ngày.

type StepRow = readonly [stepKey: string, title: string, groupName: string, offsetDays: number];
const leadSteps = (rows: readonly StepRow[]): SeedStep[] =>
  rows.map(([stepKey, title, groupName, offsetDays]) => ({ stepKey, title, groupName, offsetDays, picRole: LEAD, description: null }));

export const ECOMMERCE_OPS_V1: SeedTemplate = {
  name: "E-commerce · Vận hành tuần & sale",
  description: "Vận hành shop trên sàn: việc hằng tuần, chuẩn bị trước đợt sale và đối soát sau sale.",
  serviceCategoryMatch: null,
  version: 1,
  codeKey: "ecom-weekly-sale@1",
  steps: leadSteps([
    ["weekly-stock-price", "Kiểm tồn kho và giá SKU chính", "Vận hành tuần", 0],
    ["weekly-voucher", "Kiểm voucher / khuyến mãi đang chạy", "Vận hành tuần", 0],
    ["weekly-listing", "Cập nhật listing theo kế hoạch tuần", "Vận hành tuần", 2],
    ["weekly-report", "Báo cáo tuần NMV / đơn theo shop", "Vận hành tuần", 6],
    ["presale-sku-price", "Chốt SKU tham gia sale và giá sale", "Trước sale", 7],
    ["presale-voucher", "Duyệt voucher / ưu đãi với khách", "Trước sale", 8],
    ["presale-stock", "Kiểm tồn kho đủ cho sale", "Trước sale", 9],
    ["presale-register", "Đăng ký / cài chương trình trên sàn", "Trước sale", 10],
    ["postsale-reconcile", "Đối soát đơn, hoàn, huỷ sau sale", "Sau sale", 14],
    ["postsale-report", "Báo cáo kết quả sale cho khách", "Sau sale", 16],
  ]),
};

export const SOCIAL_DTC_OPS_V1: SeedTemplate = {
  name: "Social Commerce / DTC · Tracking & đối soát",
  description: "Kiểm tracking trước khi chạy, rồi chạy chiến dịch và đối soát đơn với website.",
  serviceCategoryMatch: null,
  version: 1,
  codeKey: "social-dtc@1",
  steps: leadSteps([
    ["tracking-pixel", "Kiểm pixel trên website / landing", "Tracking trước khi chạy", 0],
    ["tracking-events", "Kiểm sự kiện xem trang / thêm giỏ / thanh toán / mua", "Tracking trước khi chạy", 1],
    ["tracking-utm", "Kiểm UTM cho từng kênh", "Tracking trước khi chạy", 1],
    ["tracking-window", "Chốt cửa sổ ghi nhận và ghi vào hồ sơ", "Tracking trước khi chạy", 1],
    ["tracking-test-order", "Đặt 1 đơn thử, xác nhận được ghi nhận", "Tracking trước khi chạy", 2],
    ["run-plan-approve", "Duyệt kế hoạch content và ngân sách với khách", "Chạy & đối soát", 2],
    ["run-launch", "Bật chiến dịch", "Chạy & đối soát", 3],
    ["run-reconcile", "Đối soát đơn: số đơn quảng cáo ghi nhận so với đơn thực trên web", "Chạy & đối soát", 10],
    ["run-funnel-report", "Báo cáo funnel theo KPI", "Chạy & đối soát", 14],
  ]),
};

export const CROSS_BORDER_OPS_V1: SeedTemplate = {
  name: "Cross-border · Go/No-go",
  description: "Chuẩn bị bán ra thị trường mới và họp quyết định go / no-go với khách.",
  serviceCategoryMatch: null,
  version: 1,
  codeKey: "cross-border@1",
  steps: leadSteps([
    ["prep-market", "Xác nhận thị trường và nền tảng", "Chuẩn bị", 0],
    ["prep-sku-price", "Chốt SKU và giá bán theo tiền tệ", "Chuẩn bị", 3],
    ["prep-landed-cost", "Ước tính landed cost", "Chuẩn bị", 5],
    ["prep-documents", "Kiểm giấy tờ và gắn link bằng chứng", "Chuẩn bị", 7],
    ["prep-fulfillment", "Chốt kho / fulfillment", "Chuẩn bị", 7],
    ["prep-distribution", "Kiểm điều kiện phân phối của nền tảng", "Chuẩn bị", 7],
    ["gonogo-meeting", "Họp go/no-go với khách, ghi quyết định", "Go/No-go", 10],
    ["gonogo-launch", "Mở bán nếu Go", "Go/No-go", 14],
  ]),
};

// ---------- OGS-215: mẫu checklist "E-commerce · Vận hành" (tự sinh theo kỳ + Áp mẫu). Nội dung: src/lib/ecom-ops/ecom-ops-model.ts. ----------
// Nạp phiên bản mới = thêm 1 SeedTemplate cùng tên, version + 1, kèm loadedBy + note (hiện ở màn xem mẫu của CEO). Mẫu "Vận hành tuần &
// sale" cũ giữ nguyên cho nút "Áp checklist" của trang Commerce.

/** Bước checklist E-com → bước nạp (PIC = Phụ trách nhãn; hạn theo mã, không dùng offsetDays). */
const opsSeedSteps = (steps: readonly OpsStepDef[]): SeedStep[] =>
  steps.map((s) => ({
    stepKey: s.stepKey,
    title: s.title,
    groupName: s.groupName,
    offsetDays: 0,
    picRole: PIC_ROLE_BRAND_OWNER,
    description: s.description,
    cycle: s.cycle,
    dueCode: s.dueCode,
    dueOffset: s.dueOffset,
    dueTime: s.dueTime,
    platform: s.platform,
    opsGroup: s.opsGroup,
    parentStepKey: s.parentStepKey,
  }));

export const ECOM_OPS_TEMPLATE_V1: SeedTemplate = {
  name: ECOM_OPS_TEMPLATE_NAME,
  description: "Checklist vận hành sàn theo kỳ: Daily mỗi sàn, Daily report cả nhãn, thứ Sáu, ngày 5 hằng tháng; live, campaign, sự kiện qua Áp mẫu.",
  serviceCategoryMatch: null,
  version: 1,
  codeKey: "ecom-ops@1",
  loadedBy: "Dev (script dữ liệu OGS-215)",
  note: "Bản đầu: gộp mẫu Vận hành tuần & sale v1 với bộ SOP 6.2. Giờ hạn mặc định 17:00.",
  steps: opsSeedSteps(ECOM_OPS_STEPS_V1),
};

/** OGS-427 — bản 2 theo bộ chuẩn 24 việc của Anna (10 việc cha, 52 mục con). Mô tả mẫu (cấp mẫu) giữ như lúc tạo — seed không sửa mẫu đã có. */
export const ECOM_OPS_TEMPLATE_V2: SeedTemplate = {
  ...ECOM_OPS_TEMPLATE_V1,
  version: 2,
  codeKey: "ecom-ops@2",
  loadedBy: "Dev (script dữ liệu OGS-427)",
  note:
    "Bản 2 theo bộ chuẩn 24 việc của Anna: 10 việc cha, 52 mục con. So bản 1: giữ 16, ghi rõ 13, chuyển 2 (Calendar campaign tháng, Plan ads tháng sang Kế hoạch tháng sau), thêm 21. " +
    "Thêm Kế hoạch tháng sau (hạn ngày 25) và Lỗi sàn cần AM xử lý. Mô tả việc cha ghi các dòng nghiệm thu.",
  steps: opsSeedSteps(ECOM_OPS_STEPS_V2),
};

/**
 * OGS-429 mục 5b — bản 3: giống hệt bản 2, chỉ đổi dòng nghiệm thu 5.1 ("(số giờ: chưa xác nhận)" → "(trong 4 giờ làm việc)"). Bản 2 giữ chữ cũ.
 * Mẫu chưa có bản sửa trên màn hình → tự thành bản đang dùng; đã có → "chờ áp".
 */
export const ECOM_OPS_TEMPLATE_V3: SeedTemplate = {
  ...ECOM_OPS_TEMPLATE_V2,
  version: 3,
  codeKey: "ecom-ops@3",
  loadedBy: "Dev (script dữ liệu OGS-429)",
  note: "Đổi nghiệm thu 5.1: chuyển lỗi cho AM trong 4 giờ làm việc",
  steps: opsSeedSteps(ECOM_OPS_STEPS_V3),
};

/** OGS-427 — mẫu việc một lần / theo dịp (chỉ tạo khi bấm Áp mẫu, không tự sinh). Tên bắt đầu "E-commerce · " → nguồn E-commerce ở Áp mẫu. */
export const ECOM_LAUNCH_TEMPLATE_V1: SeedTemplate = {
  name: ECOM_LAUNCH_TEMPLATE_NAME,
  description: "Việc một lần của nhãn: khởi động dự án, dựng nền gian hàng, ra mắt sản phẩm mới, bàn giao khi kết thúc hợp đồng — tạo qua Áp mẫu.",
  serviceCategoryMatch: null,
  version: 1,
  codeKey: "ecom-launch@1",
  loadedBy: "Dev (script dữ liệu OGS-427)",
  note: "Bản đầu theo bộ chuẩn 24 việc của Anna: 4 việc cha, 16 mục con. Mô tả việc cha ghi các dòng nghiệm thu.",
  steps: opsSeedSteps(ECOM_LAUNCH_STEPS_V1),
};

/** Thứ tự nạp: cùng mẫu thì phiên bản nhỏ trước (seed bỏ qua bản code đã nạp — theo codeKey —, không sửa). */
export const PROCESS_TEMPLATE_SEEDS: readonly SeedTemplate[] = [
  UGC_BOOKING_V1,
  ECOMMERCE_OPS_V1,
  SOCIAL_DTC_OPS_V1,
  CROSS_BORDER_OPS_V1,
  ECOM_OPS_TEMPLATE_V1,
  ECOM_OPS_TEMPLATE_V2,
  ECOM_OPS_TEMPLATE_V3,
  ECOM_LAUNCH_TEMPLATE_V1,
];
