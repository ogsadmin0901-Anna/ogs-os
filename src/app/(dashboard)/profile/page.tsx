import { getProfile } from "@/actions/profile";
import { ProfileHeaderCard } from "@/components/profile/profile-header-card";
import { ProfileInfoForm } from "@/components/profile/profile-info-form";
import { ChangePasswordCard } from "@/components/profile/change-password-card";
import { LanguageCard } from "@/components/profile/language-card";
import { ThemeCard } from "@/components/profile/theme-card";
import { normalizeUiTheme } from "@/lib/ui-theme-model";
import { DesktopNotifyCard } from "@/components/profile/desktop-notify-card";
import { WebPushCard } from "@/components/profile/web-push-card";
import { getMyQuietHours } from "@/actions/web-push";
import { webPushPublicKey } from "@/lib/push/web-push";
import { ConnectedAppsCard } from "@/components/profile/connected-apps-card";
import { NotificationSettingsCard } from "@/components/profile/notification-settings-card";
import { listMcpConnections } from "@/actions/mcp-oauth";
import { getMyNotificationSettings } from "@/actions/notifications";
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
      <LanguageCard />
      {/* Theme theo tài khoản (OGS-184) — cạnh Ngôn ngữ. */}
      <ThemeCard initial={normalizeUiTheme(profile.uiTheme)} />
      <DesktopNotifyCard userId={profile.id} />
      {/* Thông báo đẩy lên điện thoại (OGS-266) — cạnh "Thông báo trên máy". */}
      <WebPushCard vapidPublicKey={webPushPublicKey()} initialQuiet={quietHours} />
      <NotificationSettingsCard initial={notifySettings} />
      <ConnectedAppsCard initial={connections} />
    </div>
  );
}
