// OGS-215 — mẫu checklist "E-commerce · Vận hành" + bảng bật tắt sàn × nhóm theo nhãn (THUẦN — dùng chung server / client / test).
// Mẫu = 1 phiên bản ProcessTemplate có bước cha (việc cha) và bước con (parentStepKey — mục checklist = việc con). Mỗi bước có chu kỳ
// (once | daily | weekly | monthly | campaign | event), mã hạn (D | FRI | M5 | M25 | D-n | D+n), giờ hạn (mặc định 17:00), sàn (shopee | tiktok |
// all = mỗi sàn 1 việc | none = cả nhãn), nhóm (OPS | CAM | ADS | LIVE | AFF_VID | REP).
// Hàm sinh (src/lib/ecom-ops/ecom-ops-server.ts) chỉ tự sinh bước cha chu kỳ ngày / tuần / tháng; checklist phiên live, campaign, sự kiện
// chỉ tạo qua Áp mẫu (OS chưa có lịch campaign / live). Mỗi việc có khoá "Nhãn|Sàn|ECOM_OPS.<bước>|Kỳ" — sinh lại không ra trùng.

import { addDays, type Ymd } from "@/lib/calendar-time";
import { dedupeKey } from "@/lib/recurrence/recurrence-model";
import {
  DEFAULT_DUE_TIME,
  dueDateForCode,
  type DueCode,
  isoWeekKey,
  isoWeekStart,
  isWorkingDay,
  nextWorkingDay,
  type HolidaySet,
} from "@/lib/recurrence/work-calendar-model";

export const ECOM_OPS_TEMPLATE_CODE = "ECOM_OPS";
export const ECOM_OPS_TEMPLATE_NAME = "E-commerce · Vận hành";

export const OPS_PLATFORMS = ["shopee", "tiktok"] as const;
export type OpsPlatform = (typeof OPS_PLATFORMS)[number];
export const OPS_GROUPS = ["OPS", "CAM", "ADS", "LIVE", "AFF_VID", "REP"] as const;
export type OpsGroup = (typeof OPS_GROUPS)[number];
export const STEP_CYCLES = ["once", "daily", "weekly", "monthly", "campaign", "event"] as const;
export type StepCycle = (typeof STEP_CYCLES)[number];
/** Chu kỳ tự sinh theo lịch (còn lại chỉ qua Áp mẫu). */
export const AUTO_CYCLES: readonly StepCycle[] = ["daily", "weekly", "monthly"];
export const STEP_PLATFORMS = ["shopee", "tiktok", "all", "none"] as const;
export type StepPlatform = (typeof STEP_PLATFORMS)[number];

/** Vai trò PIC "Phụ trách nhãn": người phụ trách nhãn → người phụ trách khách → để trống. */
export const PIC_ROLE_BRAND_OWNER = "BRAND_OWNER";

/** Nhóm màn Áp mẫu (W08). */
export const GROUP_PLAN = "Plan";
export const GROUP_EXECUTION = "Execution";

export function isOpsPlatform(v: unknown): v is OpsPlatform {
  return typeof v === "string" && (OPS_PLATFORMS as readonly string[]).includes(v);
}
export function isOpsGroup(v: unknown): v is OpsGroup {
  return typeof v === "string" && (OPS_GROUPS as readonly string[]).includes(v);
}

export const ECOM_OPS_MSG = {
  toggleDenied: "Chỉ Manager hoặc Admin bật tắt được vận hành sàn của nhãn",
  generateDenied: "Chỉ Manager hoặc Admin bấm được Sinh kỳ này",
  viewDenied: "Chỉ CEO hoặc Admin xem được mẫu vận hành",
  brandNotFound: "Nhãn không tồn tại hoặc bạn không xem được",
  projectInvalid: "Dự án không thuộc khách của nhãn này hoặc đã đóng — chọn PRJ đang chạy",
  templateMissing: "Chưa nạp mẫu E-commerce · Vận hành — tải lại sau ít phút",
  missingProjectTitle: "Nhãn chưa có PRJ cho việc vận hành sàn",
} as const;

// ---------- Bước mẫu ----------

export interface OpsStepDef {
  stepKey: string;
  title: string;
  /** Plan / Execution (nhóm ở màn Áp mẫu). */
  groupName: string;
  cycle: StepCycle;
  dueCode: DueCode;
  dueOffset: number;
  dueTime: string;
  platform: StepPlatform;
  opsGroup: OpsGroup;
  parentStepKey: string | null;
  description: string | null;
}

type Row = readonly [
  stepKey: string,
  title: string,
  opsGroup: OpsGroup,
  opts?: { due?: OpsStepDef["dueCode"]; offset?: number; time?: string; platform?: StepPlatform },
];

function checklist(
  parent: {
    stepKey: string;
    title: string;
    groupName: string;
    cycle: StepCycle;
    due: OpsStepDef["dueCode"];
    offset?: number;
    platform: StepPlatform;
    opsGroup: OpsGroup;
    time?: string;
    description?: string;
  },
  items: readonly Row[],
): OpsStepDef[] {
  const head: OpsStepDef = {
    stepKey: parent.stepKey,
    title: parent.title,
    groupName: parent.groupName,
    cycle: parent.cycle,
    dueCode: parent.due,
    dueOffset: parent.offset ?? 0,
    dueTime: parent.time ?? DEFAULT_DUE_TIME,
    platform: parent.platform,
    opsGroup: parent.opsGroup,
    parentStepKey: null,
    description: parent.description ?? null,
  };
  return [
    head,
    ...items.map(([stepKey, title, opsGroup, o]) => ({
      stepKey,
      title,
      groupName: parent.groupName,
      cycle: parent.cycle,
      dueCode: o?.due ?? parent.due,
      dueOffset: o?.offset ?? 0,
      dueTime: o?.time ?? head.dueTime,
      platform: o?.platform ?? parent.platform,
      opsGroup,
      parentStepKey: parent.stepKey,
      description: null,
    })),
  ];
}

