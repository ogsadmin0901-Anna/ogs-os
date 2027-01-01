import type { PermissionKey } from "@/lib/rbac/catalog";
import { hasPermission, type UserGrants } from "@/lib/rbac/permission-model";
import { canViewHrArea } from "@/lib/rbac/project-gate-model";
import { parseV63Role } from "@/lib/rbac/v63-model";

// Khu People = Nhân sự /hr — OGS-416 (People Studio V1): khung 8 tab, mở rộng từ 5 tab OGS-204 (V6.3 màn W10) + Working File (OGS-302).
// THUẦN — test: people-nav-model.test.ts.
//  - Quyền: người có vai trò V6.3 cần "people.view" (CEO, People) để vào khu — thiếu thì chặn ở trang, action, API (G1: chỉ chặn vai
//    V6.3, người dùng cũ giữ luật cũ hr.view / hr.manage). Hồ sơ của chính mình vẫn mở được (luật v63RouteGate kind "employee").
//  - Tab giữ đường dẫn /hr/… (link cũ không gãy): mỗi tab gom các trang con và tô sáng đúng tab cha.

export const PEOPLE_VIEW_PERMISSION = "people.view" satisfies PermissionKey;

/** Người có vai trò V6.3 mà không có people.view → không vào khu People (danh sách, sơ đồ, quản lý hồ sơ, lương). */
export function peopleAreaBlocked(grants: UserGrants): boolean {
  return parseV63Role(grants.v63Role) !== null && !hasPermission(grants, PEOPLE_VIEW_PERMISSION);
}

/** Vào được khu Nhân sự / People: luật cũ (hr.view / hr.manage / bot) VÀ không bị chặn theo vai V6.3. */
export function canEnterPeopleArea(grants: UserGrants): boolean {
  return canViewHrArea(grants) && !peopleAreaBlocked(grants);
}

/** Quản lý Nhân sự (hr.manage) có hiệu lực — vai V6.3 thiếu people.view thì mất (kể cả khi có role cũ mang hr.manage). */
export function canManageHr(grants: UserGrants): boolean {
  return hasPermission(grants, "hr.manage") && !peopleAreaBlocked(grants);
}

/** Xem lương (hr.salary) có hiệu lực trong khu People — vai V6.3 thiếu people.view thì không. */
export function canSeeSalary(grants: UserGrants): boolean {
  return hasPermission(grants, "hr.salary") && !peopleAreaBlocked(grants);
}

// ---------- 8 tab (OGS-416 — People Studio V1) ----------
// Thứ tự: Tổng quan · Công việc · Nhân viên · Tổ chức · Tài khoản & quyền · Lương & phúc lợi · Chấm công & OT · Working File.
// Giữ đường dẫn /hr/… đang có (link cũ không gãy), thêm /hr/overview (cùng nội dung Trang chủ People) và /hr/work (ô "Đang làm").
// Tab ngoài quyền bị ẩn — RIÊNG tab Lương luôn hiện, thiếu hr.salary thì hiện dạng khoá (máy chủ vẫn chặn ở requireSalaryAccess).

export const HR_HREF = {
  root: "/hr",
  overview: "/hr/overview",
  work: "/hr/work",
  staff: "/hr/employees",
  org: "/hr/org",
  catalog: "/hr/catalog",
  accounts: "/hr/accounts",
  /** OGS-421: mục con "Tài khoản hệ thống" (5 Bot + tài khoản dịch vụ) — đặt dưới /hr/accounts. */
  systemAccounts: "/hr/accounts/system",
  roles: "/hr/roles",
  reassign: "/hr/reassign",
  salary: "/hr/salary",
  attendance: "/hr/attendance",
  files: "/hr/files",
} as const;

export const HR_TAB_ORDER = ["overview", "work", "staff", "org", "accounts", "salary", "attendance", "files"] as const;
export type HrTabKey = (typeof HR_TAB_ORDER)[number];
/** OGS-421: 4 mục con của tab Tài khoản & quyền — Người dùng · Tài khoản hệ thống · Quyền theo vai trò · Hàng chờ phân công lại. */
export type HrSubKey = "accounts" | "system" | "roles" | "reassign";

/** Cờ quyền của người xem để dựng thanh tab (máy chủ tính — trang con vẫn tự kiểm lại). */
export interface HrNavAccess {
  /** hr.manage: nút phụ "Danh mục" ở tab Tổ chức. */
  canManage: boolean;
  /** roles.view: mục con "Phân quyền theo vai trò". */
  canViewRoles: boolean;
  /** users.view: mục con "Người dùng" (màn OGS-168) + "Tài khoản hệ thống" (OGS-421). */
  canViewUsers: boolean;
  /** users.reassign: mục con "Hàng chờ phân công lại". */
  canReassign: boolean;
  /** hr.salary: mở được tab "Lương & phúc lợi" (không có → tab khoá). */
  canSalary: boolean;
  /** OGS-302: tab "Working File" — chỉ CEO / vai gộp Tài chính & Nhân sự (working-file-model.ts). Không có = ẩn. */
  canFiles?: boolean;
  /** OGS-416: tab "Tổng quan" — người mở được Trang chủ People (canOpenPeopleHome). Không có = ẩn. */
  canOverview?: boolean;
}

export interface HrNavLink<K extends string = string> {
  key: K;
  href: string;
}

