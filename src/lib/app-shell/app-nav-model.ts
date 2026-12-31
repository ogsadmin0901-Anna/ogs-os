import type { Translate } from "@/i18n/translate";
import { hasProjectsSpaceType, isSimpleSpaceType } from "@/lib/space-types";
import { MY_WORK_ITEM_BASE } from "@/lib/my-work-item/my-work-item-model";
import { CLIENTS_SPACE_KEY, GENERAL_SPACE_KEY, spaceFrameOf } from "@/lib/spaces/space-frame-model";
// Khung app theo Mockup V3 (OGS-71): sidebar "Việc của tôi" + 01–09, banner tiêu đề trang, chip chọn space. THUẦN — dùng chung
// server (layout tính link / quyền) + client (sidebar, banner); test: app-nav-model.test.ts.
// Sidebar chính cố định thứ tự (menu theo profile — QMSDEV-14 — không áp dụng ở đây; các trang cũ nằm trong menu người dùng).

/** "Việc của tôi" = tab tasks của /calendar (OGS-56). Trang chủ "/" và đăng nhập xong đều về đây. */
export const MY_WORK_HREF = "/calendar?view=tasks";

/**
 * OGS-294: tab "Lịch" của trang Công việc = /calendar (Tháng; Tuần = ?view=week). Link cũ /calendar, ?view=board|items, /spaces/:id/calendar
 * và đường quay về sau khi kết nối Google đều tới đây.
 */
export const CALENDAR_HREF = "/calendar";

export type AppNavKey =
  | "my-work"
  | "all-work"
  | "crm"
  | "projects"
  | "general"
  | "ceo"
  | "commerce"
  | "finance"
  | "hr"
  | "data-hub"
  | "company-hub"
  | "chat";

/**
 * Điều kiện hiện mục: ceo = được vào CEO Command Center (OGS-337: CEO V6.3 có khoá ceo.radar — trước là quyền "ceo.view"); finance = quyền hệ thống "finance.view" (hoặc "finance.manage") — OGS-69;
 * commerce = "commerce.view" (hoặc "commerce.manage") — OGS-80 / OGS-81;
 * companyHub = "companyHub.view" (hoặc manage), không mở cho tài khoản hệ thống — OGS-34;
 * allWork = Admin hệ thống hoặc quyền "work_items.view_all" (Tất cả việc — OGS-141);
 * projects = quyền "projects.view", hr = quyền "hr.view" hoặc "hr.manage" (OGS-146 — Admin có qua bypass); dataHub (Hệ thống) = chỉ vai
 * V6.3 CEO (OGS-257 — Admin không đi tắt); general = người xem là thành viên space General (OGS-384 — generalSpaceOf).
 */
export type AppNavGate = "ceo" | "finance" | "commerce" | "companyHub" | "allWork" | "projects" | "dataHub" | "hr" | "general";

export interface AppNavItem {
  key: AppNavKey;
  /** "01"…"09"; null = Việc của tôi / Tất cả việc (không đánh số). */
  num: string | null;
  label: string;
  /** Link mặc định; 01 / 02 được layout thay bằng space đầu tiên người xem có (xem spaceEntryHref). */
  href: string;
  /** Dòng nhỏ trên banner: "OGS OS / <group>". */
  group: string;
  gate?: AppNavGate;
  /** Chưa có màn hình: mở trang "Sắp có". */
  comingSoon?: boolean;
}

