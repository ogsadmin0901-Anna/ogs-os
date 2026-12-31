import type { PermissionKey } from "@/lib/rbac/catalog";
import type { V63Role } from "@/lib/rbac/v63-model";
import { generalSpaceHref, spaceEntryHref, visibleAppNav, type AppNavAccess, type AppNavKey, type ShellSpace } from "@/lib/app-shell/app-nav-model";
import { v63BottomTabs, v63Menu, type V63NavKey, type V63TabLink } from "@/lib/app-shell/v63-nav-model";
import { mobileTabs } from "@/lib/app-shell/shell-ux-model";

// Dựng menu của khung app ở MÁY CHỦ (OGS-166) — 1 chỗ cho layout (sidebar, thanh dưới, tab Home) và GET /me (web + app).
// Có vai V6.3 (OGS-329: 1 hay nhiều vai — menu gộp) → menu V6.3 (v63-nav-model.ts); không có → model cũ (app-nav-model.ts), giữ nguyên như trước (AC7). THUẦN — test:
// shell-nav-model.test.ts.

export type ShellNavKey = AppNavKey | V63NavKey;

export interface ShellNavItem {
  key: ShellNavKey;
  /** Số mục nội bộ của menu cũ ("01"…); null với menu V6.3. */
  num: string | null;
  label: string;
  /** null = mục hành động (Gửi góp ý). */
  href: string | null;
  /** Menu V6.3: chỉ số nhóm — sidebar kẻ vạch khi đổi nhóm. */
  group?: number;
  action?: "feedback";
  /** Menu V6.3: dòng đầu = trang tổng quan của vai trò. */
  overview?: boolean;
}

/** Mục thanh dưới gửi qua GET /me (web dựng lại trạng thái sáng ở trình duyệt). */
export interface ShellTabLink {
  key: string;
  href: string | null;
}

export interface ShellNavInput {
  /** OGS-329: mọi vai V6.3 đang giữ (vai chính đứng đầu); [] = người dùng cũ (menu cũ). */
  v63Roles: readonly V63Role[];
  /** Quyền thực tế (role cũ + role v63 + quyền riêng; Admin có mọi khoá thường). */
  has: (perm: PermissionKey) => boolean;
  /** OGS-267: được xem Goals (canViewGoalsUser) — mục Mục tiêu của menu V6.3. Không truyền = không. */
  goalsViewer?: boolean;
  /** OGS-267 bổ sung: được xem Products (canViewProductsUser) — mục Sản phẩm của menu V6.3. Không truyền = không. */
  productsViewer?: boolean;
  /** OGS-337: được vào CEO Command Center (canUseCeoRadarUser) — mục Tổng quan CEO của menu V6.3. Không truyền = không. */
  ceoRadarViewer?: boolean;
  /** Cổng của menu cũ — chỉ dùng khi không có v63_role. */
  legacyAccess: AppNavAccess;
  spaces: readonly ShellSpace[];
  /** Nhãn đã dịch: menu cũ theo key cũ (common.nav.label.*), menu V6.3 theo common.v63Nav.label.*. */
  label: (key: ShellNavKey, v63: boolean) => string;
}

export interface ShellNav {
  /** Vai chính (phần tử đầu của v63Roles); null = người dùng cũ. */
  v63Role: V63Role | null;
  /** OGS-329: mọi vai đang giữ — menu / thanh dưới / menu Account là gộp của các vai này. */
  v63Roles: V63Role[];
  navItems: ShellNavItem[];
  /** Thanh dưới V6.3 (null = người dùng cũ: thanh dưới cũ tính ở trình duyệt theo navItems). */
  v63Tabs: V63TabLink[] | null;
}

export function buildShellNav(input: ShellNavInput): ShellNav {
  const { has, spaces, label } = input;
  const v63Roles = [...input.v63Roles];
  const v63Role = v63Roles[0] ?? null;
  // OGS-384: mục General mở thẳng space GEN người xem là thành viên; không là thành viên → null (ẩn mục ở cả 2 menu).
  const general = generalSpaceHref(spaces);
  if (!v63Role) {
    const navItems = visibleAppNav({ ...input.legacyAccess, generalView: general !== null }).map((i) => ({
      key: i.key,
      num: i.num,
      label: label(i.key, false),
      // 01 mở thẳng space CRM đầu tiên người xem có; 02 (OGS-149) mở thẳng khi chỉ có 1 space có dự án, ≥ 2 → trang chọn space.
      href: i.key === "crm" || i.key === "projects" ? spaceEntryHref(i.key, spaces) : i.key === "general" && general ? general : i.href,
    }));
    return { v63Role: null, v63Roles: [], navItems, v63Tabs: null };
  }
  const clients = spaceEntryHref("crm", spaces);
  const navItems = v63Menu(v63Roles, has, { clients, ...(general && { general }) }, {
    goalsViewer: input.goalsViewer === true,
    productsViewer: input.productsViewer === true,
    ceoRadarViewer: input.ceoRadarViewer === true,
  }).map((i) => ({
    key: i.key,
    num: null,
    label: label(i.key, true),
    href: i.href,
    group: i.group,
    ...(i.action && { action: i.action }),
    overview: i.overview,
  }));
  const v63Tabs = v63BottomTabs(v63Roles, has, { projects: spaceEntryHref("projects", spaces), clients });
  return { v63Role, v63Roles, navItems, v63Tabs };
}

/** Thanh dưới để trả qua GET /me: V6.3 → đúng 5 mục của vai trò; người dùng cũ → 5 mục cũ (mobileTabs). */
export function shellBottomTabs(nav: ShellNav): ShellTabLink[] {
  if (nav.v63Tabs) return nav.v63Tabs.map((t) => ({ key: t.key, href: t.href }));
  // Không có v63_role → navItems là menu cũ (key AppNavKey, luôn có link).
  const legacy = nav.navItems.flatMap((i) => (i.href ? [{ key: i.key as AppNavKey, href: i.href }] : []));
  return mobileTabs(legacy, null, "", false).map((t) => ({ key: t.key, href: t.href }));
}
