// Nhãn breadcrumb theo segment đường dẫn (OGS-130) — THUẦN, test: breadcrumb-labels.test.ts kiểm mọi segment tĩnh dưới
// src/app/(dashboard) đều có nhãn ở cả vi và en (không còn segment URL viết hoa kiểu "Hr › Org").

import type { Translate } from "@/i18n/translate";

/** Namespace messages của breadcrumb. */
export const BREADCRUMB_NS = "components.breadcrumb";

/** Tên riêng giữ nguyên ở 2 ngôn ngữ. OGS-234: chỉ còn thương hiệu "Company Hub" — mọi nhãn khác dịch qua ROUTE_LABEL_KEYS. */
// i18n-ignore — tên thương hiệu giữ nguyên
export const FIXED_LABELS: Readonly<Record<string, string>> = {
  "company-hub": "Company Hub",
};

/** Segment → khoá message (namespace BREADCRUMB_NS). */
// i18n-ignore — bảng segment → khoá
export const ROUTE_LABEL_KEYS: Readonly<Record<string, string>> = {
  // OGS-183: Data Hub hiện tên "Hệ thống / System".
  // OGS-234: các mục trước đây giữ tiếng Anh ở 2 ngôn ngữ — nay dịch.
  commerce: "vanHanhThuongMai",
  ads: "quangCaoTraPhi",
  pipeline: "pheuBanHang",
  // Tab Hằng ngày của space (OGS-20).
  daily: "hangNgay",
  // Mục menu V6.3 (OGS-166).
  "commercial-ops": "vanHanhKinhDoanh",
  people: "nhanSuMuc",
  "data-hub": "heThong",
  bugs: "loi",
  "all-work": "tatCaViec",
  // OGS-242: màn việc gọn /my-work/<id> (breadcrumb ẩn ở màn này — nhãn để đủ bộ).
  "my-work": "viecCuaToi",
  "test-cases": "kichBanKiemThu",
  quality: "chatLuong",
  activity: "hoatDong",
  workflow: "quyTrinh",
  users: "nguoiDung",
  products: "dongSanPham",
  notifications: "thongBao",
  profile: "hoSoCaNhan",
  goals: "mucTieu",
  workItems: "yeuCau",
  backlog: "viecChuaXep",
  timeline: "dongThoiGian",
  workload: "khoiLuongViec",
  discovery: "khamPha",
  roadmap: "loTrinh",
  search: "timKiem",
  spec: "dacTa",
  "customer-kanban": "khachHang",
  "customer-import": "nhapKhach",
  "service-categories": "nhomDichVu",
  industries: "nganhHang",
  partners: "doiTac",
  "profile-statuses": "trangThaiHoSo",
  roles: "vaiTro",
  enterprise: "doanhNghiep",
  menu: "menu",
  menus: "menu",
  projects: "duAn",
  "project-import": "nhapDuAn",
  spaces: "spaces",
  chat: "chat",
  item: "viecB",
  tasks: "viec",
  "work-items": "viec",
  sprints: "sprint",
  settings: "caiDat",
  appearance: "giaoDien",
  board: "bang",
  sheets: "bangTinh",
  releases: "banPhatHanh",
  new: "moi",
  send: "gui",
  files: "tep",
  fields: "truong",
  layout: "boCuc",
  "work-types": "loaiViec",
  // OGS-148: space HR & FIN.
  approvals: "pheDuyet",
  recurring: "mauViecDinhKy",
  "pipeline-stages": "giaiDoanBanHang",
  "customer-stages": "stageKhachHang",
  "customer-fields": "truongKhachHang",
  "customer-groups": "nhomKhachHang",
  "lead-sources": "nguonLead",
  customers: "khachHang",
  campaigns: "chienDich",
  "campaign-reasons": "lyDoThatBai",
  dashboard: "bangTongQuan",
  calendar: "lich",
  edit: "sua",
  feedback: "khamPha",
  agents: "agent",
  live: "dieuPhoiAgent",
  training: "daoTao",
  memory: "boNho",
  repos: "khoMa",
  usage: "mucDung",
  "demo-groups": "nhomDemo",
  crm: "khachHangCRM",
  ceo: "tongQuanCeo",
  list: "danhSachB",
  // OGS-215: /ceo/process-templates — xem mẫu vận hành (CEO / Admin).
  "process-templates": "mauQuyTrinh",
  finance: "baoCaoTaiChinh",
  contracts: "hopDong",
  invoices: "hoaDon",
  annexes: "phuLuc",
  hr: "nhanSu",
  employees: "nhanVien",
  org: "soDoToChuc",
  catalog: "danhMuc",
  reassign: "hangChoPhanCongLai",
  // OGS-204: tab People "Tài khoản & quyền" (/hr/accounts) và "Lịch sử hiệu lực lương" (/hr/salary).
  accounts: "taiKhoanVaQuyen",
  // OGS-421: mục con "Tài khoản hệ thống" (/hr/accounts/system).
  system: "taiKhoanHeThong",
  salary: "lichSuHieuLucLuong",
  info: "thongTin",
  templates: "mau",
  market: "thiTruong",
  // OGS-166: trang tạm của menu V6.3.
  overview: "tongQuan",
  home: "trangChu",
  attendance: "chamCongOt",
  "module-map": "banDoModule",
  // OGS-214: Team của tôi (Commercial Manager — menu Account).
  team: "teamCuaToi",
  // OGS-416: tab Công việc của khung People (/hr/work).
  work: "congViecNhanSu",
  // OGS-216: trang Nhãn hàng dưới hồ sơ khách (/spaces/…/customers/<khách>/brands/<nhãn>).
  brands: "nhanHang",
  // OGS-247: màn Áp mẫu việc (/spaces/…/customers/apply-template) — mở từ tab Vận hành thương mại.
  "apply-template": "apMauViec",
  // OGS-374: trang Đã xoá (CEO — menu Account → Cài đặt công ty).
  deleted: "daXoa",
  // OGS-438: trang Nhật ký xoá của Tài chính (/finance/deleted-log — chỉ CEO).
  "deleted-log": "nhatKyXoa",
};

