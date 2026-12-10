// Trang Cài đặt (/settings, OGS-18): các tab cài đặt chung của web. Logic thuần — test ở settings-tabs-model.test.ts.
// Thêm cài đặt mới: thêm 1 dòng vào SETTINGS_TABS + quyền trong SettingsAccess + phần thân trong src/app/(dashboard)/settings/page.tsx.

export type SettingsTabKey = "menu" | "appearance" | "projects";

export interface SettingsAccess {
  /** Quyền "Cấu hình Left Menu" (menus.manage). */
  canManageMenus: boolean;
  /** Admin hệ thống (enum ADMIN / role isAdmin). */
  isAdmin: boolean;
}

/** Tên tab hiển thị lấy theo ngôn ngữ ở SettingsTabBar (messages: components.settings.settingsTabBar.tabs.<key>), không viết ở đây. */
export interface SettingsTabDef {
  key: SettingsTabKey;
  allowed: (a: SettingsAccess) => boolean;
}

/** Thứ tự = thứ tự trên thanh tab; tab đầu được phép là tab mặc định. */
export const SETTINGS_TABS: readonly SettingsTabDef[] = [
  { key: "menu", allowed: (a) => a.canManageMenus },
  { key: "appearance", allowed: (a) => a.isAdmin },
  // OGS-66: Space Finance (nơi tạo việc nghiệm thu mốc dự án).
  { key: "projects", allowed: (a) => a.isAdmin },
];

export const settingsTabHref = (key: SettingsTabKey) => `/settings?tab=${key}`;
/** id cho role=tab / tabpanel (khai ở đây, không ở file client, để trang server dùng được). */
export const SETTINGS_TABPANEL_ID = "settings-tabpanel";
export const settingsTabId = (key: SettingsTabKey) => `settings-tab-${key}`;

/** Các tab người xem được dùng (giữ thứ tự). */
export function allowedSettingsTabs(access: SettingsAccess): SettingsTabDef[] {
  return SETTINGS_TABS.filter((t) => t.allowed(access));
}

/**
 * Tab sẽ mở: tab xin (?tab=) nếu được phép; không có / sai / không có quyền → tab đầu tiên được phép.
 * Không được tab nào → null (trang chặn như các trang quản trị khác).
 */
export function resolveSettingsTab(requested: unknown, access: SettingsAccess): SettingsTabKey | null {
  const tabs = allowedSettingsTabs(access);
  if (tabs.length === 0) return null;
  const want = Array.isArray(requested) ? requested[0] : requested;
  return tabs.find((t) => t.key === want)?.key ?? tabs[0].key;
}
