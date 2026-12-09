import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { getMyPermissionKeys, isAdminUser } from "@/lib/rbac/can";
import { sanitizeLayout } from "@/lib/menu/menu-layout";
import { getAppearanceSettings, getFinanceSpaceSettings } from "@/actions/app-settings";
import { resolveAppName } from "@/lib/branding-model";
import { SETTINGS_TABPANEL_ID, allowedSettingsTabs, resolveSettingsTab, settingsTabId, type SettingsTabKey } from "@/lib/settings/settings-tabs-model";
import { MenuProfilesAdmin } from "@/components/menu/menu-profiles-admin";
import { AppearanceSettingsForm } from "@/components/branding/appearance-settings-form";
import { SettingsTabBar } from "@/components/settings/settings-tab-bar";
import { FinanceSpaceForm } from "@/components/settings/finance-space-form";

// Trang Cài đặt (OGS-18): gom Left Menu (QMSDEV-14, cần "menus.manage") + Giao diện (OGS-9, chỉ admin hệ thống) thành tab (?tab=).
// Chỉ hiện tab người xem được phép; xin tab không được phép → tab đầu tiên được phép; không tab nào → về Calendar như các trang quản trị.
// Link cũ /users/menus và /settings/appearance chuyển hướng về đây. Thêm cài đặt mới: xem src/lib/settings/settings-tabs-model.ts.
export const metadata = { title: "Cài đặt" };

type SearchParams = Promise<{ tab?: string | string[] }>;

export default async function SettingsPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const userId = session.user.id;
  const [permKeys, isAdmin, sp] = await Promise.all([getMyPermissionKeys(userId), isAdminUser(userId), searchParams]);
  const access = { canManageMenus: permKeys.includes("menus.manage"), isAdmin };
  const tab = resolveSettingsTab(sp.tab, access);
  if (!tab) redirect("/calendar");

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">Cài đặt</h1>
        <p className="mt-1 text-[13px] text-slate-500">Các cài đặt dùng chung cho cả hệ thống.</p>
      </div>
      <SettingsTabBar tabs={allowedSettingsTabs(access).map(({ key, label }) => ({ key, label }))} active={tab} />
      <div id={SETTINGS_TABPANEL_ID} role="tabpanel" aria-labelledby={settingsTabId(tab)}>
        <TabBody tab={tab} />
      </div>
    </div>
  );
}

/** Phần thân từng tab — chỉ gọi sau khi đã kiểm quyền tab đó (resolveSettingsTab). */
async function TabBody({ tab }: { tab: SettingsTabKey }) {
  switch (tab) {
    case "menu":
      return <MenuTab />;
    case "appearance":
      return <AppearanceTab />;
    case "projects":
      return <ProjectsTab />;
  }
}

// Left Menu (trước ở /users/menus): profile menu + người theo profile.
async function MenuTab() {
  const [profiles, users, personal] = await Promise.all([
    db.menuProfile.findMany({
      orderBy: [{ isDefault: "desc" }, { name: "asc" }],
      select: { id: true, name: true, description: true, items: true, isDefault: true, locked: true, members: { select: { id: true } } },
    }),
    db.user.findMany({ where: { locked: false }, orderBy: { name: "asc" }, select: { id: true, name: true, avatarUrl: true, menuProfileId: true } }),
    db.userMenu.findMany({ select: { userId: true } }),
  ]);

  return (
    <div className="space-y-4">
      <p className="text-[13px] text-slate-500">
        Tạo profile menu cho từng nhóm người: thứ tự, nhóm, icon, link thêm. Người dùng vẫn tự sắp xếp được, trừ khi profile bị khoá.
      </p>
      <MenuProfilesAdmin
        profiles={profiles.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          isDefault: p.isDefault,
          locked: p.locked,
          items: sanitizeLayout(p.items),
          memberIds: p.members.map((m) => m.id),
        }))}
        users={users}
        personalUserIds={personal.map((p) => p.userId)}
      />
    </div>
  );
}

// Giao diện (trước ở /settings/appearance): tên ứng dụng, logo, màu chủ đạo.
async function AppearanceTab() {
  const settings = await getAppearanceSettings();
  return (
    <div className="max-w-5xl space-y-4">
      <p className="text-[13px] text-slate-500">
        Tên, logo và màu chủ đạo dùng chung cho mọi người — thanh menu, trang đăng nhập, tab trình duyệt. Lưu xong, người khác thấy khi tải lại
        trang.
      </p>
      <AppearanceSettingsForm initial={settings} defaultName={resolveAppName(null, process.env.NEXT_PUBLIC_APP_NAME)} />
    </div>
  );
}

// Dự án (OGS-66): Space Finance — nơi tạo việc nghiệm thu mốc.
async function ProjectsTab() {
  const settings = await getFinanceSpaceSettings();
  return <FinanceSpaceForm initial={settings} />;
}