/** Nhãn theo đường dẫn (thắng nhãn theo segment): tab "Phân quyền" của 06 Nhân sự là /hr/roles. */
// i18n-ignore — bảng đường dẫn → khoá
export const PATH_LABEL_KEYS: Readonly<Record<string, string>> = {
  "hr/roles": "phanQuyen",
  // OGS-166: trang tổng quan của từng vai trò V6.3.
  "overview/finance": "trangChuFinance",
  "overview/people": "trangChuPeople",
  // OGS-214: trang Góp ý (/feedback) — khác tab Khám phá của space (/spaces/…/feedback). OGS-231: cùng chữ "Góp ý" với tiêu đề khung.
  feedback: "gopY",
  // Company Hub (OGS-99): /company-hub/<tab>/<id> — cùng chữ với tab của Hub (companyHub.tabs.*). OGS-234: dịch theo ngôn ngữ.
  "company-hub/info": "hubThongTinCongTy",
  "company-hub/templates": "hubMauQuyTrinh",
  "company-hub/training": "hubDaoTaoThamKhao",
  "company-hub/market": "hubBanTinThiTruong",
};

/** Map (không phải object) → segment kiểu "constructor" / "toString" không trúng thuộc tính prototype. */
export function routeLabels(t: Translate): ReadonlyMap<string, string> {
  return new Map<string, string>([
    ...Object.entries(ROUTE_LABEL_KEYS).map(([seg, key]) => [seg, t(key)] as [string, string]),
    ...Object.entries(FIXED_LABELS),
  ]);
}

export function pathLabels(t: Translate): ReadonlyMap<string, string> {
  return new Map(Object.entries(PATH_LABEL_KEYS).map(([path, key]) => [path, t(key)] as [string, string]));
}

/** Segment đã có nhãn (cố định hoặc dịch). */
export function hasRouteLabel(seg: string): boolean {
  return Object.hasOwn(ROUTE_LABEL_KEYS, seg) || Object.hasOwn(FIXED_LABELS, seg);
}

/** Server chỉ nhận id 1–40 ký tự (src/actions/breadcrumb.ts). Segment lạ dài hơn ID_LIKE_LENGTH coi là id. */
const ID_LIKE_LENGTH = 20;

/**
 * Nhãn segment không có trong bảng: mã ngắn có chữ số (vd mã việc "OGS-12") giữ nguyên như dữ liệu; còn lại (id dài, chữ lạ) →
 * nhãn trung tính `fallback` — KHÔNG viết hoa chữ trên URL.
 */
export function unknownSegmentText(seg: string, fallback: string): string {
  return seg.length <= ID_LIKE_LENGTH && /\d/.test(seg) ? seg : fallback;
}
