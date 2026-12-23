// Logic thuần của 2 bố cục điện thoại / máy tính (OGS-74 / UX-05): thanh đáy 5 mục, phím tắt, sidebar thu gọn, panel chi tiết
// kéo đổi độ rộng, sắp xếp / ẩn cột bảng. Giao diện: src/components/os/* — test: shell-ux-model.test.ts.

import { CALENDAR_HREF, MY_WORK_HREF, isCalendarPage, spaceIdOfPath, type AppNavKey } from "@/lib/app-shell/app-nav-model";

// ---------- Thanh đáy điện thoại ----------

export type MobileTabKey = "home" | "my-work" | "projects" | "calendar" | "crm" | "notifications";

export interface MobileTab {
  key: MobileTabKey;
  label: string;
  /** null = nút (mục "Trang chủ" mở menu chính). */
  href: string | null;
  active: boolean;
}

/** Trang danh sách / hồ sơ khách của 1 space (/spaces/<id>/customers…) — chỉ những trang này làm sáng mục "Khách hàng". */
const CUSTOMER_PAGE = /^\/spaces\/[^/]+\/customers(\/|$)/;

/**
 * 5 mục (OGS-113): Trang chủ · Việc của tôi · Dự án · Khách hàng · Thông báo. "Trang chủ" (thay "Thêm") là nút mở menu chính, sáng khi
 * menu đang mở hoặc trang đang mở không thuộc 4 mục kia. Khách hàng / Dự án dùng link đã chốt của sidebar (space đầu tiên); người
 * không thấy mục đó trên sidebar thì thanh đáy cũng không có.
 * Khách hàng luôn mở DANH SÁCH khách (không mở Pipeline): đang ở 1 space CRM → danh sách khách của chính space đó; chỉ sáng ở trang
 * danh sách / hồ sơ khách (Pipeline, Bảng… của space CRM không làm sáng — trước đây sáng cả ở Pipeline nên trông như "tab Khách hàng
 * mở kanban").
 * OGS-146: người không thấy "Dự án & Công việc" (thiếu quyền Xem Dự án) có mục "Lịch" (lịch cá nhân: việc có hạn + họp) ở chỗ "Dự án":
 * Trang chủ · Việc của tôi · Lịch · Khách hàng · Thông báo. `search` = query hiện tại (Lịch và Việc của tôi cùng đường dẫn /calendar).
 */
export function mobileTabs(
  navItems: readonly { key: AppNavKey; href: string }[],
  activeKey: AppNavKey | null,
  pathname: string,
  menuOpen = false,
  search = "",
): MobileTab[] {
  const href = (key: AppNavKey) => navItems.find((i) => i.key === key)?.href ?? null;
  const onNotifications = pathname === "/notifications" || pathname.startsWith("/notifications/");
  const tabs: MobileTab[] = [];
  tabs.push({ key: "my-work", label: "Việc của tôi", href: href("my-work") ?? MY_WORK_HREF, active: !menuOpen && activeKey === "my-work" });
  const projects = href("projects");
  if (projects) tabs.push({ key: "projects", label: "Dự án", href: projects, active: !menuOpen && activeKey === "projects" });
  else tabs.push({ key: "calendar", label: "Lịch", href: CALENDAR_HREF, active: !menuOpen && isCalendarPage(pathname, search) });
  const crm = href("crm");
  if (crm) {
    const spaceId = activeKey === "crm" ? spaceIdOfPath(pathname) : null;
    const onCustomers = activeKey === "crm" && (CUSTOMER_PAGE.test(pathname) || pathname === "/crm" || pathname.startsWith("/crm/"));
    tabs.push({ key: "crm", label: "Khách hàng", href: spaceId ? `/spaces/${spaceId}/customers` : crm, active: !menuOpen && onCustomers });
  }
  tabs.push({ key: "notifications", label: "Thông báo", href: "/notifications", active: !menuOpen && onNotifications });
  const someActive = tabs.some((t) => t.active);
  return [{ key: "home", label: "Trang chủ", href: null, active: menuOpen || !someActive }, ...tabs];
}

// ---------- Phím tắt ----------

export type ShortcutAction = "search" | "quick-create" | "help";

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/** Bảng phím tắt (phím "?") — cùng thứ tự hiển thị. Chữ: messages components.os.keyboardShortcuts.help.<labelKey> (OGS-73). */
export const SHORTCUT_HELP: readonly { keys: readonly string[]; labelKey: string }[] = [
  { keys: ["/"], labelKey: "search" },
  { keys: ["Ctrl", "K"], labelKey: "searchCtrlK" },
  { keys: ["C"], labelKey: "quickCreate" },
  { keys: ["↑", "↓"], labelKey: "rowPrevNext" },
  { keys: ["Enter"], labelKey: "openRow" },
  { keys: ["Esc"], labelKey: "close" },
  { keys: ["?"], labelKey: "help" },
];