/**
 * Nội dung mẫu "E-commerce · Vận hành" v1 (gộp "Vận hành tuần & sale v1" + bộ SOP 6.2 — spec mục 3 yêu cầu gốc). Đổi nội dung → thêm
 * PHIÊN BẢN MỚI (src/lib/process-templates/seed-data.ts), không sửa phiên bản đã nạp.
 */
export const ECOM_OPS_STEPS_V1: readonly OpsStepDef[] = [
  // Hằng ngày, mỗi nhãn mỗi sàn.
  ...checklist({ stepKey: "daily", title: "Checklist Daily", groupName: GROUP_EXECUTION, cycle: "daily", due: "D", platform: "all", opsGroup: "OPS" }, [
    ["daily-raw", "Raw số liệu Seller Center, Ads, Affiliate", "REP", { time: "10:00" }],
    ["daily-cs", "Trực CS, log issue", "OPS"],
    ["daily-orders", "Đơn chờ, hoàn hủy, tồn quà", "OPS"],
    ["daily-ads", "Kiểm spend, pacing, CIR", "ADS"],
  ]),
  // Hằng ngày, cả nhãn.
  ...checklist({ stepKey: "daily-report", title: "Daily report", groupName: GROUP_EXECUTION, cycle: "daily", due: "D", platform: "none", opsGroup: "REP" }, []),
  // Hằng ngày khi có live — chỉ qua Áp mẫu (ngày bắt đầu = ngày live).
  ...checklist({ stepKey: "live", title: "Checklist phiên live", groupName: GROUP_EXECUTION, cycle: "event", due: "D", platform: "all", opsGroup: "LIVE" }, [
    ["live-host", "Chốt host, kịch bản, SKU hero, voucher", "LIVE", { due: "D-n", offset: 1 }],
    ["live-sample", "Kiểm sample, cài deal trước sóng", "LIVE"],
    ["live-review", "Đối soát hiệu quả phiên", "LIVE", { due: "D+n", offset: 1 }],
  ]),
  // Thứ Sáu.
  ...checklist({ stepKey: "weekly-fri", title: "Checklist thứ Sáu", groupName: GROUP_EXECUTION, cycle: "weekly", due: "FRI", platform: "all", opsGroup: "OPS" }, [
    ["fri-shop", "Kiểm quyền CS, listing lỗi, tồn hero SKU, shop health", "OPS"],
    ["fri-ads", "Số dư ads, top-up", "ADS"],
    ["fri-aff", "Commission, creator", "AFF_VID"],
    ["fri-video", "Lịch và đăng video shop", "AFF_VID"],
    ["fri-calendar", "Cập nhật calendar campaign tuần", "CAM"],
    ["fri-voucher", "Kiểm voucher, khuyến mãi đang chạy", "CAM"],
  ]),
  ...checklist({ stepKey: "weekly-report", title: "Weekly report theo sàn và SOG", groupName: GROUP_EXECUTION, cycle: "weekly", due: "FRI", platform: "all", opsGroup: "REP" }, []),
  // Ngày 5 hằng tháng.
  ...checklist({ stepKey: "monthly-m5", title: "Checklist ngày 5 hằng tháng", groupName: GROUP_PLAN, cycle: "monthly", due: "M5", platform: "all", opsGroup: "CAM" }, [
    ["m5-calendar", "Calendar campaign tháng", "CAM"],
    ["m5-ads-plan", "Plan ads tháng", "ADS"],
    ["m5-packages", "Đối chiếu gói Seller Booster, AMS, VCX", "OPS"],
    ["m5-summary", "Tổng kết tháng", "REP"],
    ["m5-evidence", "Evidence ad spend và deliverable cho nghiệm thu", "REP"],
  ]),
  // Theo campaign — chỉ qua Áp mẫu (ngày bắt đầu = ngày campaign).
  ...checklist({ stepKey: "campaign", title: "Checklist campaign", groupName: GROUP_PLAN, cycle: "campaign", due: "D", platform: "all", opsGroup: "CAM" }, [
    ["cp-gate", "Đọc điều kiện cổng, gap deal", "CAM", { due: "D-n", offset: 3 }],
    ["cp-sku", "Chốt SKU, giá sale", "CAM", { due: "D-n", offset: 3 }],
    ["cp-voucher", "Duyệt voucher với khách", "CAM", { due: "D-n", offset: 2 }],
    ["cp-stock", "Kiểm tồn đủ cho sale", "OPS", { due: "D-n", offset: 2 }],
    ["cp-setup", "Cài Flash Sale, voucher, deal", "CAM", { due: "D-n", offset: 1 }],
    ["cp-open", "Kiểm khi mở", "OPS"],
    ["cp-reconcile", "Đối soát đơn, hoàn, hủy", "OPS", { due: "D+n", offset: 2 }],
    ["cp-report", "Báo cáo kết quả sale", "REP", { due: "D+n", offset: 3 }],
  ]),
  // Theo sự kiện — tạo khi cần qua Áp mẫu.
  ...checklist({ stepKey: "event", title: "Checklist theo sự kiện", groupName: GROUP_EXECUTION, cycle: "event", due: "D", platform: "all", opsGroup: "OPS" }, [
    ["ev-sync", "Sync SKU, giá, tồn", "OPS"],
    ["ev-qc-asset", "QC asset", "AFF_VID"],
    ["ev-qc-ads", "QC campaign ads", "ADS"],
    ["ev-aff-asset", "Asset hợp tác affiliate", "AFF_VID"],
    ["ev-brief", "Brief KV, thumbnail, SiS", "AFF_VID"],
  ]),
];

// ---------- OGS-427: bộ chuẩn 24 việc của Anna ----------

