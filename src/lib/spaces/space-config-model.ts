// OGS-238: Hệ thống → Không gian — danh sách mọi space để CEO / Admin mở cài đặt + thành viên & vai trò. THUẦN (dùng chung server /
// client) — test: space-config-model.test.ts. Kiểm quyền thật ở @/lib/authz (isSpaceConfigAdmin, assertSpaceConfigAccess…).

import { isHiddenSpaceType } from "@/lib/space-types";

/** Quyền thấy tab Không gian + quản lý cấu hình mọi space = quyền tab Quyền theo vai trò (CEO; Admin có qua bypass). */
export const SPACE_CONFIG_ADMIN_PERMISSION = "modulemap.view" as const;

/** Tab Không gian của trang Hệ thống. */
export const SYSTEM_SPACES_HREF = "/data-hub?tab=spaces";

/** Trang cài đặt của 1 space (mở từ Hệ thống → Không gian). */
export function spaceSettingsHref(spaceId: string): string {
  return `/spaces/${spaceId}/settings`;
}

/**
 * Tên tiếng Việt thống nhất của các space chính theo mã (Anna 24/12: Clients = Khách hàng, Finance = Tài chính, People = Nhân sự).
 * Space khác giữ tên đã đặt.
 */
const VI_NAME_BY_KEY: Readonly<Record<string, string>> = {
  CRM: "Khách hàng",
  FIN: "Tài chính",
  PEP: "Nhân sự",
};

export interface SpaceNameInput {
  key: string;
  name: string;
}

/** Tên hiện trên giao diện VI: theo mã nếu là space chính, không thì tên đã đặt. */
export function spaceViName(space: SpaceNameInput): string {
  return VI_NAME_BY_KEY[space.key.toUpperCase()] ?? space.name;
}

export interface SystemSpaceInput extends SpaceNameInput {
  id: string;
  type: string;
  memberCount: number | null;
}

export interface SystemSpaceRow {
  id: string;
  /** Tên VI (spaceViName). */
  name: string;
  /** Tên đã đặt trong dữ liệu — chỉ có khi khác tên VI (để nhận ra space). */
  storedName: string | null;
  key: string;
  type: string;
  memberCount: number | null;
  href: string;
}

/** Thứ tự cố định của các space chính, rồi các space còn lại theo tên. */
const KEY_ORDER = ["CRM", "FIN", "PEP"];

/**
 * Dòng bảng Hệ thống → Không gian: mọi space có trong dữ liệu (không cố định 4 tên — G3), bỏ loại đã ngừng (DISCOVERY). Thứ tự:
 * Khách hàng · Tài chính · Nhân sự rồi các space khác theo tên.
 */
export function systemSpaceRows(spaces: readonly SystemSpaceInput[]): SystemSpaceRow[] {
  const rank = (key: string) => {
    const i = KEY_ORDER.indexOf(key.toUpperCase());
    return i === -1 ? KEY_ORDER.length : i;
  };
  return spaces
    .filter((s) => !isHiddenSpaceType(s.type))
    .map((s): SystemSpaceRow => {
      const name = spaceViName(s);
      return {
        id: s.id,
        name,
        storedName: name === s.name ? null : s.name,
        key: s.key,
        type: s.type,
        memberCount: s.memberCount,
        href: spaceSettingsHref(s.id),
      };
    })
    .sort((a, b) => rank(a.key) - rank(b.key) || a.name.localeCompare(b.name, "vi"));
}
