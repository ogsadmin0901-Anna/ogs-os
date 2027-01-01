import { v63HasRole, v63RoleParts, type V63BaseRole, type V63Role, type V63RoleInput } from "@/lib/rbac/v63-model";

// Khung V6.3 · 01 (OGS-214) — THUẦN, dùng chung server / client / test (v63-frame-model.test.ts):
//  - Menu Account (ô ở đáy menu trái / avatar thanh trên điện thoại): 7 mục chung + mục thêm theo vai trò V6.3.
//  - Thanh tab các trang nhỏ: Lịch (/calendar — OGS-294: tab "Lịch" của Công việc, chỉ còn Tháng · Tuần), Chấm công & OT (/attendance), Gửi góp ý (/feedback). Tab ẩn theo vai được trang
//    kiểm lại ở máy chủ (mở link trực tiếp → màn Không có quyền).
// Tab của Hệ thống (/data-hub) nằm ở src/lib/data-hub/data-hub-types.ts.

// ---------- Menu Account ----------

export type AccountItemKey =
  | "profile"
  | "appearance"
  | "language"
  | "notifications"
  | "shortcuts"
  | "company-settings"
  | "my-team"
  | "staff-accounts"
  | "help"
  | "logout";

/**
 * 7 mục chung, đúng thứ tự. Mục thêm theo vai trò chèn sau "Phím tắt", trước "Trợ giúp". OGS-373: mở lại mục Ngôn ngữ (nút VI | EN)
 * cạnh Giao diện cho mọi người dùng.
 */
export const ACCOUNT_COMMON: readonly AccountItemKey[] = ["profile", "appearance", "language", "notifications", "shortcuts", "help", "logout"];

/**
 * Mục thêm theo vai trò: CEO = Cài đặt công ty; Commercial Manager = Team của tôi; People = Quản lý tài khoản nhân viên. Vai gộp (OGS-226)
 * = mục của mọi vai đơn bên trong (Tài chính & Nhân sự → Quản lý tài khoản nhân viên).
 */
export const ACCOUNT_ROLE_EXTRA: Readonly<Record<V63BaseRole, readonly AccountItemKey[]>> = {
  ceo: ["company-settings"],
  mgr: ["my-team"],
  staff: [],
  fin: [],
  ppl: ["staff-accounts"],
};

/** Danh sách mục của menu Account. Người chưa có vai V6.3 (null / []) chỉ thấy 7 mục chung. OGS-329: nhiều vai → mục của mọi vai. */
export function accountMenuItems(role: V63RoleInput): AccountItemKey[] {
  const extra = [...new Set(v63RoleParts(role).flatMap((r) => ACCOUNT_ROLE_EXTRA[r]))];
  const at = ACCOUNT_COMMON.indexOf("shortcuts") + 1;
  return [...ACCOUNT_COMMON.slice(0, at), ...extra, ...ACCOUNT_COMMON.slice(at)];
}

/** Đường dẫn trang của mục Account (mục mở rộng tại chỗ — Giao diện, Ngôn ngữ, Thông báo… — không có). */
export const ACCOUNT_HREF = {
  profile: "/profile",
  help: "/feedback",
  myTeam: "/team",
  /** Màn Tài khoản & quyền (OGS-168) ở tab Tài khoản & quyền của People (OGS-204). */
  staffAccounts: "/hr/accounts",
} as const;

/**
 * Link của "Cài đặt công ty" (CEO): Hệ thống · Quyền theo vai trò · Agent Control (trang / tab của /data-hub) · Đã xoá (OGS-374 — Task /
 * Project đã xoá mềm, khôi phục; chỉ CEO V6.3).
 */
export const COMPANY_SETTINGS_LINKS = [
  { key: "system", href: "/data-hub" },
  { key: "roles", href: "/data-hub?tab=roles" },
  { key: "agents", href: "/data-hub?tab=agents" },
  { key: "deleted", href: "/deleted" },
] as const;

/** Thứ tự dòng "Cài đặt thông báo" trong menu Account. approve luôn nhận (khoá); chat = Bình luận và nhắc tên. */
export const ACCOUNT_NOTIFY_ROWS = [
  { key: "assign", locked: false },
  { key: "approve", locked: true },
  { key: "due", locked: false },
  { key: "chat", locked: false },
] as const;

// ---------- Trang Team của tôi ----------

/** Chỉ Commercial Manager mở được /team (trang chỉ xem). */
export function canOpenMyTeam(role: V63RoleInput): boolean {
  return v63HasRole(role, "mgr");
}

// ---------- Lịch (/calendar) ----------

/**
 * Chế độ của tab "Lịch" trong Công việc, đúng thứ tự: Tháng · Tuần (nội dung W14 — OGS-208). OGS-294: bỏ Board (đã có Dự án > Bảng) và
 * Việc (OGS-280 — trùng Việc của tôi).
 */
export const CALENDAR_TABS = ["calendar", "week"] as const;
export type CalendarTabKey = (typeof CALENDAR_TABS)[number];

/** OGS-294: ?view= của 2 tab đã bỏ — link cũ mở tab Lịch, chế độ Tháng (giữ ?date). */
export const REMOVED_CALENDAR_VIEWS = ["board", "items"] as const;