/**
 * Dòng nghiệm thu (lời của Anna, spec OGS-427 mục 1C) — chép đúng chữ, không đổi ngưỡng. Mô tả việc cha = các dòng có mã ghi ở việc cha,
 * mỗi dòng 1 đoạn (xuống dòng "\n"; Áp mẫu / hàm sinh đổi thành mỗi dòng 1 <p>). Dòng "(đề xuất thêm)" là phần bổ sung ngoài 24 việc gốc.
 * Anna chốt 31/12/2026: 2.2 giữ nguyên chữ (công thức GMV tự nhiên chốt theo brand lúc khởi động); 5.1 tách 2 mốc (giờ chuyển lỗi cho AM
 * để nghiệm thu, giờ AM trả lời chỉ theo dõi); 1.4 đo theo việc xử lý vi phạm (không đếm điểm phạt còn lại trên shop). Đã chốt đủ —
 * đổi chữ sau khi bản 2 đã nạp thì nạp phiên bản mới (không sửa phiên bản đã nạp).
 */
export const ECOM_ACCEPTANCE: Readonly<Record<string, string>> = {
  "0.1": "0.1 (đề xuất thêm): Client xác nhận bằng văn bản danh sách sàn, shop, hạng mục đã mua và đầu mối hai bên.",
  "0.2": "0.2 (đề xuất thêm): Team vào được mọi tài khoản cần dùng bằng quyền riêng của từng người.",
  "0.3": "0.3 (đề xuất thêm): Mỗi chỉ số trong bảng có số, nguồn và người chốt. Ô thiếu ghi “chưa có data”.",
  "0.4": "0.4 (đề xuất thêm): Shop bán được và hồ sơ Mall đã nộp đủ. Sàn duyệt lúc nào thì theo dõi riêng.",
  "1.1": "1.1: Xây dựng kế hoạch tháng/chiến dịch, xác định rõ 3 chỉ số: GMV sau hoàn/hủy, ngân sách tối đa và điểm hòa vốn.",
  "1.2": "1.2: 100% Hero SKU đạt điểm tối ưu hiển thị tốt trên Seller Center; ảnh bìa rõ USP, đầy đủ video thực tế và bảng quy đổi size.",
  "1.3": "1.3: Đồng bộ Shop Voucher, Flash Sale, Combo tăng AOV; không để xảy ra tình trạng chồng mã gây âm biên lợi nhuận ròng.",
  "1.4": "1.4: Cập nhật báo cáo chỉ số mỗi sáng; mọi vi phạm mới có người nhận xử lý và kháng nghị đúng hạn của sàn; 100% khiếu nại sàn được phản hồi đúng hạn.",
  "1.5": "1.5: Đảm bảo tồn kho theo size/màu đủ bán tối thiểu 4–7 ngày trước khi đẩy traffic; tỷ lệ hủy đơn do lỗi shop dưới 1%.",
  "1.6": "1.6: 100% video lên sóng đúng khung giờ cam kết; kiểm tra giá, tồn kho và mã ghim giỏ hàng Live trước giờ phát 30 phút.",
  "1.7": "1.7 (đề xuất thêm): Trả lời tin nhắn trong khung giờ đã bán cho client. Báo giá chuẩn hiện ghi 8:00 đến 22:00, tối đa 1.500 tin nhắn mỗi shop mỗi tháng.",
  "2.1": "2.1: Tách bạch Product GMV Max và LIVE GMV Max trên một tài khoản quảng cáo chính; không trùng lặp sản phẩm gây tự cạnh tranh.",
  "2.2": "2.2: ROI thực tế sau hoàn/hủy duy trì trên ngưỡng hòa vốn của từng SKU; tỷ trọng GMV tự nhiên duy trì tối thiểu 35–40%.",
  "2.3": "2.3: Duy trì tối thiểu 4–11 video mới/tuần được cấp quyền chạy Ads cho nhóm sản phẩm chủ lực, hạn chế bão hòa nội dung và giữ chi phí chuyển đổi ổn định.",
  "2.4": "2.4: Chi tiêu đúng hạn mức ngân sách được duyệt; CTR và chi phí trên mỗi lượt xem trang sản phẩm đạt chuẩn ngành hàng.",
  "3.1": "3.1: Hoàn thiện banner trang chủ đúng nhận diện thương hiệu, tối thiểu 1 bộ/tháng hoặc trước Mega Sale 7 ngày.",
  "3.2": "3.2: Bàn giao đủ định mức video tháng; phân tách nội dung kéo CTR (phối đồ), chốt đơn (thử thật), giảm hoàn (chọn size) và gắn nhãn AI đúng luật.",
  "3.3": "3.3: Phê duyệt kịch bản khung 120 phút, bảng Q&A xử lý từ chối, danh sách từ ngữ cấm và hoàn tất xác thực danh tính Host trước khi phát.",
  "4.1": "4.1: Chốt số lượng mẫu xuất kho và tỷ trọng doanh thu mục tiêu từ Affiliate theo từng tháng/chiến dịch.",
  "4.2": "4.2: Gửi lời mời đúng tệp ngành hàng; chỉ duyệt mẫu cho kênh có tỷ lệ trả bài cao; tỷ lệ KOC lên video sau nhận mẫu đạt tối thiểu 60–70%.",
  "4.3": "4.3: Bàn giao danh sách KOC có chỉ số GPM và doanh số lịch sử phù hợp tệp khách hàng; kết nối với network độc quyền của agency.",
  "4.4": "4.4: 100% KOC nhận brief có mục công dụng có căn cứ pháp lý; cài chuẩn Target Plan và khóa mã ưu đãi độc quyền cho nhóm KOC bán tốt.",
  "5.1": "5.1: Chuyển trực tiếp các lỗi duyệt sản phẩm, giới hạn ngành hàng hoặc sự cố kỹ thuật tới AM. Nghiệm thu team theo giờ chuyển lỗi cho AM (số giờ: chưa xác nhận). Giờ AM trả lời chỉ để theo dõi, quá 48 giờ thì báo client.",
  "5.2": "5.2: Đăng ký các gói voucher tài trợ, suất hiển thị ngày đôi Mega Sale và kích hoạt gói giao nhanh 24H/trong ngày nếu đủ điều kiện.",
  "6.1": "6.1: Lập bảng đối chiếu giá bán, USP và điểm yếu của 3–5 đối thủ trực tiếp, kèm bộ từ khóa có lượng tìm kiếm cao nhất ngành.",
  "6.2": "6.2: Chốt thông điệp bán hàng cốt lõi; hoàn tất đánh giá thật và chạy test 3–5 góc video với ngân sách kiểm soát trước khi đẩy mạnh.",
  "7.1": "7.1: Bàn giao báo cáo tháng đúng hạn; doanh thu, chi phí Ads, phí sàn và hoa hồng được đối soát chuẩn sau hoàn/hủy.",
  "7.2": "7.2: Chỉ rõ điểm nghẽn từng khâu (CTR, CVR, tỷ lệ hoàn hàng), kèm phương án hành động cụ thể cho kỳ vận hành tiếp theo.",
  "7.3": "7.3: Lọc danh sách SKU có tín hiệu tăng trưởng và biên lợi nhuận tốt nhất để tái phân bổ ngân sách mở rộng quy mô.",
  "7.4": "7.4 (đề xuất thêm): Client nhận đủ dữ liệu và tài sản, OGS không còn quyền truy cập nào.",
};