export const APP_NAV_ITEMS: readonly AppNavItem[] = [
  { key: "my-work", num: null, label: "Công việc", href: MY_WORK_HREF, group: "Cá nhân" },
  // OGS-141: mọi việc của công ty (chỉ xem) — ngay dưới Việc của tôi, chỉ người có quyền "Xem tất cả việc" thấy.
  { key: "all-work", num: null, label: "Tất cả việc", href: "/all-work", group: "Điều hành", gate: "allWork" },
  { key: "crm", num: "01", label: "Khách hàng", href: "/crm", group: "Khách hàng" },
  { key: "projects", num: "02", label: "Dự án & Công việc", href: "/projects", group: "Dự án", gate: "projects" },
  // OGS-384: space General (mã GEN) — ngay sau 02, chỉ thành viên GEN thấy; link do layout thay bằng space GEN (generalSpaceHref). Không
  // đánh số để giữ nguyên 01–09.
  { key: "general", num: null, label: "General", href: "/spaces", group: "General", gate: "general" },
  { key: "ceo", num: "03", label: "Tổng quan CEO", href: "/ceo", group: "Điều hành", gate: "ceo" },
  // OGS-288: nhãn gốc (khi không có bản dịch) cũng tiếng Việt, khớp common.nav.label.commerce.
  { key: "commerce", num: "04", label: "Vận hành thương mại", href: "/commerce", group: "Thương mại", gate: "commerce" },
  { key: "finance", num: "05", label: "Báo cáo & Tài chính", href: "/finance", group: "Tài chính", gate: "finance" },
  // OGS-416: cùng đích với mục People của menu V6.3 — khung People 8 tab (/hr tự chuyển về tab mặc định).
  { key: "hr", num: "06", label: "Nhân sự & Phân quyền", href: "/hr", group: "Nhân sự", gate: "hr" },
  // OGS-183: tên hiện là "Hệ thống" (trước là Data Hub); đường dẫn giữ /data-hub.
  { key: "data-hub", num: "07", label: "Hệ thống", href: "/data-hub", group: "Dữ liệu", gate: "dataHub" },
  { key: "company-hub", num: "08", label: "Company Hub", href: "/company-hub", group: "Công ty", gate: "companyHub" },
  { key: "chat", num: "09", label: "Chat", href: "/chat", group: "Trao đổi" },
];

const BY_KEY = new Map(APP_NAV_ITEMS.map((i) => [i.key, i]));
export function appNavItem(key: AppNavKey): AppNavItem {
  return BY_KEY.get(key)!;
}

/**
 * Nhãn theo ngôn ngữ giao diện (OGS-73): `t` là translator namespace "common.nav" (khoá `label.<key>`, `group.<key>`,
 * `page.<id>`). Không truyền → nhãn tiếng Việt gốc trong bảng trên (test, server không có ngôn ngữ).
 */
export function localizedNavItem<T extends Pick<AppNavItem, "key" | "label" | "group">>(item: T, t?: Translate): T {
  if (!t) return item;
  return { ...item, label: t(`label.${item.key}`), group: t(`group.${item.key}`) };
}

/** Tên hiển thị cho người dùng: chỉ chữ ("Khách hàng"). Số mục (num) chỉ dùng nội bộ, không hiện (OGS-88). */
export function appNavTitle(item: Pick<AppNavItem, "label">): string {
  return item.label;
}

export interface AppNavAccess {
  ceoView: boolean;
  financeView: boolean;
  commerceView: boolean;
  companyHubView: boolean;
  /** OGS-141: Admin hệ thống / quyền "Xem tất cả việc". Không truyền = ẩn. */
  allWorkView?: boolean;
  /** OGS-146: quyền "Xem Dự án & Công việc" (Admin có qua bypass). */
  projectsView: boolean;
  /** OGS-257: người có vai V6.3 CEO (isSystemCeoUser) — Admin / quyền riêng datahub.view không tính. */
  dataHubView: boolean;
  /** OGS-146 (Anna chốt 11/12): quyền "Xem Nhân sự & Phân quyền" hoặc "Quản lý nhân sự" (Admin có qua bypass). */
  hrView: boolean;
  /** OGS-384: người xem là thành viên space General (buildShellNav tính theo danh sách space). Không truyền = ẩn. */
  generalView?: boolean;
}

/**
 * Mục người xem được thấy (ẩn 03 khi không được vào CEO Command Center — OGS-337, 04 khi thiếu commerce.view, 05 khi không phải Finance,
 * 08 khi không có quyền Xem Company Hub, Tất cả việc khi không có quyền "Xem tất cả việc", 02 / 07 khi không có quyền Xem Dự án &
 * Công việc / Xem Data Hub, 06 khi không có quyền Xem Nhân sự — OGS-146).
 */
