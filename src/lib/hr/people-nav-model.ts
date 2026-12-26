import type { PermissionKey } from "@/lib/rbac/catalog";
import { hasPermission, type UserGrants } from "@/lib/rbac/permission-model";
import { canViewHrArea } from "@/lib/rbac/project-gate-model";
import { parseV63Role } from "@/lib/rbac/v63-model";

// Khu People = Nhân sự /hr gom 5 tab (OGS-204, V6.3 màn W10) + tab Working File (OGS-302, cuối, chỉ CEO / vai gộp Tài chính & Nhân sự).
// THUẦN — test: people-nav-model.test.ts.
//  - Quyền: người có vai trò V6.3 cần "people.view" (CEO, People) để vào khu — thiếu thì chặn ở trang, action, API (G1: chỉ chặn vai
//    V6.3, người dùng cũ giữ luật cũ hr.view / hr.manage). Hồ sơ của chính mình vẫn mở được (luật v63RouteGate kind "employee").
//  - 5 tab giữ đường dẫn /hr/… (link cũ không gãy): mỗi tab gom các trang con và tô sáng đúng tab cha.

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

// ---------- 5 tab ----------

export const HR_HREF = {
  staff: "/hr/employees",
  org: "/hr/org",
  catalog: "/hr/catalog",
  accounts: "/hr/accounts",
  roles: "/hr/roles",
  reassign: "/hr/reassign",
  salary: "/hr/salary",
  attendance: "/hr/attendance",
  files: "/hr/files",
} as const;

export type HrTabKey = "staff" | "org" | "accounts" | "salary" | "attendance" | "files";
export type HrSubKey = "accounts" | "roles" | "reassign";

/** Cờ quyền của người xem để dựng thanh tab (máy chủ tính — trang con vẫn tự kiểm lại). */
export interface HrNavAccess {
  /** hr.manage: nút phụ "Danh mục" ở tab Sơ đồ tổ chức. */
  canManage: boolean;
  /** roles.view: mục con "Phân quyền theo vai trò". */
  canViewRoles: boolean;
  /** users.view: mục con "Tài khoản" (màn OGS-168). */
  canViewUsers: boolean;
  /** users.reassign: mục con "Hàng chờ phân công lại". */
  canReassign: boolean;
  /** hr.salary: tab "Lịch sử hiệu lực lương". */
  canSalary: boolean;
  /** OGS-302: tab "Working File" — chỉ CEO / vai gộp Tài chính & Nhân sự (working-file-model.ts). Không có = ẩn. */
  canFiles?: boolean;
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
  /** Nút phụ (Danh mục của tab Sơ đồ tổ chức). */
  extra: HrNavLink<"catalog"> | null;
}

function under(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

/** 5 tab theo thứ tự V6.3 — bỏ tab / mục con người xem không có quyền. */
export function hrNavTabs(access: HrNavAccess): HrTab[] {
  const subs: HrNavLink<HrSubKey>[] = [
    ...(access.canViewUsers ? [{ key: "accounts" as const, href: HR_HREF.accounts }] : []),
    ...(access.canViewRoles ? [{ key: "roles" as const, href: HR_HREF.roles }] : []),
    ...(access.canReassign ? [{ key: "reassign" as const, href: HR_HREF.reassign }] : []),
  ];
  const tabs: HrTab[] = [
    { key: "staff", href: HR_HREF.staff, paths: [HR_HREF.staff], subs: [], extra: null },
    {
      key: "org",
      href: HR_HREF.org,
      paths: [HR_HREF.org, HR_HREF.catalog],
      subs: [],
      extra: access.canManage ? { key: "catalog", href: HR_HREF.catalog } : null,
    },
  ];
  if (subs.length > 0) {
    tabs.push({ key: "accounts", href: subs[0].href, paths: [HR_HREF.accounts, HR_HREF.roles, HR_HREF.reassign], subs, extra: null });
  }
  if (access.canSalary) tabs.push({ key: "salary", href: HR_HREF.salary, paths: [HR_HREF.salary], subs: [], extra: null });
  tabs.push({ key: "attendance", href: HR_HREF.attendance, paths: [HR_HREF.attendance], subs: [], extra: null });
  if (access.canFiles === true) tabs.push({ key: "files", href: HR_HREF.files, paths: [HR_HREF.files], subs: [], extra: null });
  return tabs;
}

/** Tab đang mở theo URL (null = trang ngoài 5 tab). */
export function activeHrTab(tabs: readonly HrTab[], pathname: string): HrTabKey | null {
  const path = pathname.split(/[?#]/, 1)[0];
  return tabs.find((t) => t.paths.some((p) => under(path, p)))?.key ?? null;
}

/** Mục con / nút phụ đang mở (null = không). */
export function activeHrSub(links: readonly HrNavLink[], pathname: string): string | null {
  const path = pathname.split(/[?#]/, 1)[0];
  return links.find((l) => under(path, l.href))?.key ?? null;
}