/** Mô tả việc cha: các dòng nghiệm thu theo mã, mỗi dòng 1 đoạn (nối "\n"). Mã lạ → lỗi ngay lúc nạp module (test bắt). */
export function acceptanceText(...codes: string[]): string {
  return codes
    .map((c) => {
      const line = ECOM_ACCEPTANCE[c];
      if (!line) throw new Error(`Thiếu dòng nghiệm thu ${c}`);
      return line;
    })
    .join("\n");
}

const AC = acceptanceText;

/**
 * "E-commerce · Vận hành" v2 (OGS-427 mục 1A — bộ chuẩn 24 việc của Anna): 10 việc cha, 52 mục con. So v1: giữ 16 mục, ghi rõ 13, chuyển 2
 * (m5-calendar, m5-ads-plan sang "Kế hoạch tháng sau"), thêm 21. Mục có từ v1 giữ khoá cũ (khoá chống trùng của việc cha không đổi →
 * kỳ đang chạy không sinh trùng). Giờ hạn mặc định 17:00.
 */
export const ECOM_OPS_STEPS_V2: readonly OpsStepDef[] = [
  // Hằng ngày, mỗi sàn.
  ...checklist(
    { stepKey: "daily", title: "Checklist Daily", groupName: GROUP_EXECUTION, cycle: "daily", due: "D", platform: "all", opsGroup: "OPS", description: AC("1.4", "1.5", "1.7") },
    [
      ["daily-raw", "Raw số liệu Seller Center, Ads, Affiliate và run rate tháng", "REP", { time: "10:00" }],
      ["daily-cs", "Trực CS, trả lời đánh giá thấp, log issue", "OPS"],
      ["daily-violation", "Xử lý vi phạm và khiếu nại sàn trước hạn", "OPS"],
      ["daily-orders", "Đơn chờ, đơn trễ, hoàn hủy, tồn quà", "OPS"],
      ["daily-ads", "Kiểm spend, pacing, CIR", "ADS"],
      ["daily-flash-sale", "Cài Flash Sale ngày mai, nếu chưa cài cả tháng", "CAM"],
    ],
  ),
  // Hằng ngày, cả nhãn.
  ...checklist(
    { stepKey: "daily-report", title: "Daily report", groupName: GROUP_EXECUTION, cycle: "daily", due: "D", platform: "none", opsGroup: "REP", description: AC("1.4") },
    [],
  ),
  // Thứ Sáu, mỗi sàn.
  ...checklist(
    {
      stepKey: "weekly-fri",
      title: "Checklist thứ Sáu",
      groupName: GROUP_EXECUTION,
      cycle: "weekly",
      due: "FRI",
      platform: "all",
      opsGroup: "OPS",
      description: AC("1.5", "1.6", "2.2", "2.3", "4.2"),
    },
    [
      ["fri-shop", "Kiểm quyền CS, listing lỗi, tồn hero SKU, shop health", "OPS"],
      ["fri-stock-days", "Tính số ngày đủ bán từng Hero SKU, dưới 4 ngày thì báo Ads và Live", "OPS"],
      ["fri-ads", "Số dư ads, top-up", "ADS"],
      ["fri-roi", "ROI sau hoàn/hủy theo SKU, so với điểm hòa vốn", "ADS"],
      ["fri-video-ads", "Video mới đã được cấp quyền chạy Ads", "ADS"],
      ["fri-aff", "Commission, creator: lời mời, duyệt mẫu, tỷ lệ trả bài", "AFF_VID"],
      ["fri-video", "Lịch và đăng video shop đúng khung giờ", "AFF_VID"],
      ["fri-calendar", "Cập nhật calendar campaign tuần", "CAM"],
      ["fri-voucher", "Kiểm voucher, khuyến mãi đang chạy, không chồng mã", "CAM"],
    ],
  ),
  ...checklist(
    { stepKey: "weekly-report", title: "Weekly report theo sàn và SOG", groupName: GROUP_EXECUTION, cycle: "weekly", due: "FRI", platform: "all", opsGroup: "REP", description: AC("7.2") },
    [],
  ),
  // Ngày 25 hằng tháng (M25), mỗi sàn — sinh từ đầu tháng như các việc tháng khác.
  ...checklist(
    {
      stepKey: "monthly-plan",
      title: "Kế hoạch tháng sau",
      groupName: GROUP_PLAN,
      cycle: "monthly",
      due: "M25",
      platform: "all",
      opsGroup: "CAM",
      description: AC("1.1", "1.3", "2.1", "2.4", "3.1", "3.2", "3.3", "4.1", "4.4", "5.2"),
    },
    [
      ["plan-targets", "Chốt GMV sau hoàn/hủy, ngân sách tối đa, điểm hòa vốn", "CAM"],
      ["m5-calendar", "Calendar campaign tháng và đăng ký cổng campaign", "CAM"],
      ["m5-ads-plan", "Plan ads tháng, rà cấu trúc GMV Max, hạn mức đã duyệt", "ADS"],
      ["plan-am-register", "Đăng ký voucher tài trợ, suất hiển thị, gói giao nhanh với AM", "CAM"],
      ["plan-pricing", "Duyệt bảng giá sau mọi mã, cài voucher, Flash Sale, quà tặng tháng", "CAM"],
      ["plan-banner", "Banner, thumbnail, SIS tháng", "AFF_VID"],
      ["plan-video", "Định mức video và kịch bản theo mục đích", "AFF_VID"],
      ["plan-live", "Lịch live, kịch bản 120 phút, Q&A, từ cấm", "LIVE"],
      ["plan-affiliate", "Số mẫu, tỷ trọng doanh thu Affiliate, Target Plan, mã KOC", "AFF_VID"],
    ],
  ),
  // Ngày 5 hằng tháng, mỗi sàn.
  ...checklist(
    {
      stepKey: "monthly-m5",
      title: "Checklist ngày 5 hằng tháng",
      groupName: GROUP_PLAN,
      cycle: "monthly",
      due: "M5",
      platform: "all",
      opsGroup: "CAM",
      description: AC("7.1", "7.2", "7.3"),
    },
    [
      ["m5-packages", "Đối chiếu gói Seller Booster, AMS, VCX", "OPS"],
      ["m5-summary", "Tổng kết tháng: điểm nghẽn CTR, CVR, hoàn hàng và việc kỳ sau", "REP"],
      ["m5-reconcile", "Đối soát doanh thu, Ads, phí sàn, hoa hồng sau hoàn/hủy", "REP"],
      ["m5-evidence", "Evidence ad spend và deliverable cho nghiệm thu", "REP"],
      ["m5-hero-visibility", "Rà điểm hiển thị từng Hero SKU", "OPS"],
      ["m5-sku-potential", "Lọc SKU tiềm năng, đề xuất chuyển ngân sách", "REP"],
    ],
  ),
  // Theo campaign — chỉ qua Áp mẫu (ngày bắt đầu = ngày campaign).
  ...checklist(
    {
      stepKey: "campaign",
      title: "Checklist campaign",
      groupName: GROUP_PLAN,
      cycle: "campaign",
      due: "D",
      platform: "all",
      opsGroup: "CAM",
      description: AC("1.3", "1.5", "3.1", "4.3"),
    },
    [
      ["cp-koc", "Danh sách KOC trả phí hoặc trao đổi, client duyệt", "AFF_VID", { due: "D-n", offset: 14 }],
      ["cp-banner", "Banner campaign lên trang chủ", "AFF_VID", { due: "D-n", offset: 7 }],
      ["cp-gate", "Đọc điều kiện cổng, gap deal", "CAM", { due: "D-n", offset: 3 }],
      ["cp-sku", "Chốt SKU, giá sale", "CAM", { due: "D-n", offset: 3 }],
      ["cp-voucher", "Duyệt voucher với khách, tính trường hợp chồng mã", "CAM", { due: "D-n", offset: 2 }],
      ["cp-stock", "Kiểm tồn đủ cho sale, tối thiểu 4 đến 7 ngày bán", "OPS", { due: "D-n", offset: 2 }],
      ["cp-setup", "Cài Flash Sale, voucher, deal", "CAM", { due: "D-n", offset: 1 }],
      ["cp-open", "Kiểm khi mở, chụp giá cuối ở bước thanh toán", "OPS"],
      ["cp-reconcile", "Đối soát đơn, hoàn, hủy", "OPS", { due: "D+n", offset: 2 }],
      ["cp-report", "Báo cáo kết quả sale", "REP", { due: "D+n", offset: 3 }],
    ],
  ),
  // Phiên live — chỉ qua Áp mẫu (ngày bắt đầu = ngày live).
  ...checklist(
    { stepKey: "live", title: "Checklist phiên live", groupName: GROUP_EXECUTION, cycle: "event", due: "D", platform: "all", opsGroup: "LIVE", description: AC("1.6", "3.3") },
    [
      ["live-host", "Chốt host, kịch bản, SKU hero, voucher", "LIVE", { due: "D-n", offset: 1 }],
      ["live-host-verify", "Host đã xác thực danh tính, đủ giấy tờ sản phẩm", "LIVE", { due: "D-n", offset: 1 }],
      ["live-sample", "Trước giờ phát 30 phút: kiểm sample, deal, giá, tồn, mã ghim", "LIVE"],
      ["live-review", "Đối soát hiệu quả phiên", "LIVE", { due: "D+n", offset: 1 }],
    ],
  ),
  // Theo sự kiện — tạo khi cần qua Áp mẫu.
  ...checklist(
    { stepKey: "event", title: "Checklist theo sự kiện", groupName: GROUP_EXECUTION, cycle: "event", due: "D", platform: "all", opsGroup: "OPS", description: AC("4.4") },
    [
      ["ev-sync", "Sync SKU, giá, tồn", "OPS"],
      ["ev-qc-asset", "QC asset, gắn nhãn AI khi thuộc diện", "AFF_VID"],
      ["ev-qc-ads", "QC campaign ads", "ADS"],
      ["ev-aff-asset", "Asset và brief affiliate, công dụng có căn cứ đã duyệt", "AFF_VID"],
      ["ev-brief", "Brief KV, thumbnail, SiS", "AFF_VID"],
    ],
  ),
  // Lỗi sàn — Áp mẫu khi phát sinh (ngày bắt đầu = ngày phát hiện). Hạn việc cha = hạn mục con muộn nhất (D+2).
  ...checklist(
    {
      stepKey: "am-issue",
      title: "Lỗi sàn cần AM xử lý",
      groupName: GROUP_EXECUTION,
      cycle: "event",
      due: "D+n",
      offset: 2,
      platform: "all",
      opsGroup: "OPS",
      description: AC("5.1"),
    },
    [
      ["am-log", "Ghi shop, SKU, ảnh lỗi, giờ phát hiện", "OPS", { due: "D" }],
      ["am-send", "Gửi AM đủ thông tin, ghi giờ gửi", "OPS", { due: "D" }],
      ["am-follow", "Theo dõi giờ AM trả lời, quá 48 giờ thì báo client", "OPS", { due: "D+n", offset: 2 }],
    ],
  ),
];