export function visibleAppNav(access: AppNavAccess): AppNavItem[] {
  const gateOpen: Record<AppNavGate, boolean> = {
    ceo: access.ceoView,
    finance: access.financeView,
    commerce: access.commerceView,
    companyHub: access.companyHubView,
    allWork: access.allWorkView ?? false,
    projects: access.projectsView,
    dataHub: access.dataHubView,
    hr: access.hrView,
    general: access.generalView ?? false,
  };
  return APP_NAV_ITEMS.filter((i) => !i.gate || gateOpen[i.gate]);
}

// ---------- Space của 01 / 02 ----------

export interface ShellSpace {
  id: string;
  name: string;
  type: string;
  /** Mã space (CRM, FIN, PEP…) — OGS-238: mục Khách hàng mở đúng space mã CRM (Clients). */
  key?: string;
  /**
   * OGS-384: người xem là thành viên space này. false = chỉ thấy nhờ quyền Admin hệ thống (getSpaces trả mọi space cho Admin). Không
   * truyền = coi là thành viên (danh sách chỉ gồm space người xem là thành viên).
   */
  member?: boolean;
}

/** OGS-238: mã space Clients — mục Khách hàng mở space này (không có → space CRM đầu tiên như trước). Khai ở space-frame-model.ts. */
export { CLIENTS_SPACE_KEY };

/**
 * OGS-262 (G2): đúng space Clients (mã CLIENTS_SPACE_KEY) mới ghi tên mục "Khách hàng" thay tên space ở thanh trên / breadcrumb. Space
 * loại CRM khác giữ tên riêng (người có ≥ 2 space CRM vẫn biết mình đang ở space nào).
 */
export function isClientsSpace(space: { key?: string | null } | null | undefined): boolean {
  return space?.key?.toUpperCase() === CLIENTS_SPACE_KEY;
}

// ---------- Space General (OGS-384) ----------

/** Space General: mã GEN (không phân biệt hoa thường), loại SIMPLE (mẫu "Đơn giản" — OGS-355). */
export function isGeneralSpace(space: { key?: string | null; type?: string | null } | null | undefined): boolean {
  return !!space && isSimpleSpaceType(space.type) && (space.key ?? "").trim().toUpperCase() === GENERAL_SPACE_KEY;
}

/** Space General người xem là THÀNH VIÊN (Admin hệ thống không là thành viên → không có — Anna: mục "cho thành viên GEN"). */
export function generalSpaceOf(spaces: readonly ShellSpace[]): ShellSpace | undefined {
  return spaces.find((s) => isGeneralSpace(s) && s.member !== false);
}

/** Link mục "General": mở thẳng space GEN (trang gốc = tab Danh sách); null = người xem không là thành viên → ẩn mục. */
export function generalSpaceHref(spaces: readonly ShellSpace[]): string | null {
  const space = generalSpaceOf(spaces);
  return space ? `/spaces/${space.id}` : null;
}

/** Trang danh sách mở khi bấm 01 / 02 hoặc khi đổi space bằng chip. */
const SPACE_ENTRY_SUFFIX: Record<"crm" | "projects", string> = { crm: "/customers", projects: "/projects" };

/**
 * Space của mục 01 / 02, giữ nguyên thứ tự danh sách space hiện có (getSpaces). 01 = space CRM (có Khách hàng); 02 = mọi space có
 * mục Dự án (SCRUM + CRM — OGS-149: dự án khách nằm ở space Clients loại CRM, nên không chỉ lấy SCRUM).
 * OGS-381: 01 chỉ lấy space khung Clients (space FIN / space CRM trung tính không còn trang Khách hàng riêng); 02 bỏ space FIN (việc FIN
 * nằm ở Báo cáo & Tài chính).
 */
export function spacesFor(key: "crm" | "projects", spaces: readonly ShellSpace[]): ShellSpace[] {
  return key === "crm"
    ? spaces.filter((s) => s.type === "CRM" && spaceFrameOf(s) === "clients")
    : spaces.filter((s) => hasProjectsSpaceType(s.type) && spaceFrameOf(s) !== "finance");
}