export interface HrTab extends HrNavLink<HrTabKey> {
  /** Đường dẫn thuộc tab (tô sáng tab cha khi mở link cũ /hr/catalog, /hr/roles, /hr/reassign). */
  paths: readonly string[];
  /** Mục con (hiện khi tab đang mở). */
  subs: readonly HrNavLink<HrSubKey>[];
  /** Nút phụ (Danh mục của tab Tổ chức). */
  extra: HrNavLink<"catalog"> | null;
  /** OGS-416: tab hiện nhưng khoá (chỉ tab Lương khi thiếu hr.salary) — không mở link, không tô sáng. */
  locked?: true;
}

function under(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

const plain = (key: HrTabKey, href: string): HrTab => ({ key, href, paths: [href], subs: [], extra: null });

/** 8 tab theo thứ tự People Studio — bỏ tab / mục con người xem không có quyền; tab Lương thiếu quyền thì khoá. */
export function hrNavTabs(access: HrNavAccess): HrTab[] {
  const subs: HrNavLink<HrSubKey>[] = [
    ...(access.canViewUsers
      ? [
          { key: "accounts" as const, href: HR_HREF.accounts },
          { key: "system" as const, href: HR_HREF.systemAccounts },
        ]
      : []),
    ...(access.canViewRoles ? [{ key: "roles" as const, href: HR_HREF.roles }] : []),
    ...(access.canReassign ? [{ key: "reassign" as const, href: HR_HREF.reassign }] : []),
  ];
  const tabs: HrTab[] = [];
  if (access.canOverview === true) tabs.push(plain("overview", HR_HREF.overview));
  tabs.push(plain("work", HR_HREF.work), plain("staff", HR_HREF.staff), {
    key: "org",
    href: HR_HREF.org,
    paths: [HR_HREF.org, HR_HREF.catalog],
    subs: [],
    extra: access.canManage ? { key: "catalog", href: HR_HREF.catalog } : null,
  });
  if (subs.length > 0) {
    tabs.push({ key: "accounts", href: subs[0].href, paths: [HR_HREF.accounts, HR_HREF.roles, HR_HREF.reassign], subs, extra: null });
  }
  tabs.push(
    access.canSalary
      ? plain("salary", HR_HREF.salary)
      : { key: "salary", href: HR_HREF.salary, paths: [], subs: [], extra: null, locked: true },
  );
  tabs.push(plain("attendance", HR_HREF.attendance));
  if (access.canFiles === true) tabs.push(plain("files", HR_HREF.files));
  return tabs;
}

/**
 * Trang mở khi bấm People / vào /hr (G2): Tổng quan nếu xem được Trang chủ People, không thì Nhân viên. Tab Công việc đứng trước
 * Nhân viên nhưng chỉ là ô "Đang làm" nên không làm trang mặc định.
 */
export function defaultHrHref(access: HrNavAccess): string {
  return access.canOverview === true ? HR_HREF.overview : HR_HREF.staff;
}

/** Tab đang mở theo URL (null = trang ngoài 8 tab). Tab khoá không bao giờ sáng. */
export function activeHrTab(tabs: readonly HrTab[], pathname: string): HrTabKey | null {
  const path = pathname.split(/[?#]/, 1)[0];
  return tabs.find((t) => !t.locked && t.paths.some((p) => under(path, p)))?.key ?? null;
}

/** Mục con / nút phụ đang mở (null = không). Nhiều mục khớp (/hr/accounts và /hr/accounts/system) → mục có đường dẫn dài nhất. */
export function activeHrSub(links: readonly HrNavLink[], pathname: string): string | null {
  const path = pathname.split(/[?#]/, 1)[0];
  const hits = links.filter((l) => under(path, l.href));
  return hits.sort((a, b) => b.href.length - a.href.length)[0]?.key ?? null;
}

// ---------- Tab 7 "Chấm công & OT": màn quản lý ----------
// AC4: "Chấm công của tôi" / "OT của tôi" (mine, my-ot) chỉ ở menu trái (/attendance) — tab 7 chỉ có Báo cáo, Duyệt OT, Cài đặt chấm công.
// Vai được xem từng mục vẫn theo attendanceTabAllowed (v63-frame-model.ts) — cùng luật trang /attendance; API tự kiểm lại (403).

export const HR_ATTENDANCE_TABS = ["report", "ot-approve", "settings"] as const;
export type HrAttendanceTab = (typeof HR_ATTENDANCE_TABS)[number];

/** Mục con của tab 7 người xem được mở (theo thứ tự Báo cáo · Duyệt OT · Cài đặt chấm công). */
export function hrAttendanceTabs(allowed: (tab: HrAttendanceTab) => boolean): HrAttendanceTab[] {
  return HR_ATTENDANCE_TABS.filter(allowed);
}

/**
 * ?tab= của /hr/attendance → mục đang mở. Trống / lạ (kể cả mine, my-ot) → mục đầu tiên được xem. Mục có thật nhưng ngoài quyền →
 * "forbidden" (trang trả màn Không có quyền như /attendance). Không mục nào → null (trang hiện ô "Sắp có").
 */
export function parseHrAttendanceTab(
  raw: string | string[] | undefined | null,
  visible: readonly HrAttendanceTab[],
): HrAttendanceTab | "forbidden" | null {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if ((HR_ATTENDANCE_TABS as readonly string[]).includes(v ?? "")) {
    return visible.includes(v as HrAttendanceTab) ? (v as HrAttendanceTab) : "forbidden";
  }
  return visible[0] ?? null;
}

export const hrAttendanceHref = (tab: HrAttendanceTab) => `${HR_HREF.attendance}?tab=${tab}`;