// ---------- OGS-429: bản 3 "E-commerce · Vận hành" ----------

/**
 * Dòng nghiệm thu 5.1 của bản 3 (Thiên An chốt 31/12/2026): cụm "(số giờ: chưa xác nhận)" → "(trong 4 giờ làm việc)". KHÔNG sửa
 * ECOM_ACCEPTANCE["5.1"] — bản 2 (đã nạp, đang có trong lịch sử) giữ chữ cũ.
 */
export const ECOM_ACCEPTANCE_5_1_V3 =
  "5.1: Chuyển trực tiếp các lỗi duyệt sản phẩm, giới hạn ngành hàng hoặc sự cố kỹ thuật tới AM. Nghiệm thu team theo giờ chuyển lỗi cho AM (trong 4 giờ làm việc). Giờ AM trả lời chỉ để theo dõi, quá 48 giờ thì báo client.";

/**
 * "E-commerce · Vận hành" v3 (OGS-429 mục 5b): giống hệt v2 (việc cha, mục con, stepKey, thứ tự, hạn, nhóm, sàn, mô tả), chỉ khác dòng
 * nghiệm thu 5.1 trong mô tả việc cha có dòng đó ("Lỗi sàn cần AM xử lý"). Test ecom-ops-v3-model.test.ts so 2 bản.
 */
