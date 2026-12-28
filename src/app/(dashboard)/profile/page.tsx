import { getProfile } from "@/actions/profile";
import { ProfileHeaderCard } from "@/components/profile/profile-header-card";
import { ProfileInfoForm } from "@/components/profile/profile-info-form";
import { ChangePasswordCard } from "@/components/profile/change-password-card";
import { LanguageCard } from "@/components/profile/language-card";
import { ThemeCard } from "@/components/profile/theme-card";
import { normalizeUiTheme } from "@/lib/ui-theme-model";
import { NotificationsCard } from "@/components/profile/notifications-card";
import { getMyQuietHours } from "@/actions/web-push";
import { ConnectedAppsCard } from "@/components/profile/connected-apps-card";
import { listMcpConnections } from "@/actions/mcp-oauth";
import { getMyNotificationSettings } from "@/actions/notifications";
import { can } from "@/lib/rbac/can";
import { CEO_CONNECTED_APPS_PERMISSION, showConnectedApps } from "@/lib/profile/connected-apps-visibility";
import { getTranslations } from "next-intl/server";

export default async function ProfilePage() {
  const t = await getTranslations("app.dashboard.profile.page");
  const [profile, connections, notifySettings, quietHours] = await Promise.all([
    getProfile(),
    listMcpConnections().catch(() => []),
    getMyNotificationSettings().catch((err: unknown) => {
      console.error("[profile] tải cài đặt thông báo thất bại:", err);
      return null;
    }),
    getMyQuietHours().catch((err: unknown) => {
      console.error("[profile] tải giờ yên lặng thất bại:", err);
      return null;
    }),
  ]);
  if (!profile) return null;
  // OGS-289: "Ứng dụng đã kết nối" là chữ kỹ thuật — CEO luôn thấy, người khác chỉ thấy khi đang có kết nối (để tự ngắt).
  // OGS-298: cùng cờ CEO cho thẻ Thông báo — chỉ CEO thấy dòng nhắc đặt khoá VAPID.
  const isCeo = await can(profile.id, CEO_CONNECTED_APPS_PERMISSION).catch(() => false);

  return (
    <div className="mx-auto max-w-5xl space-y-5 animate-fade-in">
      <div>
        <p className="mt-0.5 text-[13px] text-slate-500">{t("anhDaiDienThongTin")}</p>
      </div>
      <ProfileHeaderCard profile={profile} />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <ProfileInfoForm profile={profile} />
        <ChangePasswordCard />
      </div>
      {/* Ngôn ngữ VI | EN (OGS-373: mở lại cho mọi người dùng). */}
      <LanguageCard />
      {/* Theme theo tài khoản (OGS-184) — cạnh Ngôn ngữ. */}
      <ThemeCard initial={normalizeUiTheme(profile.uiTheme)} />
      {/* OGS-289: 1 thẻ Thông báo thay 3 thẻ cũ (trên máy, trên điện thoại + giờ yên lặng, cài đặt theo tài khoản). */}
      <NotificationsCard userId={profile.id} initialSettings={notifySettings} initialQuiet={quietHours} isCeo={isCeo} />
      {showConnectedApps(isCeo, connections.length) && <ConnectedAppsCard initial={connections} hideWhenEmpty={!isCeo} />}
    </div>
  );
}