/**
 * Link của 01 / 02. 01 (OGS-238): space Clients (mã CRM) — không có thì space CRM đầu tiên người xem có. 02 (OGS-149): đúng 1 space có
 * dự án → mở thẳng tab Dự án của space đó; ≥ 2 space → trang chọn space (/projects), không tự mở space đầu tiên. Chưa có space nào →
 * trang trạng thái trống (/crm, /projects).
 */
export function spaceEntryHref(key: "crm" | "projects", spaces: readonly ShellSpace[]): string {
  const list = spacesFor(key, spaces);
  const target =
    key === "projects"
      ? list.length === 1 ? list[0] : undefined
      : (list.find((s) => s.key?.toUpperCase() === CLIENTS_SPACE_KEY) ?? list[0]);
  return target ? spaceSectionHref(key, target.id) : appNavItem(key).href;
}

/** Trang danh sách của mục 01 / 02 trong 1 space (/spaces/<id>/customers | /projects). */
export function spaceSectionHref(key: "crm" | "projects", spaceId: string): string {
  return `/spaces/${spaceId}${SPACE_ENTRY_SUFFIX[key]}`;
}

const SPACE_PATH = /^\/spaces\/([^/]+)(\/[^/]+)?/;
/** Trang chung của khu space, không phải 1 space (danh sách / tạo mới). */
const NOT_A_SPACE_ID = new Set(["new"]);

const SPACE_SETTINGS_PATH = /^\/spaces\/[^/]+\/settings(\/|$)/;

/**
 * OGS-238: trang cài đặt 1 space (/spaces/<id>/settings…) — mở từ Hệ thống → Không gian: thuộc mục Hệ thống, không hiện thanh tab việc
 * của space, không có ô chọn space.
 */
export function isSpaceSettingsPath(pathname: string): boolean {
  return SPACE_SETTINGS_PATH.test(pathname) && spaceIdOfPath(pathname) !== null;
}

const WORK_ITEM_DETAIL_PATH = /^\/spaces\/[^/]+\/work-items\/[^/]+\/?$/;

/**
 * OGS-262: trang chi tiết 1 việc (/spaces/<id>/work-items/<itemId>, không gồm trang con như /spec). Điện thoại: chỉ giữ thanh trên + 1
 * breadcrumb của trang — ẩn tiêu đề lớn (banner) và thanh tab của space để tên trang không lặp.
 */
export function isWorkItemDetailPath(pathname: string): boolean {
  return WORK_ITEM_DETAIL_PATH.test(pathname) && spaceIdOfPath(pathname) !== null;
}

/** Id space trên URL (/spaces/<id>/…); null khi không phải trang trong 1 space. */
export function spaceIdOfPath(pathname: string): string | null {
  const m = SPACE_PATH.exec(pathname);
  if (!m || NOT_A_SPACE_ID.has(m[1])) return null;
  return m[1];
}

/**
 * OGS-381: danh sách space để nhận ra KHUNG trang (banner, breadcrumb, mục sáng, thanh trên điện thoại) = space người xem là thành viên +
 * space Tài chính (mã FIN) khi người xem không là thành viên (vd Admin / CEO mở việc FIN) — để việc FIN luôn nằm trong khung "Báo cáo & Tài
 * chính", không đoán theo đường dẫn. Chỉ dùng cho khung; menu Account vẫn liệt kê đúng space người xem là thành viên.
 */
export function frameSpacesOf(spaces: readonly ShellSpace[], financeSpace: ShellSpace | null | undefined): ShellSpace[] {
  if (!financeSpace || spaces.some((s) => s.id === financeSpace.id)) return [...spaces];
  return [...spaces, financeSpace];
}

/** Space đang mở trên URL, nếu có trong danh sách space của người xem. */
export function spaceOfPath(pathname: string, spaces: readonly ShellSpace[]): ShellSpace | undefined {
  const spaceId = spaceIdOfPath(pathname);
  return spaceId ? spaces.find((s) => s.id === spaceId) : undefined;
}