export const ECOM_OPS_STEPS_V3: readonly OpsStepDef[] = ECOM_OPS_STEPS_V2.map((s) =>
  s.description?.includes(ECOM_ACCEPTANCE["5.1"]) ? { ...s, description: s.description.replace(ECOM_ACCEPTANCE["5.1"], ECOM_ACCEPTANCE_5_1_V3) } : s,
);

export const ECOM_LAUNCH_TEMPLATE_NAME = "E-commerce · Khởi động, ra mắt, bàn giao";

/**
 * Mẫu "E-commerce · Khởi động, ra mắt, bàn giao" v1 (OGS-427 mục 1B): 4 việc cha, 16 mục con — việc một lần / theo dịp, CHỈ tạo khi bấm Áp
 * mẫu (không chu kỳ ngày / tuần / tháng → hàm sinh không đụng). Ngày bắt đầu = D. Hạn việc cha = hạn mục con muộn nhất.
 */
export const ECOM_LAUNCH_STEPS_V1: readonly OpsStepDef[] = [
  ...checklist(
    {
      stepKey: "kickoff",
      title: "Khởi động dự án",
      groupName: GROUP_PLAN,
      cycle: "once",
      due: "D+n",
      offset: 7,
      platform: "none",
      opsGroup: "OPS",
      description: AC("0.1", "0.2", "0.3"),
    },
    [
      ["kickoff-scope", "Chốt phạm vi, đầu mối, ngày gửi báo cáo tháng", "OPS", { offset: 1 }],
      ["kickoff-access", "Nhận quyền Seller Center, Ads, kho, tài liệu thương hiệu", "OPS", { offset: 3 }],
      ["kickoff-baseline", "Xin giá vốn, phí sàn, số nền, chốt Hero SKU", "REP", { offset: 5 }],
      ["kickoff-thresholds", "Chốt bảng ngưỡng và công thức GMV tự nhiên", "REP", { offset: 7 }],
    ],
  ),
  ...checklist(
    {
      stepKey: "shop-setup",
      title: "Dựng nền gian hàng",
      groupName: GROUP_EXECUTION,
      cycle: "once",
      due: "D+n",
      offset: 10,
      platform: "all",
      opsGroup: "OPS",
      description: AC("0.4", "1.2", "2.1"),
    },
    [
      ["setup-shop-mall", "Mở shop, nộp hồ sơ Mall, chỉ khi client mua", "OPS", { offset: 7 }],
      ["setup-hero-listing", "Chuẩn hóa tên, từ khóa, ảnh bìa, video từng Hero SKU", "OPS", { offset: 10 }],
      ["setup-gmv-max", "Tách Product GMV Max và LIVE GMV Max, không trùng SKU", "ADS", { offset: 10 }],
    ],
  ),
  ...checklist(
    {
      stepKey: "product-launch",
      title: "Ra mắt sản phẩm mới",
      groupName: GROUP_PLAN,
      cycle: "event",
      due: "D+n",
      offset: 22,
      platform: "none",
      opsGroup: "CAM",
      description: AC("6.1", "6.2"),
    },
    [
      ["launch-competitors", "Bảng đối chiếu 3 đến 5 đối thủ, kèm bộ từ khóa", "CAM", { offset: 5 }],
      ["launch-message", "Chốt thông điệp bán hàng cốt lõi", "CAM", { offset: 7 }],
      ["launch-reviews", "Thu đánh giá thật", "AFF_VID", { offset: 14 }],
      ["launch-video-test", "Test 3 đến 5 góc video trong ngân sách đã duyệt", "ADS", { offset: 21 }],
      ["launch-decision", "Chốt đẩy mạnh hoặc dừng", "REP", { offset: 22 }],
    ],
  ),
  ...checklist(
    {
      stepKey: "handover",
      title: "Bàn giao khi kết thúc hợp đồng",
      groupName: GROUP_EXECUTION,
      cycle: "once",
      due: "D+n",
      offset: 5,
      platform: "none",
      opsGroup: "OPS",
      description: AC("7.4"),
    },
    [
      ["handover-assets", "Bàn giao báo cáo, thiết kế, video, danh sách KOC", "REP", { offset: 3 }],
      ["handover-stop-ads", "Dừng quảng cáo và mã do OGS cài, sau khi client đồng ý", "ADS", { offset: 3 }],
      ["handover-access", "Trả quyền truy cập", "OPS", { offset: 5 }],
      ["handover-reconcile", "Chốt đối soát và nghiệm thu cuối", "REP", { offset: 5 }],
    ],
  ),
];