/**
 * Mọi ?view= mở được: Tháng · Tuần + view cũ giữ đường dẫn (tasks = Việc của tôi, team, product, waiting, live). OGS-208: lưới giờ cũ ở
 * ?view=hours, "Công việc tuần" cũ ở ?view=work-week — mở được bằng link, không nằm trên thanh tab.
 */
export const CALENDAR_VIEWS = ["calendar", "week", "hours", "work-week", "team", "tasks", "product", "waiting", "live"] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];

/**
 * ?view= → view. Lạ / trống → calendar (Tháng); "time" (tab cũ đã bỏ — biểu đồ giờ ở Công việc tuần) → work-week; "board" / "items" (bỏ ở
 * OGS-294) → calendar.
 */
export function parseCalendarView(raw: string | string[] | undefined | null): CalendarView {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (v === "time") return "work-week";
  return (CALENDAR_VIEWS as readonly string[]).includes(v ?? "") ? (v as CalendarView) : "calendar";
}

/** OGS-294: view thuộc tab "Lịch" của Công việc (Tháng / Tuần). */
export function isWorkCalendarView(view: CalendarView): view is CalendarTabKey {
  return (CALENDAR_TABS as readonly string[]).includes(view);
}

/** Tab đang sáng; null = view cũ không có tab (Việc của tôi, Toàn đội, lưới giờ, Công việc tuần…) → thanh tab không sáng tab nào. */
export function activeCalendarTab(view: CalendarView): CalendarTabKey | null {
  return (CALENDAR_TABS as readonly string[]).includes(view) ? (view as CalendarTabKey) : null;
}

// ---------- Chấm công & OT (/attendance) ----------

/** OGS-246: "settings" = Cài đặt chấm công (Quy tắc tính công + Ngày nghỉ lễ), ngay sau tab Báo cáo, cùng vai xem Báo cáo. */
export const ATTENDANCE_TABS = ["mine", "my-ot", "ot-approve", "report", "settings"] as const;
export type AttendanceTab = (typeof ATTENDANCE_TABS)[number];

/** Vai thấy tab (null = mọi người đăng nhập, kể cả người chưa có vai V6.3). */
const ATTENDANCE_TAB_ROLES: Readonly<Record<AttendanceTab, readonly V63Role[] | null>> = {
  mine: null,
  "my-ot": ["staff"],
  "ot-approve": ["mgr", "ppl", "ceo"],
  report: ["ceo", "ppl"],
  settings: ["ceo", "ppl"],
};

/** Sự kiện ngoài vai (OGS-423): là quản lý trực tiếp HỢP LỆ của ít nhất 1 người theo hồ sơ (Employee.managerId). */
export interface AttendanceTabFacts {
  directManager?: boolean;
}

/**
 * OGS-423 (D6): quản lý trực tiếp theo hồ sơ thấy Duyệt OT + Báo cáo (chỉ người mình quản lý — API lọc ở máy chủ) dù không giữ vai Quản lý.
 */
export function attendanceTabAllowed(tab: AttendanceTab, role: V63RoleInput, facts: AttendanceTabFacts = {}): boolean {
  const roles = ATTENDANCE_TAB_ROLES[tab];
  if (roles === null || roles.some((r) => v63HasRole(role, r))) return true;
  return !!facts.directManager && (tab === "ot-approve" || tab === "report");
}

export function visibleAttendanceTabs(role: V63RoleInput, facts: AttendanceTabFacts = {}): AttendanceTab[] {
  return ATTENDANCE_TABS.filter((t) => attendanceTabAllowed(t, role, facts));
}

/** ?tab= → tab. Lạ / trống → mine. (Quyền kiểm riêng bằng attendanceTabAllowed.) */
export function parseAttendanceTab(raw: string | string[] | undefined | null): AttendanceTab {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return (ATTENDANCE_TABS as readonly string[]).includes(v ?? "") ? (v as AttendanceTab) : "mine";
}

// ---------- Gửi góp ý (/feedback) ----------

export const FEEDBACK_TABS = ["send", "mine", "inbox", "admin"] as const;
export type FeedbackTab = (typeof FEEDBACK_TABS)[number];

/**
 * Gửi góp ý + Góp ý của tôi: mọi người đăng nhập. Hộp góp ý (OGS-265): chỉ CEO/Admin = vai CEO V6.3 hoặc quyền ADMIN hệ thống
 * (`systemAdmin`). Quản trị: chỉ CEO.
 */
export function feedbackTabAllowed(tab: FeedbackTab, role: V63RoleInput, systemAdmin = false): boolean {
  if (tab === "admin") return v63HasRole(role, "ceo");
  if (tab === "inbox") return systemAdmin || v63HasRole(role, "ceo");
  return true;
}

export function visibleFeedbackTabs(role: V63RoleInput, systemAdmin = false): FeedbackTab[] {
  return FEEDBACK_TABS.filter((t) => feedbackTabAllowed(t, role, systemAdmin));
}

export function parseFeedbackTab(raw: string | string[] | undefined | null): FeedbackTab {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return (FEEDBACK_TABS as readonly string[]).includes(v ?? "") ? (v as FeedbackTab) : "send";
}