export type AccountShortcutKey = "search" | "quickCreate" | "help" | "close";

/**
 * Mục "Phím tắt" của menu Account (OGS-224): 4 dòng Tìm kiếm (Ctrl K hoặc /) · Tạo nhanh (C) · Bảng phím tắt (?) · Đóng (Esc). Phím
 * lấy từ SHORTCUT_HELP (cùng nguồn với bảng phím "?") — không chép riêng. `combos` = các tổ hợp tương đương (hiện "hoặc" ở giữa).
 * Chữ: messages components.accountMenu.phim.<key>.
 */
const ACCOUNT_SHORTCUT_GROUPS: readonly { key: AccountShortcutKey; helpKeys: readonly string[] }[] = [
  { key: "search", helpKeys: ["searchCtrlK", "search"] },
  { key: "quickCreate", helpKeys: ["quickCreate"] },
  { key: "help", helpKeys: ["help"] },
  { key: "close", helpKeys: ["close"] },
];

export const ACCOUNT_MENU_SHORTCUTS: readonly { key: AccountShortcutKey; combos: readonly (readonly string[])[] }[] = ACCOUNT_SHORTCUT_GROUPS.map(
  (g) => ({ key: g.key, combos: g.helpKeys.flatMap((k) => SHORTCUT_HELP.filter((h) => h.labelKey === k).map((h) => h.keys)) }),
);

/** Phím tắt toàn app. `typing` = con trỏ đang ở ô nhập → không bắt phím nào (kể cả Ctrl K — ô soạn thảo dùng để chèn link). */
export function shortcutAction(e: KeyLike, typing: boolean): ShortcutAction | null {
  if (typing) return null;
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") return "search";
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  if (e.key === "/") return "search";
  if (e.key === "?") return "help";
  if (e.key === "c" || e.key === "C") return "quick-create";
  return null;
}

const TEXT_INPUT_TYPES = new Set(["text", "search", "email", "number", "password", "tel", "url", "date", "datetime-local", "month", "time", "week"]);

/** Phần tử đang nhận phím có phải ô nhập chữ (input chữ, textarea, select, ô soạn thảo, combobox)? */
export function isTypingTarget(el: { tagName?: string; type?: string; isContentEditable?: boolean; getAttribute?: (n: string) => string | null } | null): boolean {
  if (!el || !el.tagName) return false;
  const tag = el.tagName.toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") return TEXT_INPUT_TYPES.has((el.type ?? "text").toLowerCase());
  if (el.isContentEditable) return true;
  const role = el.getAttribute?.("role");
  return role === "textbox" || role === "combobox" || role === "searchbox";
}

/** ↑ / ↓ trong bảng: chưa chọn dòng nào → ↓ chọn dòng đầu, ↑ chọn dòng cuối; không vòng lại ở 2 đầu. */
export function nextRowIndex(current: number, delta: 1 | -1, length: number): number {
  if (length <= 0) return -1;
  if (current < 0 || current >= length) return delta === 1 ? 0 : length - 1;
  return Math.min(length - 1, Math.max(0, current + delta));
}

// ---------- Sidebar thu gọn ----------

export const SIDEBAR_COLLAPSED_KEY = "ogs.sidebar.collapsed";

export function parseSidebarCollapsed(raw: string | null): boolean {
  return raw === "1";
}

// ---------- Panel chi tiết 2 cột ----------

/** Chỗ gắn panel 2 cột — layout dashboard đặt ngay bên phải <main> (src/app/(dashboard)/layout.tsx); SidePanel dockKey portal vào đây. */
export const DETAIL_SLOT_ID = "app-detail-slot";

/** Sự kiện "kéo xuống để làm mới" (điện thoại) — màn tự tải dữ liệu ở trình duyệt (Việc của tôi…) nghe để tải lại. */
export const PULL_REFRESH_EVENT = "ogs:pull-refresh";
/** Kéo quá chừng này (px, đã giảm lực) thì thả tay là làm mới. */
export const PULL_REFRESH_THRESHOLD = 64;

/** Khoảng kéo hiển thị: kéo càng xa càng nặng tay, tối đa 96px. */
export function pullDistance(dy: number): number {
  if (dy <= 0) return 0;
  return Math.min(96, Math.round(dy * 0.5));
}

export const PANEL_MIN_WIDTH = 360;
export const PANEL_DEFAULT_WIDTH = 480;
/** Bảng bên trái luôn còn ít nhất chừng này (px). */
export const PANEL_LIST_MIN_WIDTH = 420;