// ---------- Bảng bật tắt ----------

export interface ToggleCell {
  platform: OpsPlatform;
  group: OpsGroup;
  enabled: boolean;
}

/** Lưới đủ 2 sàn × 6 nhóm (ô chưa lưu = tắt). */
export function fullGrid(rows: readonly { platform: string; group: string; enabled: boolean }[]): ToggleCell[] {
  const on = new Set(rows.filter((r) => r.enabled).map((r) => `${r.platform}:${r.group}`));
  return OPS_PLATFORMS.flatMap((platform) => OPS_GROUPS.map((group) => ({ platform, group, enabled: on.has(`${platform}:${group}`) })));
}

function cellOn(cells: readonly ToggleCell[], platform: OpsPlatform | null, group: OpsGroup): boolean {
  return cells.some((c) => c.enabled && c.group === group && (platform === null || c.platform === platform));
}

/** Nhãn có bật ô nào không (bật mẫu). */
export function anyEnabled(cells: readonly ToggleCell[]): boolean {
  return cells.some((c) => c.enabled);
}

// ---------- Kỳ + kế hoạch sinh ----------

export interface CycleOccurrence {
  /** Phần Kỳ của khoá. */
  period: string;
  /** Ngày gốc để tính hạn theo mã. */
  base: Ymd;
}

/**
 * Hôm nay có sinh chu kỳ này không (chỉ kỳ hiện tại). Mọi chu kỳ chỉ sinh vào ngày làm việc (ngày sale đôi vẫn làm):
 *  - daily: kỳ = hôm nay;
 *  - weekly: kỳ = tuần ISO; ngày làm việc nào trong tuần cũng sinh được (lần quét đầu tuần);
 *  - monthly: từ ngày làm việc đầu tiên của tháng (ngày 1 nghỉ → dời), kỳ = tháng đó.
 */
export function cycleOccurrence(cycle: StepCycle, today: Ymd, holidays: HolidaySet): CycleOccurrence | null {
  if (!isWorkingDay(today, holidays)) return null;
  switch (cycle) {
    case "daily":
      return { period: today, base: today };
    case "weekly":
      return { period: isoWeekKey(today), base: isoWeekStart(today) };
    case "monthly": {
      const first = nextWorkingDay(`${today.slice(0, 8)}01`, holidays);
      return today >= first ? { period: today.slice(0, 7), base: `${today.slice(0, 8)}01` } : null;
    }
    default:
      return null;
  }
}

/** Kỳ của 1 bước khi Áp mẫu với ngày bắt đầu `start` (khoá chống trùng của việc tạo qua Áp mẫu). */
export function applyPeriodKey(cycle: string | null | undefined, start: Ymd): string {
  if (cycle === "weekly") return isoWeekKey(start);
  if (cycle === "monthly") return start.slice(0, 7);
  return start;
}

/** Mã mẫu của 1 bước cha trong khoá. */
export function stepCode(templateCode: string, stepKey: string): string {
  return `${templateCode}.${stepKey}`;
}

/** Sàn của 1 bước cha: all → 2 sàn đang có; shopee / tiktok → đúng sàn đó; none → cả nhãn (null). */
export function stepPlatforms(platform: string | null | undefined, available: readonly OpsPlatform[] = OPS_PLATFORMS): (OpsPlatform | null)[] {
  if (platform === "all") return [...available];
  if (isOpsPlatform(platform)) return [platform];
  return [null];
}

/**
 * OGS-429 — bước được sinh (tự sinh kỳ, Áp mẫu): bước đang bật VÀ, với mục con, việc cha của nó cũng bật. Bước tắt vẫn nằm trong mẫu (bật lại
 * được trên màn sửa mẫu) nhưng không sinh. Mục con vẫn theo thêm bảng bật tắt nhóm của từng nhãn (planBrandOps).
 */
export function activeSteps<S extends { stepKey: string; parentStepKey: string | null; enabled?: boolean | null }>(steps: readonly S[]): S[] {
  const offParents = new Set(steps.filter((s) => !s.parentStepKey && s.enabled === false).map((s) => s.stepKey));
  return steps.filter((s) => s.enabled !== false && !(s.parentStepKey && offParents.has(s.parentStepKey)));
}

export interface PlanStep {
  id?: string;
  stepKey: string;
  title: string;
  cycle: string | null;
  dueCode: string | null;
  dueOffset: number;
  dueTime: string;
  platform: string | null;
  opsGroup: string | null;
  parentStepKey: string | null;
  order: number;
  description?: string | null;
  /** OGS-429 — false = đã bỏ tick trên màn sửa mẫu (không sinh). Thiếu = bật. */
  enabled?: boolean | null;
}

