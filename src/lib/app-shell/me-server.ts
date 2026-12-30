import "server-only";
import { getTranslations } from "next-intl/server";
import { normalizeLocale } from "@/i18n/locale";
import { db } from "@/lib/db";
import { getSpaces } from "@/actions/spaces";
import { isHiddenSpaceType } from "@/lib/space-types";
import { loadShellNav } from "@/lib/app-shell/shell-nav-server";
import { shellBottomTabs } from "@/lib/app-shell/shell-nav-model";
import type { PermissionKey } from "@/lib/rbac/catalog";
import type { V63Role } from "@/lib/rbac/v63-model";

// Dữ liệu GET /me (OGS-166) — dùng chung cho /api/v1/me (web, phiên cookie) và /api/mobile/v1/me (Ogs OS App, token). Menu + thanh dưới
// dựng bằng CÙNG hàm với layout web (loadShellNav) nên luôn khớp màn hình. Gọi trong ngữ cảnh đã xác thực (requireAuth dùng được).

export interface MeMenuItem {
  key: string;
  label: string;
  /** null = mục hành động (Gửi góp ý). */
  href: string | null;
  group: number | null;
  action: "feedback" | null;
  /** Dòng đầu tab Home = trang tổng quan của vai trò. */
  overview: boolean;
}

export interface MePayload {
  user: {
    id: string;
    name: string;
    username: string;
    avatarUrl: string | null;
    /** Phòng ban chính (hồ sơ nhân viên → HrDepartment). */
    departmentId: string | null;
    teamId: string | null;
    title: string | null;
    /** Trạng thái nhân viên (hồ sơ nhân sự); null = chưa có hồ sơ. */
    employmentStatus: string | null;
    /** active | locked (OGS-168 sẽ thay bằng cột riêng). */
    accountStatus: "active" | "locked";
    lang: string;
  };
  /** Vai trò V6.3 (ceo | mgr | staff | fin | ppl); null = người dùng cũ (menu cũ). */
  role: V63Role | null;
  /** OGS-329: mọi vai V6.3 đang giữ (phần tử đầu = role — vai chính); [] = người dùng cũ. Menu / quyền là gộp mọi vai. */
  roles: V63Role[];
  permissions: PermissionKey[];
  menu: MeMenuItem[];
  bottomTabs: { key: string; label: string; href: string | null }[];
}

export async function loadMe(userId: string): Promise<MePayload | null> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      username: true,
      avatarUrl: true,
      jobTitle: true,
      locked: true,
      locale: true,
      teamId: true,
      employee: { select: { departmentId: true, status: true } },
    },
  });
  if (!user) return null;
  // OGS-373: cùng ngôn ngữ đã lưu trong hồ sơ như giao diện web (giá trị lạ → VI).
  const locale = normalizeLocale(user.locale);
  const spaces = (await getSpaces().catch(() => []))
    .filter((s) => !isHiddenSpaceType(s.type))
    // OGS-384: `member` — mục General chỉ cho thành viên space GEN (Admin hệ thống thấy mọi space qua getSpaces).
    .map((s) => ({ id: s.id, name: s.name, type: s.type, key: s.key, member: s.members.some((m) => m.userId === user.id) }));
  const [nav, tTabs] = await Promise.all([
    loadShellNav(user.id, spaces, locale),
    getTranslations({ locale, namespace: "components.os.mobileTabBar.tabs" }),
  ]);
  return {
    user: {
      id: user.id,
      name: user.name,
      username: user.username,
      avatarUrl: user.avatarUrl,
      departmentId: user.employee?.departmentId ?? null,
      teamId: user.teamId,
      title: user.jobTitle,
      employmentStatus: user.employee?.status ?? null,
      accountStatus: user.locked ? "locked" : "active",
      lang: locale,
    },
    role: nav.v63Role,
    // OGS-329: mọi vai đang giữ (vai chính đứng đầu = role); menu / thanh dưới đã gộp quyền mọi vai.
    roles: nav.v63Roles,
    permissions: nav.permissions,
    menu: nav.navItems.map((i) => ({
      key: i.key,
      label: i.label,
      href: i.href,
      group: i.group ?? null,
      action: i.action ?? null,
      overview: i.overview ?? false,
    })),
    bottomTabs: shellBottomTabs(nav).map((t) => ({ key: t.key, label: tTabs(t.key), href: t.href })),
  };
}