/** Độ rộng panel hợp lệ theo bề ngang vùng chứa (kéo / đọc từ localStorage). */
export function clampPanelWidth(width: number, containerWidth: number): number {
  const max = Math.max(PANEL_MIN_WIDTH, Math.min(900, containerWidth - PANEL_LIST_MIN_WIDTH));
  const w = Number.isFinite(width) ? width : PANEL_DEFAULT_WIDTH;
  return Math.round(Math.min(max, Math.max(PANEL_MIN_WIDTH, w)));
}

export function parsePanelWidth(raw: string | null): number {
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n > 0 ? n : PANEL_DEFAULT_WIDTH;
}

// ---------- Nút nổi Gửi phản hồi (máy tính ≥ 768px — OGS-96) ----------

/** Nút tròn cách mép phải / dưới màn hình (px) — khớp `bottom-6 right-6` cũ. */
export const FAB_EDGE = 24;
/** Đường kính nút (h-12). Toast đặt trên nút: --os-toast-bottom (globals.css) = FAB_EDGE + FAB_SIZE + 16px. */
export const FAB_SIZE = 48;
/** Thuộc tính đánh dấu ngăn / panel sát mép phải mà nút nổi phải né (panel chi tiết ghim, ngăn chi tiết feedback…). */
export const FAB_AVOID_ATTR = "data-fab-avoid";

/**
 * Khoảng cách mép phải của nút nổi: không có ngăn nào sát mép phải đang mở → 24px như cũ; có → dời sang trái, ra ngoài mép ngăn
 * rộng nhất (cách 24px). Ngăn ẩn (rộng 0) bỏ qua.
 */
export function feedbackFabRight(avoidWidths: readonly number[]): number {
  const widest = avoidWidths.reduce((max, w) => (Number.isFinite(w) && w > max ? w : max), 0);
  return Math.round(widest) + FAB_EDGE;
}

// ---------- Bảng: sắp xếp, cột hiển thị ----------

export type SortDir = "asc" | "desc";
export type SortValue = string | number | Date | null | undefined;

/** Bấm tiêu đề cột: chưa sắp → tăng dần → giảm dần → bỏ sắp xếp (về thứ tự gốc). */
export function nextSort(current: { key: string; dir: SortDir } | null, key: string): { key: string; dir: SortDir } | null {
  if (!current || current.key !== key) return { key, dir: "asc" };
  if (current.dir === "asc") return { key, dir: "desc" };
  return null;
}

const collator = new Intl.Collator("vi", { numeric: true, sensitivity: "base" });

function compareValues(a: SortValue, b: SortValue): number {
  const av = a instanceof Date ? a.getTime() : a;
  const bv = b instanceof Date ? b.getTime() : b;
  if (typeof av === "number" && typeof bv === "number") return av - bv;
  return collator.compare(String(av), String(bv));
}

/** Sắp xếp ổn định (dòng bằng nhau giữ thứ tự gốc); ô trống luôn nằm cuối dù tăng hay giảm. */
export function sortRows<T>(rows: readonly T[], value: (row: T) => SortValue, dir: SortDir): T[] {
  const sign = dir === "asc" ? 1 : -1;
  return rows
    .map((row, i) => ({ row, i, v: value(row) }))
    .sort((a, b) => {
      const ae = a.v === null || a.v === undefined || a.v === "";
      const be = b.v === null || b.v === undefined || b.v === "";
      if (ae || be) return ae && be ? a.i - b.i : ae ? 1 : -1;
      return compareValues(a.v, b.v) * sign || a.i - b.i;
    })
    .map((x) => x.row);
}

export const tableColumnsKey = (tableId: string) => `ogs.table.${tableId}.hidden`;

/** Cột đang ẩn đã lưu: bỏ khoá lạ / cột không cho ẩn; không lưu → cột mặc định ẩn. */
export function parseHiddenColumns(raw: string | null, hideable: readonly string[], defaultHidden: readonly string[]): string[] {
  if (raw === null) return defaultHidden.filter((k) => hideable.includes(k));
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return defaultHidden.filter((k) => hideable.includes(k));
    return parsed.filter((k): k is string => typeof k === "string" && hideable.includes(k));
  } catch {
    return defaultHidden.filter((k) => hideable.includes(k));
  }
}

// ---------- Chiều rộng vùng nội dung ----------

/**
 * Trang bảng / bảng kanban / lịch nhiều cột: bỏ giới hạn rộng 1160px của vùng nội dung (theme tối giản — OGS-183) để bảng bung hết
 * màn hình. Các trang còn lại rộng tối đa 1160px (--os-content-max).
 */
const WIDE_SPACE_TAB = /^\/spaces\/[^/]+\/(feedback|board|timeline|roadmap|sheets|customer-kanban|pipeline|workload|sprints|bugs|test-cases|customers)\/?$/;
const WIDE_PAGE = /^\/(all-work|calendar|attendance)\/?$/;

export function isWideContentPath(pathname: string): boolean {
  return WIDE_SPACE_TAB.test(pathname) || WIDE_PAGE.test(pathname);
}