export interface PlannedItem<S extends PlanStep = PlanStep> {
  parent: S;
  platform: OpsPlatform | null;
  period: string;
  dueDay: Ymd;
  dedupeKey: string;
  /** Mục checklist đang bật (theo nhóm của từng mục) kèm ngày hạn. */
  children: { step: S; dueDay: Ymd }[];
}

/**
 * Kế hoạch sinh hôm nay cho 1 nhãn: mỗi bước cha chu kỳ ngày / tuần / tháng × sàn. Bước có mục con → chỉ giữ mục con có nhóm đang tick
 * ở sàn đó (bước cả nhãn: nhóm tick ở bất kỳ sàn nào); không còn mục nào → không sinh. Bước không có mục con → theo nhóm của chính bước.
 * OGS-429: bước đã tắt trên màn sửa mẫu (và mục con của việc cha đã tắt) không sinh — activeSteps.
 */
export function planBrandOps<S extends PlanStep>(input: {
  brandId: string;
  steps: readonly S[];
  cells: readonly ToggleCell[];
  today: Ymd;
  holidays: HolidaySet;
  templateCode?: string;
}): PlannedItem<S>[] {
  const code = input.templateCode ?? ECOM_OPS_TEMPLATE_CODE;
  const out: PlannedItem<S>[] = [];
  const steps = activeSteps(input.steps);
  const parents = steps.filter((s) => !s.parentStepKey).sort((a, b) => a.order - b.order);
  for (const parent of parents) {
    if (!parent.cycle || !(AUTO_CYCLES as readonly string[]).includes(parent.cycle)) continue;
    const occ = cycleOccurrence(parent.cycle as StepCycle, input.today, input.holidays);
    if (!occ) continue;
    const kids = steps.filter((s) => s.parentStepKey === parent.stepKey).sort((a, b) => a.order - b.order);
    for (const platform of stepPlatforms(parent.platform)) {
      const children = kids
        .filter((k) => isOpsGroup(k.opsGroup) && cellOn(input.cells, platform, k.opsGroup))
        .map((step) => ({ step, dueDay: dueDateForCode(step.dueCode, step.dueOffset, occ.base, input.holidays) }));
      if (kids.length > 0 ? children.length === 0 : !(isOpsGroup(parent.opsGroup) && cellOn(input.cells, platform, parent.opsGroup))) continue;
      out.push({
        parent,
        platform,
        period: occ.period,
        dueDay: dueDateForCode(parent.dueCode, parent.dueOffset, occ.base, input.holidays),
        dedupeKey: dedupeKey({ brandId: input.brandId, platform, code: stepCode(code, parent.stepKey), period: occ.period }),
        children,
      });
    }
  }
  return out;
}

/** Tên việc sinh ra: "<tên bước> · <Sàn>" (bước cả nhãn giữ nguyên tên). */
export function plannedTitle(title: string, platform: OpsPlatform | null, platformLabel: (p: OpsPlatform) => string): string {
  return platform ? `${title} · ${platformLabel(platform)}` : title;
}

/** Nhãn sàn trong tên việc (dữ liệu, không dịch). */
export const PLATFORM_TITLE: Readonly<Record<OpsPlatform, string>> = { shopee: "Shopee", tiktok: "TikTok Shop" };

// ---------- PRJ ----------

// OGS-240: "Đang nghiệm thu" chưa đóng (cùng nhóm "Đang thực hiện") — cố ý KHÔNG có ở đây.
const CLOSED_CONTRACT = new Set(["Đã kết thúc", "Đã thanh lý", "Hủy", "Hoàn thành"]);
const CLOSED_STATUS = new Set(["DONE", "CANCELLED"]);

/** PRJ đã đóng (Status HĐ kết thúc / thanh lý / hủy / hoàn thành, hoặc trạng thái Hoàn thành / Đã huỷ) → không sinh việc vào. */
export function isProjectClosed(p: { status?: string | null; contractStatus?: string | null }): boolean {
  return CLOSED_STATUS.has(p.status ?? "") || CLOSED_CONTRACT.has(p.contractStatus ?? "");
}

/** Gợi ý PRJ: dự án đang chạy mới nhất (theo ngày tạo). */
export function suggestProjectId(projects: readonly { id: string; createdAt: Date | string; status?: string | null; contractStatus?: string | null }[]): string | null {
  const open = projects.filter((p) => !isProjectClosed(p));
  open.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return open[0]?.id ?? null;
}

// ---------- Ai được làm gì ----------

export interface OpsActor {
  isAdmin: boolean;
  isManager: boolean;
  isCeo: boolean;
}

/** Tick bật tắt / chọn PRJ / bấm Sinh kỳ này: Manager của space Clients, Admin (spec mục 8). */
export function canManageOps(a: OpsActor): boolean {
  return a.isAdmin || a.isManager;
}

/** Xem mẫu + lịch sử phiên bản: CEO, Admin. */
export function canViewOpsTemplate(a: OpsActor): boolean {
  return a.isAdmin || a.isCeo;
}

/** Hạn của mục con khi Áp mẫu (D±n theo ngày bắt đầu). */
export function applyDueDay(step: { dueCode: string | null; dueOffset: number; offsetDays?: number }, start: Ymd, holidays: HolidaySet): Ymd {
  if (!step.dueCode) return addDays(start, Math.max(0, Math.trunc(step.offsetDays ?? 0)));
  return dueDateForCode(step.dueCode, step.dueOffset, start, holidays);
}

/** Mã hạn để hiện (màn xem mẫu của CEO): D-n / D+n ghép số ngày → "D-3", "D+2"; không có mã → "—". */
export function dueCodeLabel(code: string | null, offset: number): string {
  if (!code) return "—";
  const n = Math.abs(Math.trunc(offset));
  if (code === "D-n") return n ? `D-${n}` : "D";
  if (code === "D+n") return n ? `D+${n}` : "D";
  if (code === "D" && n) return `D${offset > 0 ? "+" : "-"}${n}`;
  return code;
}