/**
 * Đổi space bằng chip: giữ cấp danh sách đang xem (/customers, /projects…), bỏ phần chi tiết (bản ghi thuộc space cũ).
 * Trang gốc của space (Backlog) → về trang danh sách mặc định của mục. Đổi sang space KHÁC LOẠI (02: Scrum ↔ CRM — OGS-149) → trang
 * danh sách mặc định (tab đang xem có thể không có ở loại kia).
 */
export function switchSpaceHref(pathname: string, key: "crm" | "projects", spaceId: string, sameType = true): string {
  const m = SPACE_PATH.exec(pathname);
  const section = (sameType ? m?.[2] : undefined) ?? SPACE_ENTRY_SUFFIX[key];
  return `/spaces/${spaceId}${section}`;
}

// ---------- Mục đang mở ----------

/** Trang trong khu CRM khi chưa biết loại space (đường dẫn chỉ có ở space CRM). */
const CRM_SECTIONS = new Set(["customers", "customer-kanban", "pipeline", "campaigns", "sheets"]);

function startsWith(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

/**
 * Mục sidebar đang mở theo URL. Cài đặt space (/spaces/<id>/settings — OGS-238) → Hệ thống. Trang trong 1 space: space CRM → 01 (riêng tab Dự án của space CRM → 02, nơi mục 02 mở tới —
 * OGS-149), space khác → 02 (theo loại space trong danh sách của người xem; không có trong danh sách → đoán theo đường dẫn).
 * Trang không thuộc 01–09 (Goals, Users…) → null. OGS-294: mọi trang /calendar (Việc của tôi, tab Lịch, màn cũ chỉ mở bằng link) → Việc
 * của tôi (Lịch là tab của trang này, không còn mục riêng). `search` giữ cho người gọi.
 */
export function activeAppNavKey(pathname: string, _search: string, spaces: readonly ShellSpace[]): AppNavKey | null {
  if (pathname === "/") return "my-work";
  if (startsWith(pathname, CALENDAR_HREF)) return "my-work";
  // OGS-242: màn việc gọn mở từ Việc của tôi / Lịch / Thông báo → mục Việc của tôi sáng, banner "Việc của tôi".
  if (startsWith(pathname, MY_WORK_ITEM_BASE)) return "my-work";
  if (startsWith(pathname, "/crm")) return "crm";
  if (startsWith(pathname, "/projects")) return "projects";
  // OGS-238: cài đặt space nằm trong Hệ thống → Không gian.
  if (isSpaceSettingsPath(pathname)) return "data-hub";
  const spaceId = spaceIdOfPath(pathname);
  if (spaceId) {
    const space = spaces.find((s) => s.id === spaceId);
    const section = SPACE_PATH.exec(pathname)?.[2]?.slice(1);
    // OGS-381: space FIN → 05 Báo cáo & Tài chính; space CRM trung tính (khác Clients) → khu Dự án & Công việc (tiêu đề là tên space —
    // bannerFor). Chỉ space Clients mới thuộc 01 Khách hàng.
    const frame = spaceFrameOf(space);
    if (frame === "finance") return "finance";
    // OGS-384: space General → mục General (banner "General").
    if (isGeneralSpace(space)) return "general";
    if (frame === "neutral") return "projects";
    if (space?.type) return space.type === "CRM" && section !== "projects" ? "crm" : "projects";
    return section && CRM_SECTIONS.has(section) ? "crm" : "projects";
  }
  if (startsWith(pathname, "/hr")) return "hr";
  for (const item of APP_NAV_ITEMS) {
    if (item.key === "my-work" || item.key === "hr" || item.key === "general") continue;
    if (startsWith(pathname, item.href)) return item.key;
  }
  return null;
}

// ---------- Banner ----------

/** Trang ngoài 01–09 (mở từ menu người dùng): tiêu đề banner theo đường dẫn — khớp dài nhất. */
const OTHER_PAGE_TITLES: readonly (readonly [path: string, title: string, id: string])[] = [
  ["/goals", "Goals", "goals"],
  ["/workflow", "Workflow", "workflow"],
  ["/quality", "Quality", "quality"],
  ["/agents", "Agent Control", "agents"],
  ["/users/agents", "Agent AI", "usersAgents"],
  ["/users", "Users", "users"],
  ["/roles", "Roles", "roles"],
  ["/activity", "Activity", "activity"],
  ["/products", "Product line", "products"],
  ["/notifications", "Thông báo", "notifications"],
  ["/settings", "Cài đặt", "settings"],
  ["/spaces", "Spaces", "spaces"],
  ["/profile", "Hồ sơ cá nhân", "profile"],
  ["/bugs", "Bugs", "bugs"],
  ["/test-cases", "Test Cases", "testCases"],
  ["/feedback", "Góp ý", "feedback"], // OGS-231: 1 tên thống nhất (khung + breadcrumb)
  // OGS-166: trang tạm của menu V6.3 (tên chung — không tên bản ghi).
  ["/overview/home", "Trang chủ", "homeOverview"],
  ["/overview/finance", "Trang chủ Finance", "financeHome"],
  ["/overview/people", "Trang chủ People", "peopleHome"],
  ["/attendance", "Chấm công & OT", "attendance"],
  ["/commercial-ops", "Commercial Operations", "commercialOps"],
  ["/module-map", "Bản đồ module & quyền", "moduleMap"],
  // OGS-214: Team của tôi (Commercial Manager — mở từ menu Account).
  ["/team", "Team của tôi", "myTeam"],
  // OGS-374: Đã xoá (CEO — mở từ menu Account → Cài đặt công ty).
  ["/deleted", "Đã xoá", "deleted"],
];

/** OGS-247: màn tạo mở từ Khách hàng V6.3 — tiêu đề khung là tên màn (mục 01 vẫn sáng). */
const CLIENTS_FORM_TITLES: readonly (readonly [path: RegExp, title: string, id: string])[] = [
  [/^\/spaces\/[^/]+\/customers\/new\/?$/, "Tạo khách hàng", "createClient"],
  [/^\/spaces\/[^/]+\/customers\/brands\/new\/?$/, "Tạo Nhãn hàng", "createBrand"],
  [/^\/spaces\/[^/]+\/customers\/apply-template\/?$/, "Áp mẫu việc", "applyTemplate"],
];

export interface BannerInfo {
  /** Dòng nhỏ phía trên (đã viết hoa ở giao diện): "OGS OS / KHÁCH HÀNG". */
  eyebrow: string;
  /** "Khách hàng" — không kèm số mục. */
  title: string;
  key: AppNavKey | null;
}

export function bannerFor(
  pathname: string,
  search: string,
  spaces: readonly ShellSpace[],
  appName: string,
  t?: Translate,
): BannerInfo {
  const key = activeAppNavKey(pathname, search, spaces);
  // OGS-381: space loại CRM khác Clients / FIN → khung trung tính: tiêu đề là tên space, không mang chữ "Khách hàng" (trừ cài đặt space —
  // thuộc Hệ thống).
  const space = isSpaceSettingsPath(pathname) ? undefined : spaceOfPath(pathname, spaces);
  if (space && spaceFrameOf(space) === "neutral") return { key, eyebrow: `${appName} / ${space.name}`, title: space.name };
  if (key) {
    const item = localizedNavItem(appNavItem(key), t);
    const form = key === "crm" ? CLIENTS_FORM_TITLES.find(([re]) => re.test(pathname)) : undefined;
    const title = form ? (t ? t(`page.${form[2]}`) : form[1]) : appNavTitle(item);
    return { key, eyebrow: `${appName} / ${item.group}`, title };
  }
  let best: (typeof OTHER_PAGE_TITLES)[number] | null = null;
  for (const entry of OTHER_PAGE_TITLES) {
    if (startsWith(pathname, entry[0]) && (!best || entry[0].length > best[0].length)) best = entry;
  }
  const title = best ? (t ? t(`page.${best[2]}`) : best[1]) : appName;
  return { key: null, eyebrow: `${appName} / ${title}`, title };
}
