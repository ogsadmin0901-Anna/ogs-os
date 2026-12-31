import "server-only";
import { getTranslations } from "next-intl/server";
import { getUserGrants } from "@/lib/rbac/can";
import { hasPermission, permissionKeysOf } from "@/lib/rbac/permission-model";
import { blockedSpaceTypesOf, HR_VIEW_PERMISSION } from "@/lib/rbac/project-gate-model";
import { isSystemCeoUser } from "@/lib/data-hub/data-hub-access";
import { canViewGoalsUser } from "@/lib/goal-access";
import { isGoalPermissionKey } from "@/lib/goal-ceo-model";
import { canViewProductsUser } from "@/lib/products-access";
import { isProductPermissionKey } from "@/lib/products-ceo-model";
import { canUseCeoRadarUser } from "@/lib/ceo/ceo-access-server";
import { parseV63Roles } from "@/lib/rbac/v63-model";
import type { PermissionKey } from "@/lib/rbac/catalog";
import { hubViewerOf } from "@/lib/company-hub/hub-access";
import type { ShellSpace } from "@/lib/app-shell/app-nav-model";
import { buildShellNav, type ShellNav } from "@/lib/app-shell/shell-nav-model";

// Menu của khung app cho 1 người (OGS-166) — layout dashboard (sidebar, thanh dưới, tab Home) và GET /me (web + app) dùng CHUNG hàm này
// nên menu trên web và API luôn khớp. Quyền thực tế đọc 1 lần / request (getUserGrants cache).

export interface LoadedShellNav extends ShellNav {
  /** Khoá quyền thực tế theo thứ tự catalog (Admin: mọi khoá thường). */
  permissions: PermissionKey[];
  isAdmin: boolean;
  /** OGS-267: được xem Goals (CEO có goals.view) — mục Goals của menu cũ (layout) và menu V6.3. */
  goalsViewer: boolean;
  /** OGS-267 bổ sung: được xem Products (CEO có products.view) — mục Product line của menu cũ (layout) và menu V6.3. */
  productsViewer: boolean;
  /** OGS-337: được vào CEO Command Center (CEO V6.3 có khoá ceo.radar) — mục Tổng quan CEO của menu cũ / menu V6.3 / menu người dùng. */
  ceoRadarViewer: boolean;
}

/** `locale` = ngôn ngữ nhãn (GET /me của app không có cookie → truyền User.locale); bỏ trống = ngôn ngữ của request. */
export async function loadShellNav(userId: string, spaces: readonly ShellSpace[], locale?: string): Promise<LoadedShellNav> {
  const [grants, hubViewer, systemCeo, goalsViewer, productsViewer, ceoRadarViewer, tNav, tV63] = await Promise.all([
    getUserGrants(userId),
    hubViewerOf(userId),
    isSystemCeoUser(userId),
    canViewGoalsUser(userId),
    canViewProductsUser(userId),
    canUseCeoRadarUser(userId),
    locale ? getTranslations({ locale, namespace: "common.nav" }) : getTranslations("common.nav"),
    locale ? getTranslations({ locale, namespace: "common.v63Nav" }) : getTranslations("common.v63Nav"),
  ]);
  // OGS-267: không được xem Goals → bỏ mọi khoá goals.* khỏi danh sách quyền gửi xuống giao diện / GET /me (không còn nút / mục Goals nào).
  // OGS-267 bổ sung: tương tự, không được xem Products → bỏ mọi khoá products.*.
  const permissions = permissionKeysOf(grants)
    .filter((k) => goalsViewer || !isGoalPermissionKey(k))
    .filter((k) => productsViewer || !isProductPermissionKey(k));
  const permKeys = new Set<string>(permissions);
  const nav = buildShellNav({
    v63Roles: parseV63Roles(grants.v63Roles ?? []),
    has: (perm) => hasPermission(grants, perm),
    goalsViewer,
    productsViewer,
    ceoRadarViewer,
    // Menu cũ (giữ nguyên luật cổng của layout trước OGS-166).
    legacyAccess: {
      // 03 Tổng quan CEO: OGS-337 cùng luật trang /ceo (CEO V6.3 có khoá ceo.radar — trước là "ceo.view"); 05 Báo cáo & Tài chính:
      // finance.view / finance.manage (OGS-69); 04 Commerce: commerce.view / manage.
      ceoView: ceoRadarViewer,
      financeView: permKeys.has("finance.view") || permKeys.has("finance.manage"),
      commerceView: permKeys.has("commerce.view") || permKeys.has("commerce.manage"),
      // 08 Company Hub theo "companyHub.view" (OGS-34) — tài khoản hệ thống (bot / duyệt app) không thấy.
      companyHubView: hubViewer.canView,
      // OGS-141: "Tất cả việc" — Admin hệ thống hoặc quyền "Xem tất cả việc".
      allWorkView: permKeys.has("work_items.view_all"),
      // OGS-146: 02 Dự án & Công việc / 06 Nhân sự theo quyền (bot không bị chặn Dự án — canViewProjectArea).
      projectsView: blockedSpaceTypesOf(grants).length === 0,
      // OGS-257: 07 Hệ thống chỉ CEO V6.3 (Admin / quyền riêng datahub.view không còn thấy) — cùng luật chặn trang.
      dataHubView: systemCeo,
      hrView: permKeys.has(HR_VIEW_PERMISSION) || permKeys.has("hr.manage"),
    },
    spaces,
    label: (key, v63) => (v63 ? tV63(`label.${key}`) : tNav(`label.${key}`)),
  });
  return { ...nav, permissions, isAdmin: grants.isAdmin, goalsViewer, productsViewer, ceoRadarViewer };
}
